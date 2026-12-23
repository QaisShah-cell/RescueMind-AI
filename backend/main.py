"""
main.py - FastAPI backend of RescueMind AI.
"""
import json
import os
import random
import secrets
import time
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import ai
from . import database as db

app = FastAPI(
    title="RescueMind AI",
    description="Intelligent Disaster Response Decision Support System",
    version="4.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
db.init_db()
db.secure_passwords()  # upgrade any plain-text passwords to hashes
db.upgrade_hospital_beds()  # older databases: made-up bed totals -> published ones

SKILLS = ["medical", "fire", "rescue", "water"]
BED_TURNOVER_INTERVAL_SEC = 22


# ------------------------------------------------------------------ data models
class ReportIn(BaseModel):
    incident_type: str = ""
    incident_types: Optional[List[str]] = None
    node_id: Optional[int] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    severity: int = Field(ge=1, le=5)
    people: int = Field(ge=0, le=100000)
    description: str = ""
    reporter_name: str = "Anonymous"
    reporter_role: str = "Public"
    reporter_phone: str = ""
    # optional caller answers (None = not answered)
    caller_unconscious: Optional[int] = Field(default=None, ge=0, le=100000)
    caller_bleeding: Optional[int] = Field(default=None, ge=0, le=100000)
    caller_trapped: Optional[int] = Field(default=None, ge=0, le=100000)


class TriageConfirmIn(BaseModel):
    critical: int = Field(ge=0, le=100000)
    serious: int = Field(ge=0, le=100000)
    minor: int = Field(ge=0, le=100000)


class PublicSignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=7, max_length=30)


class PublicLoginIn(BaseModel):
    phone: str = Field(min_length=7, max_length=30)
    name: Optional[str] = None


class StaffLoginIn(BaseModel):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class HospitalLoginIn(BaseModel):
    hospital_name: Optional[str] = None
    hospital_id: Optional[int] = None
    password: str = Field(min_length=1)


class TeamIn(BaseModel):
    name: str = Field(min_length=1)
    skills: List[str]
    node_id: int
    station_name: str = ""
    lead_name: str = ""
    lead_phone: str = ""


class HospitalIn(BaseModel):
    name: str = Field(min_length=1)
    node_id: int
    total_beds: int = Field(ge=0)
    occupied_beds: int = Field(ge=0)
    lat: Optional[float] = None
    lon: Optional[float] = None
    officer_password: Optional[str] = None


class TrafficIn(BaseModel):
    traffic: float = Field(ge=1.0, le=5.0)


class BlockSimulateIn(BaseModel):
    incident_id: Optional[int] = None


# ------------------------------------------------------------------ auth helpers
def _extract_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return authorization.strip()


def _create_session(role: str, ref_id: int, display_name: str, extra: str = "") -> str:
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions(token,role,ref_id,display_name,extra,created_at) VALUES (?,?,?,?,?,?)",
        (token, role, ref_id, display_name, extra, db.now()),
    )
    return token


# Logins expire: a stolen or forgotten token stops working after this long.
SESSION_HOURS = 8


def _session_expired(sess) -> bool:
    try:
        created = datetime.strptime(str(sess["created_at"]), "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return True
    return datetime.now() - created > timedelta(hours=SESSION_HOURS)


def _get_session(authorization: Optional[str]):
    token = _extract_token(authorization)
    if not token:
        return None
    sess = db.query("SELECT * FROM sessions WHERE token=?", (token,), one=True)
    if sess and _session_expired(sess):
        db.execute("DELETE FROM sessions WHERE token=?", (token,))
        return None
    return sess


# Wrong-password limit: after MAX_FAILED_LOGINS failures for the same account from the same
# address within LOCKOUT_MIN minutes, further tries are refused until the window passes.
# Failures are stored in the database (table login_failures), not in memory, so the limit also
# holds when several server copies run at once (e.g. on Vercel) or after a restart.
MAX_FAILED_LOGINS = 5
LOCKOUT_MIN = 15


def _client_ip(request: Request) -> str:
    # Behind Vercel's proxy the real visitor is in X-Forwarded-For (Vercel sets it itself, so it
    # cannot be faked there). Locally the header is ignored: anyone could send a fake one.
    if db.ON_VERCEL:
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd.strip():
            return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"


def _login_key(request: Request, kind: str, account) -> str:
    return f"{kind}|{str(account).strip().lower()}|{_client_ip(request)}"[:190]


def _check_not_locked(key: str):
    cutoff = time.time() - LOCKOUT_MIN * 60
    db.execute("DELETE FROM login_failures WHERE lkey=? AND ts<=?", (key, cutoff))  # tidy old ones
    recent = db.query("SELECT ts FROM login_failures WHERE lkey=? ORDER BY ts", (key,))
    if len(recent) >= MAX_FAILED_LOGINS:
        wait = int((float(recent[0]["ts"]) + LOCKOUT_MIN * 60 - time.time()) // 60) + 1
        raise HTTPException(429, f"Too many wrong attempts. Try again in {wait} minute(s).")


def _record_failure(key: str):
    db.execute("INSERT INTO login_failures(lkey, ts) VALUES (?, ?)", (key, time.time()))


def _clear_failures(key: str):
    db.execute("DELETE FROM login_failures WHERE lkey=?", (key,))


def _require_staff(authorization: Optional[str]):
    sess = _get_session(authorization)
    if not sess or sess["role"] not in ("admin", "coordinator"):
        raise HTTPException(401, "Staff authorization required. Please sign in.")
    return sess


def _require_admin(authorization: Optional[str]):
    sess = _get_session(authorization)
    if not sess or sess["role"] != "admin":
        raise HTTPException(403, "Administrator authorization required.")
    return sess


def _require_public(authorization: Optional[str]):
    sess = _get_session(authorization)
    if not sess or sess["role"] != "public":
        raise HTTPException(401, "Citizen sign-in required.")
    return sess


def _safe_hospital(h: dict) -> dict:
    out = dict(h)
    out.pop("officer_password", None)
    return out


# ------------------------------------------------------------------ planning helpers
ALLOCATION_STRATEGIES = ("optimal", "greedy")


def get_strategy():
    row = db.get_meta("allocation_strategy")
    val = row["value"] if row else "optimal"
    return val if val in ALLOCATION_STRATEGIES else "optimal"


def current_plan(roads_override=None, report=None):
    return ai.build_plan(
        db.query("SELECT * FROM nodes"),
        roads_override if roads_override is not None else db.query("SELECT * FROM roads"),
        db.query("SELECT * FROM reports WHERE status='approved'"),
        db.query("SELECT * FROM teams"),
        [_safe_hospital(h) for h in db.query("SELECT * FROM hospitals")],
        strategy=get_strategy(),
        report=report,
    )


def _prune_replan_log(keep_latest: int = 160):
    try:
        cnt_row = db.query("SELECT COUNT(*) AS cnt FROM replan_log", one=True)
        if cnt_row and cnt_row["cnt"] > keep_latest + 40:
            cutoff = db.query(
                f"SELECT id FROM replan_log ORDER BY id DESC LIMIT 1 OFFSET {keep_latest}",
                one=True,
            )
            if cutoff:
                db.execute("DELETE FROM replan_log WHERE id <= ?", (cutoff["id"],))
    except Exception:
        pass


def _commit_assignments(plan):
    """Remember which units are now committed to each incident, so the next replan can keep them."""
    for p in plan:
        db.execute(
            "UPDATE reports SET assigned_team_id=?, assigned_support_id=?, assigned_hospital_id=? WHERE id=?",
            (
                p["team"]["id"] if p.get("team") else None,
                p["support_team"]["id"] if p.get("support_team") else None,
                p["hospital"]["id"] if p.get("hospital") else None,
                p["incident"]["id"],
            ),
        )


def replan(reason):
    new_plan = current_plan()
    _commit_assignments(new_plan)
    row = db.get_meta("last_plan")
    old_sig = json.loads(row["value"]) if row else {}
    messages = ai.compare_plans(old_sig, new_plan, reason)
    for m in messages:
        db.execute("INSERT INTO replan_log(created_at,message) VALUES (?,?)", (db.now(), m))
    _prune_replan_log()
    db.upsert_meta("last_plan", json.dumps(ai.plan_signature(new_plan)))
    return {"ok": True, "changes": messages}


def _run_bed_turnover_tick():
    """Periodically discharge stabilized/non-critical patients so trauma beds keep freeing up."""
    hospitals = db.query("SELECT * FROM hospitals")
    eligible = []
    for h in hospitals:
        tot = int(h.get("total_beds") or 0)
        occ = int(h.get("occupied_beds") or 0)
        floor_occ = max(6, int(tot * 0.28))
        if tot > 0 and occ > floor_occ:
            eligible.append((h, occ - floor_occ, occ / tot))

    if not eligible:
        return []

    # Prioritize busier hospitals while keeping organic turnover across the network
    eligible.sort(key=lambda x: x[2], reverse=True)
    top_pool = eligible[: min(8, len(eligible))]
    chosen = random.sample(top_pool, k=min(random.randint(1, 2), len(top_pool)))

    freed_events = []
    for h, max_discharge, _ in chosen:
        freed = min(max_discharge, random.randint(1, 3))
        if freed <= 0:
            continue
        new_occ = max(0, int(h["occupied_beds"]) - freed)
        db.execute("UPDATE hospitals SET occupied_beds=? WHERE id=?", (new_occ, h["id"]))
        free_now = max(0, int(h["total_beds"]) - new_occ)
        msg = f"[Bed Turnover] {freed} recovered/non-critical patient(s) discharged at {h['name']} ({free_now}/{h['total_beds']} beds now free)"
        db.execute("INSERT INTO replan_log(created_at,message) VALUES (?,?)", (db.now(), msg))
        freed_events.append({"hospital_id": h["id"], "name": h["name"], "freed": freed, "free_now": free_now})

    if freed_events:
        _prune_replan_log()
        active_reports = db.query("SELECT id FROM reports WHERE status='approved' LIMIT 1")
        if active_reports:
            replan("Hospital bed turnover")
    return freed_events


TURNOVER_META_KEY = "last_bed_turnover"
MAX_CATCHUP_TICKS = 3   # after a long quiet gap, discharge at most this many rounds at once


def _maybe_bed_turnover():
    """
    Bed turnover "on request" instead of a background loop: serverless hosts such as Vercel
    freeze the server between requests, so a loop would never run. Every page polls /api/state,
    so each poll checks whether BED_TURNOVER_INTERVAL_SEC has passed; claim_meta() makes sure
    only one request (or server copy) runs each round.
    """
    try:
        now_ts = time.time()
        row = db.get_meta(TURNOVER_META_KEY)
        last_raw = row.get("value") if row else None
        if last_raw is None:
            db.upsert_meta(TURNOVER_META_KEY, f"{now_ts:.3f}")
            return
        elapsed = now_ts - float(last_raw)
        if elapsed < BED_TURNOVER_INTERVAL_SEC:
            return
        if not db.claim_meta(TURNOVER_META_KEY, last_raw, f"{now_ts:.3f}"):
            return  # another request already took this round
        for _ in range(min(MAX_CATCHUP_TICKS, int(elapsed // BED_TURNOVER_INTERVAL_SEC))):
            _run_bed_turnover_tick()
    except Exception:
        pass  # turnover is a background nicety: never break the page that triggered it


def node_exists(node_id):
    if not db.query("SELECT id FROM nodes WHERE id=?", (node_id,), one=True):
        raise HTTPException(400, "Unknown location")


def _can_reach_all_active(test_roads, existing_plan):
    """Verify blocking a road still allows every active incident to be resolved cleanly."""
    if not existing_plan:
        return True, True
    nodes = {n["id"]: n for n in db.query("SELECT * FROM nodes")}
    teams = {t["id"]: t for t in db.query("SELECT * FROM teams")}
    hospitals = db.query("SELECT * FROM hospitals")
    graph = ai.build_graph(test_roads)

    # Check if every node stays connected to at least 1 other node (no isolated traps)
    same_teams_ok = True
    for item in existing_plan:
        inc = item["incident"]
        # 1. Check rescue team reachability
        cur_team = item.get("team")
        if cur_team and teams.get(cur_team["id"], {}).get("available"):
            if not ai.a_star(graph, nodes, cur_team["node_id"], inc["node_id"]):
                same_teams_ok = False
        # Every skill the incident needs (rescue / fire / medical) must stay reachable by some
        # available team that has it — "any unit can get there" is not enough.
        reachable = [
            t for t in teams.values()
            if t["available"] and ai.a_star(graph, nodes, t["node_id"], inc["node_id"])
        ]
        if not reachable:
            return False, False
        reachable_skills = {sk for t in reachable for sk in ai.t_skills(t)}
        if any(sk not in reachable_skills for sk in inc.get("req_skills") or ai.required_skills(ai.parse_incident_types(inc["incident_type"]))):
            return False, False

        # 2. Check hospital reachability & bed sufficiency
        beds_needed = item.get("beds_needed", 0)
        if beds_needed > 0:
            avail_beds = 0
            for h in hospitals:
                free = max(0, h["total_beds"] - h["occupied_beds"])
                if free <= 0:
                    continue
                if ai.a_star(graph, nodes, h["node_id"], inc["node_id"]) and ai.a_star(graph, nodes, inc["node_id"], h["node_id"]):
                    avail_beds += free
            if avail_beds <= 0:
                return False, False
    return True, same_teams_ok


# ------------------------------------------------------------------ AUTH ENDPOINTS
@app.post("/api/auth/staff/login")
def staff_login(body: StaffLoginIn, request: Request):
    uname = body.username.strip().lower()
    key = _login_key(request, "staff", uname)
    _check_not_locked(key)
    user = db.query("SELECT * FROM staff_users WHERE LOWER(username)=?", (uname,), one=True)
    if not user or not db.verify_password(body.password, user["password"]):
        _record_failure(key)
        raise HTTPException(401, "Invalid staff username or password")
    _clear_failures(key)
    token = _create_session(user["role"], user["id"], user["display_name"], user["username"])
    return {
        "ok": True,
        "token": token,
        "user": {
            "id": user["id"],
            "username": user["username"],
            "role": user["role"],
            "display_name": user["display_name"],
        },
    }


@app.post("/api/hospital/login")
def hospital_login(body: HospitalLoginIn, request: Request):
    key = _login_key(request, "hospital", body.hospital_id or body.hospital_name or "")
    _check_not_locked(key)
    hosp = None
    if body.hospital_id:
        hosp = db.query("SELECT * FROM hospitals WHERE id=?", (body.hospital_id,), one=True)
    elif body.hospital_name:
        hosp = db.query(
            "SELECT * FROM hospitals WHERE LOWER(name)=LOWER(?)",
            (body.hospital_name.strip(),),
            one=True,
        )
    if not hosp:
        _record_failure(key)
        raise HTTPException(404, "Hospital not found")
    if not db.verify_password(body.password.strip(), hosp.get("officer_password")):
        _record_failure(key)
        raise HTTPException(401, "Incorrect hospital officer password")
    _clear_failures(key)
    token = _create_session("hospital", hosp["id"], hosp["name"], str(hosp["node_id"]))
    node = db.query("SELECT name FROM nodes WHERE id=?", (hosp["node_id"],), one=True)
    safe_h = _safe_hospital(hosp)
    safe_h["location"] = node["name"] if node else "?"
    return {"ok": True, "token": token, "hospital": safe_h}


@app.post("/api/public/signup")
def public_signup(body: PublicSignupIn):
    clean_name = body.name.strip()
    if len(clean_name) < 2:
        raise HTTPException(400, "Please enter your full name")
    norm_phone = db.normalize_phone(body.phone)
    if len(norm_phone) < 10:
        raise HTTPException(400, "Please enter a valid 10+ digit phone number (e.g. 0300-1234567)")
    exists = db.query("SELECT id FROM public_users WHERE phone=?", (norm_phone,), one=True)
    if exists:
        raise HTTPException(409, "This phone number is already registered. Please log in instead.")
    uid = db.execute(
        "INSERT INTO public_users(name,phone,phone_display,created_at) VALUES (?,?,?,?)",
        (clean_name, norm_phone, body.phone.strip(), db.now()),
    )
    user = db.query("SELECT * FROM public_users WHERE id=?", (uid,), one=True)
    token = _create_session("public", uid, clean_name, norm_phone)
    return {"ok": True, "token": token, "user": user}


@app.post("/api/public/login")
def public_login(body: PublicLoginIn, request: Request):
    norm_phone = db.normalize_phone(body.phone)
    if len(norm_phone) < 10:
        raise HTTPException(400, "Please enter a valid registered phone number")
    key = _login_key(request, "public", norm_phone)
    _check_not_locked(key)
    user = db.query("SELECT * FROM public_users WHERE phone=?", (norm_phone,), one=True)
    if not user:
        _record_failure(key)
        raise HTTPException(404, "No account found for this phone number. Please sign up first.")
    if body.name and body.name.strip() and body.name.strip().lower() != user["name"].strip().lower():
        _record_failure(key)
        raise HTTPException(401, "Name does not match the registered phone number.")
    _clear_failures(key)
    token = _create_session("public", user["id"], user["name"], norm_phone)
    return {"ok": True, "token": token, "user": user}


@app.get("/api/auth/me")
def auth_me(authorization: Optional[str] = Header(default=None)):
    sess = _get_session(authorization)
    if not sess:
        return {"authenticated": False}
    return {
        "authenticated": True,
        "role": sess["role"],
        "ref_id": sess["ref_id"],
        "display_name": sess["display_name"],
        "extra": sess["extra"],
    }


@app.post("/api/auth/logout")
def auth_logout(authorization: Optional[str] = Header(default=None)):
    token = _extract_token(authorization)
    if token:
        db.execute("DELETE FROM sessions WHERE token=?", (token,))
    return {"ok": True}


# ------------------------------------------------------------------ PUBLIC CITIZEN ENDPOINTS
@app.get("/api/public/me")
def public_me(authorization: Optional[str] = Header(default=None)):
    sess = _require_public(authorization)
    user = db.query("SELECT * FROM public_users WHERE id=?", (sess["ref_id"],), one=True)
    if not user:
        raise HTTPException(404, "Citizen profile not found")

    nodes = {n["id"]: n["name"] for n in db.query("SELECT id, name FROM nodes")}
    all_reps = db.query("SELECT * FROM reports ORDER BY id DESC")
    norm_user_phone = user["phone"]
    my_reports = []
    for r in all_reps:
        r_phone_norm = db.normalize_phone(r.get("reporter_phone") or "")
        if r.get("public_user_id") == user["id"] or (norm_user_phone and r_phone_norm == norm_user_phone):
            item = dict(r)
            item["location"] = nodes.get(r["node_id"], "?")
            my_reports.append(item)

    return {"user": user, "reports": my_reports}


def _mask_phone(phone: str) -> str:
    """0300-1234567 -> 0300-•••••67 (enough for the caller to recognise, useless to others)."""
    digits = [c for c in (phone or "") if c.isdigit()]
    if len(digits) < 6:
        return "•••"
    return "".join(digits[:4]) + "-" + "•" * (len(digits) - 6) + "".join(digits[-2:])


def _mask_name(name: str) -> str:
    """'Hamza Shahzad' -> 'Hamza S.'"""
    parts = (name or "").split()
    if not parts:
        return "Anonymous"
    return parts[0] + (f" {parts[-1][0]}." if len(parts) > 1 else "")


@app.get("/api/public/track/{tracking_id}")
def public_track_incident(tracking_id: str, request: Request):
    # Only the secret tracking ID works (no lookup by plain incident number, which anyone could
    # count through), and wrong guesses count towards the same lockout as wrong passwords.
    key = tracking_id.strip().lstrip("#").upper()
    if not key:
        raise HTTPException(400, "Enter a valid Tracking ID")
    lock_key = _login_key(request, "track", "")
    _check_not_locked(lock_key)

    rep = db.query("SELECT * FROM reports WHERE UPPER(tracking_id)=?", (key,), one=True)
    if not rep:
        _record_failure(lock_key)
        raise HTTPException(404, f"No incident found for Tracking ID '{tracking_id}'")

    nodes = db.query("SELECT * FROM nodes")
    node_map = {n["id"]: n for n in nodes}
    names = {n["id"]: n["name"] for n in nodes}
    rep_out = dict(rep)
    # Public page: never expose the caller's full name, phone number or account id
    rep_out["reporter_name"] = _mask_name(rep.get("reporter_name"))
    rep_out["reporter_phone"] = _mask_phone(rep.get("reporter_phone"))
    rep_out.pop("public_user_id", None)
    rep_out["location"] = names.get(rep["node_id"], "?")
    if rep_out.get("lat") is None or rep_out.get("lon") is None:
        n = node_map.get(rep["node_id"])
        rep_out["lat"] = n["lat"] if n else 31.48
        rep_out["lon"] = n["lon"] if n else 74.33

    plan_item = None
    allocated_hospitals = []
    assigned_teams = []
    if rep["status"] == "approved":
        plan = current_plan()
        plan_item = next((p for p in plan if p["incident"]["id"] == rep["id"]), None)
        if plan_item:
            hosp_ids = {h["id"] for h in plan_item.get("hospitals", [])}
            for h in db.query("SELECT * FROM hospitals ORDER BY id"):
                if h["id"] in hosp_ids:
                    sh = _safe_hospital(h)
                    sh["location"] = names.get(h["node_id"], "?")
                    allocated_hospitals.append(sh)
            for t_key in ("team", "support_team"):
                t_obj = plan_item.get(t_key)
                if t_obj:
                    assigned_teams.append({
                        "id": t_obj["id"],
                        "name": t_obj["name"],
                        "station_name": t_obj.get("station_name") or f"{names.get(t_obj['node_id'], '?')} Station",
                        "node_id": t_obj["node_id"],
                        "skills": t_obj.get("skills", ""),
                        "location": names.get(t_obj["node_id"], "?"),
                        "lead_name": t_obj.get("lead_name", "Unit Lead"),
                        "lead_phone": t_obj.get("lead_phone", "+92 300 1122000"),
                        "available": 1,
                        "assignment_status": "dispatched",
                    })

    roads = db.query("SELECT * FROM roads ORDER BY id")
    for r in roads:
        r["a_name"], r["b_name"] = names.get(r["node_a"], "?"), names.get(r["node_b"], "?")

    return {
        "report": rep_out,
        "plan_item": plan_item,
        "nodes": nodes,
        "roads": roads,
        "hospitals": allocated_hospitals,
        "teams": assigned_teams,
    }


# ------------------------------------------------------------------ HOSPITAL OFFICER ENDPOINTS
@app.get("/api/hospitals/directory")
def hospital_directory():
    nodes = {n["id"]: n["name"] for n in db.query("SELECT id, name FROM nodes")}
    rows = db.query("SELECT id, name, node_id, total_beds, occupied_beds FROM hospitals ORDER BY name")
    for h in rows:
        h["location"] = nodes.get(h["node_id"], "?")
    return {"hospitals": rows}


@app.get("/api/hospital/my-dashboard")
def hospital_my_dashboard(
    hospital_id: Optional[int] = None,
    authorization: Optional[str] = Header(default=None),
):
    _maybe_bed_turnover()  # the hospital portal polls this instead of /api/state
    sess = _get_session(authorization)
    if not sess:
        raise HTTPException(401, "Hospital officer sign-in required")

    target_id = None
    if sess["role"] == "hospital":
        target_id = sess["ref_id"]
    elif sess["role"] in ("admin", "coordinator"):
        target_id = hospital_id or (db.query("SELECT id FROM hospitals ORDER BY id LIMIT 1", one=True) or {}).get("id")
    else:
        raise HTTPException(403, "Hospital or Staff access required")

    hosp = db.query("SELECT * FROM hospitals WHERE id=?", (target_id,), one=True)
    if not hosp:
        raise HTTPException(404, "Hospital not found")

    nodes = {n["id"]: n["name"] for n in db.query("SELECT id, name FROM nodes")}
    hosp_safe = _safe_hospital(hosp)
    hosp_safe["location"] = nodes.get(hosp["node_id"], "?")

    plan = current_plan()
    incoming = []
    for p in plan:
        for ah in p.get("hospitals", []):
            if ah["id"] == hosp["id"]:
                incoming.append({
                    "incident": p["incident"],
                    "score": p["score"],
                    "reserved": ah["reserved"],
                    "to_incident_eta": ah["to_incident_route"]["eta_min"],
                    "to_hospital_eta": ah["to_hospital_route"]["eta_min"],
                    "route_names": ah["to_hospital_route"]["names"],
                })

    all_hosps = db.query("SELECT id, name, node_id, total_beds, occupied_beds FROM hospitals ORDER BY name")
    for h in all_hosps:
        h["location"] = nodes.get(h["node_id"], "?")

    logs = db.query("SELECT * FROM replan_log ORDER BY id DESC LIMIT 15")
    return {
        "hospital": hosp_safe,
        "incoming": incoming,
        "hospitals_summary": all_hosps,
        "recent_logs": logs,
        "auto_turnover": {
            "enabled": True,
            "interval_sec": BED_TURNOVER_INTERVAL_SEC,
        },
    }


# ------------------------------------------------------------------ STATE API
@app.get("/api/state")
def get_state(authorization: Optional[str] = Header(default=None)):
    _maybe_bed_turnover()
    sess = _get_session(authorization)
    is_staff = bool(sess and sess["role"] in ("admin", "coordinator"))

    nodes = db.query("SELECT * FROM nodes ORDER BY id")
    node_map = {n["id"]: n for n in nodes}
    names = {n["id"]: n["name"] for n in nodes}

    all_reports = db.query("SELECT * FROM reports ORDER BY id DESC")
    teams = db.query("SELECT * FROM teams ORDER BY id")
    hospitals = [_safe_hospital(h) for h in db.query("SELECT * FROM hospitals ORDER BY id")]
    for h in hospitals:
        h["location"] = names.get(h["node_id"], "?")
        if h.get("lat") is None or h.get("lon") is None:
            n = node_map.get(h["node_id"])
            h["lat"] = n["lat"] if n else 31.52
            h["lon"] = n["lon"] if n else 74.33

    roads = db.query("SELECT * FROM roads ORDER BY id")
    for r in roads:
        r["a_name"], r["b_name"] = names.get(r["node_a"], "?"), names.get(r["node_b"], "?")

    allocation_report = {}
    plan_full = current_plan(roads, report=allocation_report)
    total_beds = sum(h["total_beds"] for h in hospitals)
    occ_beds = sum(h["occupied_beds"] for h in hospitals)
    stats = {
        "active_dispatches": len(plan_full),
        "pending_reports": sum(1 for r in all_reports if r["status"] == "pending"),
        "resolved_reports": sum(1 for r in all_reports if r["status"] == "resolved"),
        "ready_units": sum(1 for t in teams if t["available"]),
        "total_units": len(teams),
        "free_beds": max(0, total_beds - occ_beds),
        "total_beds": total_beds,
        "hospitals_count": len(hospitals),
        "roads_blocked": sum(1 for r in roads if r["blocked"]),
        "roads_total": len(roads),
    }

    if not is_staff:
        # Public-safe telemetry only — never expose private citizen incident details or command routes
        safe_teams = [
            {
                "id": t["id"],
                "station_name": t["station_name"] or f"{names.get(t['node_id'], '?')} Station",
                "location": names.get(t["node_id"], "?"),
                "available": t["available"],
            }
            for t in teams
        ]
        return {
            "authenticated_staff": False,
            "nodes": nodes,
            "roads": roads,
            "reports": [],
            "teams": safe_teams,
            "hospitals": hospitals,
            "plan": [],
            "log": [],
            "stats": stats,
            "incident_types": list(ai.INCIDENT_TYPES.keys()),
            "skills": SKILLS,
            "db_engine": db.DB_ENGINE,
            "auto_turnover": {"enabled": True, "interval_sec": BED_TURNOVER_INTERVAL_SEC},
        }

    for r in all_reports:
        r["location"] = names.get(r["node_id"], "?")

    assigned_by_team = {p["team"]["id"]: p for p in plan_full if p.get("team")}
    for t in teams:
        t["location"] = names.get(t["node_id"], "?")
        if not t.get("station_name"):
            t["station_name"] = f"{t['location']} Station"
        if not t.get("lead_name"):
            t["lead_name"] = "Unit Lead"
        if not t.get("lead_phone"):
            t["lead_phone"] = "+92 300 1122000"
        t["vehicle_type"] = ai.infer_vehicle_type(t)
        ap = assigned_by_team.get(t["id"])
        t["assigned_incident_id"] = ap["incident"]["id"] if ap else None
        t["assigned_location"] = ap["incident"]["location"] if ap else None
        t["assignment_status"] = (
            "unavailable" if not t["available"] else ("dispatched" if ap else "ready")
        )

    return {
        "authenticated_staff": True,
        "staff_role": sess["role"],
        "staff_name": sess["display_name"],
        "nodes": nodes,
        "roads": roads,
        "reports": all_reports,
        "teams": teams,
        "hospitals": hospitals,
        "plan": plan_full,
        "allocation": allocation_report,
        "log": db.query("SELECT * FROM replan_log ORDER BY id DESC LIMIT 50"),
        "stats": stats,
        "incident_types": list(ai.INCIDENT_TYPES.keys()),
        "skills": SKILLS,
        "db_engine": db.DB_ENGINE,
        "auto_turnover": {"enabled": True, "interval_sec": BED_TURNOVER_INTERVAL_SEC},
    }


@app.get("/api/route")
def calculate_route(start_node: int, goal_node: int):
    """Calculate an A* detour route between any two nodes (used for mid-route blockage rerouting)."""
    nodes = {n["id"]: n for n in db.query("SELECT * FROM nodes")}
    if start_node not in nodes or goal_node not in nodes:
        raise HTTPException(400, "Unknown node")
    graph = ai.build_graph(db.query("SELECT * FROM roads"))
    route = ai.a_star(graph, nodes, start_node, goal_node)
    if not route:
        raise HTTPException(404, "No unblocked path available")
    return route


# ------------------------------------------------------------------ REPORTS (AUTO-APPROVED)
@app.post("/api/reports")
def create_report(r: ReportIn, authorization: Optional[str] = Header(default=None)):
    raw_types = list(r.incident_types or [])
    if not raw_types and r.incident_type:
        raw_types = [p.strip() for p in r.incident_type.replace(",", "+").split("+") if p.strip()]
    clean_types = []
    for t in raw_types:
        if t not in ai.INCIDENT_TYPES:
            raise HTTPException(400, f"Unknown incident type: {t}")
        if t not in clean_types:
            clean_types.append(t)
    if not clean_types:
        raise HTTPException(400, "Select at least one emergency type")
    combined_type = " + ".join(clean_types)

    target_node = None
    if r.lat is not None and r.lon is not None:
        target_node = db.find_nearest_node(r.lat, r.lon)
    if target_node is None:
        if r.node_id is None:
            raise HTTPException(400, "Location pin or road node required")
        target_node = db.query("SELECT * FROM nodes WHERE id=?", (r.node_id,), one=True)
    if not target_node:
        raise HTTPException(400, "Unknown location")

    target_node_id = target_node["id"]
    final_lat = float(r.lat) if r.lat is not None else float(target_node["lat"])
    final_lon = float(r.lon) if r.lon is not None else float(target_node["lon"])

    sess = _get_session(authorization)
    public_user_id = None
    rep_name = r.reporter_name.strip() or "Anonymous"
    rep_phone = r.reporter_phone.strip()

    if sess and sess["role"] == "public":
        u = db.query("SELECT * FROM public_users WHERE id=?", (sess["ref_id"],), one=True)
        if u:
            public_user_id = u["id"]
            rep_name = u["name"]
            rep_phone = u["phone_display"]

    tracking_id = db.generate_tracking_id()
    report_id = db.execute(
        "INSERT INTO reports(tracking_id,incident_type,node_id,lat,lon,severity,people,description,"
        "reporter_name,reporter_role,reporter_phone,public_user_id,status,created_at,"
        "caller_unconscious,caller_bleeding,caller_trapped) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'approved',?,?,?,?)",
        (
            tracking_id,
            combined_type,
            target_node_id,
            final_lat,
            final_lon,
            r.severity,
            # people affected can't be fewer than the injured the caller described
            max(r.people, (r.caller_unconscious or 0) + (r.caller_bleeding or 0), r.caller_trapped or 0),
            r.description.strip(),
            rep_name,
            r.reporter_role or "Public",
            rep_phone,
            public_user_id,
            db.now(),
            r.caller_unconscious,
            r.caller_bleeding,
            r.caller_trapped,
        ),
    )

    db.execute(
        "INSERT INTO replan_log(created_at,message) VALUES (?,?)",
        (db.now(), f"[Auto-Dispatch] {tracking_id} ({combined_type} near {target_node['name']}) auto-approved and dispatched immediately."),
    )
    plan_res = replan(f"Auto-dispatched {combined_type} ({tracking_id})")
    return {
        "ok": True,
        "id": report_id,
        "tracking_id": tracking_id,
        "incident_type": combined_type,
        "status": "approved",
        "node_id": target_node_id,
        "location": target_node["name"],
        "lat": final_lat,
        "lon": final_lon,
        "changes": plan_res.get("changes", []),
    }


def set_report_status(report_id, allowed_from, new_status):
    rep = db.query("SELECT * FROM reports WHERE id=?", (report_id,), one=True)
    if not rep:
        raise HTTPException(404, "Report not found")
    if rep["status"] not in allowed_from:
        raise HTTPException(400, f"Report is already {rep['status']}")
    db.execute("UPDATE reports SET status=? WHERE id=?", (new_status, report_id))


@app.post("/api/reports/approve-all")
def approve_all_reports(authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    pending = db.query("SELECT id FROM reports WHERE status='pending'")
    if not pending:
        return {"ok": True, "approved": 0, "changes": []}
    db.execute("UPDATE reports SET status='approved' WHERE status='pending'")
    res = replan(f"{len(pending)} pending report(s) approved")
    res["approved"] = len(pending)
    return res


@app.post("/api/reports/{report_id}/approve")
def approve_report(report_id: int, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    set_report_status(report_id, ["pending"], "approved")
    return replan(f"Report #{report_id} approved")


@app.post("/api/reports/{report_id}/reject")
def reject_report(report_id: int, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    set_report_status(report_id, ["pending"], "rejected")
    return {"ok": True, "changes": []}


@app.post("/api/reports/{report_id}/triage")
def confirm_triage(report_id: int, body: TriageConfirmIn, authorization: Optional[str] = Header(default=None)):
    """Rescue team reports the real START triage counts from the scene; the plan is corrected."""
    _require_staff(authorization)
    rep = db.query("SELECT * FROM reports WHERE id=?", (report_id,), one=True)
    if not rep:
        raise HTTPException(404, "Incident not found")
    if rep["status"] != "approved":
        raise HTTPException(400, "Triage can only be confirmed for an active incident")

    before = next((p for p in current_plan() if p["incident"]["id"] == report_id), None)
    old_need = before["triage"]["hospital_needed"] if before else 0
    old_source = before["triage"]["source"] if before else "estimate"

    total = body.critical + body.serious + body.minor
    db.execute(
        "UPDATE reports SET conf_critical=?, conf_serious=?, conf_minor=?, people=? WHERE id=?",
        (body.critical, body.serious, body.minor, total, report_id),
    )

    new_need = body.critical + body.serious
    diff = new_need - old_need
    if diff < 0:
        effect = f"{-diff} bed(s) released"
    elif diff > 0:
        effect = f"{diff} more bed(s) needed"
    else:
        effect = "no change to beds"
    was = {"estimate": "estimated", "caller": "caller reported", "confirmed": "previously confirmed"}[old_source]
    msg = (
        f"[Triage confirmed on scene] {rep['tracking_id'] or '#' + str(report_id)}: "
        f"{body.critical} critical, {body.serious} serious, {body.minor} minor — "
        f"{new_need} need hospital ({was} {old_need}) — {effect}."
    )
    db.execute("INSERT INTO replan_log(created_at,message) VALUES (?,?)", (db.now(), msg))
    res = replan(f"Triage confirmed for incident #{report_id}")
    res["admissions"] = [msg]
    return res


@app.post("/api/reports/{report_id}/resolve")
def resolve_report(report_id: int, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    active_plan = current_plan()
    item = next((p for p in active_plan if p["incident"]["id"] == report_id), None)

    bed_msgs = []
    admitted_now = 0
    if item and item.get("hospitals"):
        for alloc in item["hospitals"]:
            hosp = db.query("SELECT * FROM hospitals WHERE id=?", (alloc["id"],), one=True)
            if hosp and alloc["reserved"] > 0:
                new_occ = min(hosp["total_beds"], hosp["occupied_beds"] + alloc["reserved"])
                added = new_occ - hosp["occupied_beds"]
                if added > 0:
                    admitted_now += added
                    db.execute("UPDATE hospitals SET occupied_beds=? WHERE id=?", (new_occ, hosp["id"]))
                    rem = hosp["total_beds"] - new_occ
                    bed_msgs.append(f"{added} patient(s) admitted at {hosp['name']} ({rem} beds left)")

    tri = item["triage"] if item else {"hospital_needed": 0, "minor": 0}
    total_admitted = (item["admitted"] if item else 0) + admitted_now
    still_waiting = max(0, tri["hospital_needed"] - total_admitted)
    db.execute("UPDATE reports SET admitted=? WHERE id=?", (total_admitted, report_id))

    if still_waiting > 0:
        # Not everyone is in hospital yet: keep the incident active so the planner
        # assigns the remaining patients as soon as beds free up.
        tag = f"[Incident #{report_id} partly evacuated]"
        if admitted_now > 0:
            bed_msgs.append(f"{still_waiting} patient(s) still waiting on scene for a hospital bed")
        status_reason = f"Incident #{report_id} partly evacuated"
    else:
        set_report_status(report_id, ["approved"], "resolved")
        tag = f"[Incident #{report_id} resolved]"
        if tri.get("minor"):
            bed_msgs.append(f"{tri['minor']} minor-injury patient(s) treated on scene and released")
        status_reason = f"Incident #{report_id} resolved"

    for bm in bed_msgs:
        db.execute("INSERT INTO replan_log(created_at,message) VALUES (?,?)", (db.now(), f"{tag} {bm}"))

    res = replan(status_reason)
    res["admissions"] = bed_msgs
    res["resolved"] = still_waiting == 0
    res["waiting_for_bed"] = still_waiting
    return res


# ------------------------------------------------------------------ TEAMS
@app.post("/api/teams")
def add_team(t: TeamIn, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    node_exists(t.node_id)
    node = db.query("SELECT name FROM nodes WHERE id=?", (t.node_id,), one=True)
    skills = ",".join(s for s in t.skills if s in SKILLS)
    station = t.station_name.strip() or f"{node['name']} Rescue Station"
    lead_name = t.lead_name.strip() or "Unit Lead"
    lead_phone = t.lead_phone.strip() or "+92 300 1122099"
    db.execute(
        "INSERT INTO teams(name,skills,node_id,available,station_name,lead_name,lead_phone) VALUES (?,?,?,1,?,?,?)",
        (t.name.strip(), skills, t.node_id, station, lead_name, lead_phone),
    )
    return replan("New team added")


@app.post("/api/teams/{team_id}/toggle")
def toggle_team(team_id: int, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    team = db.query("SELECT * FROM teams WHERE id=?", (team_id,), one=True)
    if not team:
        raise HTTPException(404, "Team not found")
    new_value = 0 if team["available"] else 1
    db.execute("UPDATE teams SET available=? WHERE id=?", (new_value, team_id))
    state = "available" if new_value else "unavailable"
    return replan(f"{team['name']} became {state}")


@app.delete("/api/teams/{team_id}")
def delete_team(team_id: int, authorization: Optional[str] = Header(default=None)):
    _require_admin(authorization)
    team = db.query("SELECT * FROM teams WHERE id=?", (team_id,), one=True)
    if not team:
        raise HTTPException(404, "Team not found")
    db.execute("DELETE FROM teams WHERE id=?", (team_id,))
    return replan(f"{team['name']} removed")


# ------------------------------------------------------------------ HOSPITALS
@app.get("/api/admin/hospital-credentials")
def get_hospital_credentials(authorization: Optional[str] = Header(default=None)):
    """Admin only. Passwords are hashed, so they can be reset here but never read back."""
    _require_admin(authorization)
    rows = db.query("SELECT id, name, node_id, total_beds, occupied_beds FROM hospitals ORDER BY name")
    nodes = {n["id"]: n["name"] for n in db.query("SELECT id, name FROM nodes")}
    for r in rows:
        r["location"] = nodes.get(r["node_id"], "?")
    return {"hospitals": rows}


@app.post("/api/hospitals")
def add_hospital(h: HospitalIn, authorization: Optional[str] = Header(default=None)):
    _require_admin(authorization)  # creates a hospital login account
    node = db.query("SELECT * FROM nodes WHERE id=?", (h.node_id,), one=True)
    if not node:
        raise HTTPException(400, "Unknown location")
    if h.occupied_beds > h.total_beds:
        raise HTTPException(400, "Occupied beds cannot be more than total beds")
    h_lat = h.lat if h.lat is not None else node["lat"]
    h_lon = h.lon if h.lon is not None else node["lon"]
    pwd = (h.officer_password or "").strip()
    if len(pwd) < 6:
        raise HTTPException(400, "Set a hospital officer password of at least 6 characters")
    pwd = db.hash_password(pwd)
    db.execute(
        "INSERT INTO hospitals(name,node_id,total_beds,occupied_beds,lat,lon,officer_password) VALUES (?,?,?,?,?,?,?)",
        (h.name.strip(), h.node_id, h.total_beds, h.occupied_beds, h_lat, h_lon, pwd),
    )
    return replan("New hospital added")


@app.put("/api/hospitals/{hospital_id}")
def update_hospital(
    hospital_id: int,
    h: HospitalIn,
    authorization: Optional[str] = Header(default=None),
):
    sess = _get_session(authorization)
    if not sess:
        raise HTTPException(401, "Authorization required to update hospital capacity")
    if sess["role"] == "hospital":
        if sess["ref_id"] != hospital_id:
            raise HTTPException(403, "You can only update bed capacity for your assigned hospital")
    elif sess["role"] not in ("admin", "coordinator"):
        raise HTTPException(403, "Insufficient permissions")

    old = db.query("SELECT * FROM hospitals WHERE id=?", (hospital_id,), one=True)
    if not old:
        raise HTTPException(404, "Hospital not found")
    if h.occupied_beds > h.total_beds:
        raise HTTPException(400, "Occupied beds cannot be more than total beds")
    node = db.query("SELECT * FROM nodes WHERE id=?", (h.node_id,), one=True)
    if not node:
        raise HTTPException(400, "Unknown location")

    h_lat = h.lat if h.lat is not None else (old.get("lat") if old.get("lat") is not None else node["lat"])
    h_lon = h.lon if h.lon is not None else (old.get("lon") if old.get("lon") is not None else node["lon"])
    new_pwd = old.get("officer_password")
    if h.officer_password and h.officer_password.strip():
        if sess["role"] != "admin":
            raise HTTPException(403, "Only the administrator can change hospital passwords")
        if len(h.officer_password.strip()) < 6:
            raise HTTPException(400, "Hospital password must be at least 6 characters")
        new_pwd = db.hash_password(h.officer_password.strip())

    db.execute(
        "UPDATE hospitals SET name=?, node_id=?, total_beds=?, occupied_beds=?, lat=?, lon=?, officer_password=? WHERE id=?",
        (h.name.strip(), h.node_id, h.total_beds, h.occupied_beds, h_lat, h_lon, new_pwd, hospital_id),
    )
    free_now = max(0, h.total_beds - h.occupied_beds)
    res = replan(f"{h.name.strip()} capacity updated ({free_now} beds free)")
    res["hospital_id"] = hospital_id
    res["free_beds"] = free_now
    return res


@app.delete("/api/hospitals/{hospital_id}")
def delete_hospital(hospital_id: int, authorization: Optional[str] = Header(default=None)):
    _require_admin(authorization)
    old = db.query("SELECT * FROM hospitals WHERE id=?", (hospital_id,), one=True)
    if not old:
        raise HTTPException(404, "Hospital not found")
    db.execute("DELETE FROM hospitals WHERE id=?", (hospital_id,))
    return replan(f"{old['name']} removed")


# ------------------------------------------------------------------ ROADS
@app.post("/api/roads/{road_id}/toggle")
def toggle_road(road_id: int, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    road = db.query("SELECT * FROM roads WHERE id=?", (road_id,), one=True)
    if not road:
        raise HTTPException(404, "Road not found")
    new_value = 0 if road["blocked"] else 1
    if new_value == 1:
        plan_now = current_plan()
        all_roads = db.query("SELECT * FROM roads")
        for r in all_roads:
            if r["id"] == road_id:
                r["blocked"] = 1
        reachable, _ = _can_reach_all_active(all_roads, plan_now)
        if not reachable:
            raise HTTPException(
                400,
                f"Cannot block {road['name']} — it would completely isolate an active emergency with no alternate route.",
            )
    db.execute("UPDATE roads SET blocked=? WHERE id=?", (new_value, road_id))
    state = "blocked" if new_value else "reopened"
    return replan(f"{road['name']} {state}")


class StrategyIn(BaseModel):
    strategy: str


@app.post("/api/allocation/strategy")
def set_allocation_strategy(body: StrategyIn, authorization: Optional[str] = Header(default=None)):
    """Switch team allocation between the Hungarian optimum and the greedy baseline."""
    _require_staff(authorization)
    if body.strategy not in ALLOCATION_STRATEGIES:
        raise HTTPException(400, f"strategy must be one of {', '.join(ALLOCATION_STRATEGIES)}")
    db.upsert_meta("allocation_strategy", body.strategy)
    label = "Optimal (Hungarian)" if body.strategy == "optimal" else "Greedy"
    return replan(f"Team allocation switched to {label}")


@app.patch("/api/roads/{road_id}/traffic")
def update_road_traffic(road_id: int, body: TrafficIn, authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    road = db.query("SELECT * FROM roads WHERE id=?", (road_id,), one=True)
    if not road:
        raise HTTPException(404, "Road not found")
    t_val = round(body.traffic, 1)
    db.execute("UPDATE roads SET traffic=? WHERE id=?", (t_val, road_id))
    return replan(f"{road['name']} traffic updated to x{t_val}")


@app.post("/api/roads/block-random")
def block_random_road(
    body: Optional[BlockSimulateIn] = None,
    authorization: Optional[str] = Header(default=None),
):
    _require_staff(authorization)
    all_roads = db.query("SELECT * FROM roads")
    open_roads = [r for r in all_roads if not r["blocked"]]
    if not open_roads:
        raise HTTPException(400, "All roads are already blocked")

    plan = current_plan(all_roads)
    ordered_plan = list(plan)
    if body and body.incident_id:
        ordered_plan.sort(key=lambda p: 0 if p["incident"]["id"] == body.incident_id else 1)

    preferred_ids = []
    secondary_ids = []
    for p in ordered_plan:
        tr = p.get("team_route")
        if tr and tr.get("road_ids"):
            rids = tr["road_ids"]
            # Prefer upcoming edges (hop >= 2) so moving vehicles stay mid-route and smoothly detour!
            if len(rids) > 1:
                preferred_ids.extend(rids[1:])
                secondary_ids.append(rids[0])
            else:
                secondary_ids.extend(rids)
        for h in p.get("hospitals", []):
            for key in ("to_incident_route", "to_hospital_route"):
                hr = h.get(key)
                if hr and hr.get("road_ids"):
                    rids = hr["road_ids"]
                    if len(rids) > 1:
                        preferred_ids.extend(rids[1:])
                        secondary_ids.append(rids[0])
                    else:
                        secondary_ids.extend(rids)

    # Deduplicate preserving priority order
    seen = set()
    ordered_active_ids = []
    for rid in preferred_ids + secondary_ids:
        if rid not in seen:
            seen.add(rid)
            ordered_active_ids.append(rid)

    road_by_id = {r["id"]: r for r in open_roads}
    active_candidates = [road_by_id[rid] for rid in ordered_active_ids if rid in road_by_id]

    best_same_team = []
    best_resolvable = []

    for cand in active_candidates:
        test_roads = [dict(r, blocked=1 if r["id"] == cand["id"] else r["blocked"]) for r in all_roads]
        ok, same_ok = _can_reach_all_active(test_roads, plan)
        if ok and same_ok:
            best_same_team.append(cand)
        elif ok:
            best_resolvable.append(cand)

    chosen = None
    if best_same_team:
        chosen = best_same_team[0] if preferred_ids and best_same_team[0]["id"] in preferred_ids else random.choice(best_same_team)
    elif best_resolvable:
        chosen = random.choice(best_resolvable)
    elif not plan:
        # No active plan: pick any open road that keeps the graph connected
        for cand in random.sample(open_roads, len(open_roads)):
            test_roads = [dict(r, blocked=1 if r["id"] == cand["id"] else r["blocked"]) for r in all_roads]
            g = ai.build_graph(test_roads)
            if len(g.get(cand["node_a"], [])) >= 1 and len(g.get(cand["node_b"], [])) >= 1:
                chosen = cand
                break

    if not chosen:
        raise HTTPException(
            400,
            "Every remaining road on the active routes is the last way in for a needed team type (rescue / fire / medical) — blocking it would cut an incident off. Reopen a blocked road first.",
        )

    db.execute("UPDATE roads SET blocked=1 WHERE id=?", (chosen["id"],))
    result = replan(f"{chosen['name']} blocked")
    result["road"] = chosen["name"]
    result["road_id"] = chosen["id"]
    return result


# ------------------------------------------------------------------ DEMO / RESET
@app.post("/api/demo/load")
def load_demo(authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    added = db.add_demo_reports()
    if added:
        db.execute(
            "INSERT INTO replan_log(created_at,message) VALUES (?,?)",
            (db.now(), f"[Auto-Dispatch] {added} demo emergency report(s) loaded and dispatched automatically."),
        )
    res = replan("Demo reports loaded & auto-dispatched") if added else {"ok": True, "changes": []}
    res["added"] = added
    return res


@app.post("/api/hospitals/bed-turnover")
def trigger_bed_turnover(authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    events = _run_bed_turnover_tick()
    return {"ok": True, "freed_events": events}


@app.post("/api/reset")
def reset_all(authorization: Optional[str] = Header(default=None)):
    sess = _require_admin(authorization)
    db.reset_db()
    # Keep the resetting officer's active session valid so the UI stays signed in cleanly
    db.execute(
        "INSERT INTO sessions(token,role,ref_id,display_name,extra,created_at) VALUES (?,?,?,?,?,?)",
        (sess["token"], sess["role"], sess["ref_id"], sess["display_name"], sess["extra"], sess["created_at"]),
    )
    return {"ok": True, "changes": []}


# ------------------------------------------------------------------ ANALYTICS
@app.get("/api/analytics")
def get_analytics(authorization: Optional[str] = Header(default=None)):
    _require_staff(authorization)
    reports = db.query("SELECT * FROM reports")
    plan = current_plan()
    teams = db.query("SELECT * FROM teams")
    hospitals = db.query("SELECT * FROM hospitals")
    roads = db.query("SELECT * FROM roads")

    type_counts = {}
    sev_counts = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    status_counts = {"pending": 0, "approved": 0, "resolved": 0, "rejected": 0}
    for r in reports:
        for sub_t in ai.parse_incident_types(r["incident_type"]):
            type_counts[sub_t] = type_counts.get(sub_t, 0) + 1
        sev_counts[r["severity"]] = sev_counts.get(r["severity"], 0) + 1
        status_counts[r["status"]] = status_counts.get(r["status"], 0) + 1

    total_beds = sum(h["total_beds"] for h in hospitals)
    occ_beds = sum(h["occupied_beds"] for h in hospitals)
    free_beds = total_beds - occ_beds
    bed_pct = round(occ_beds / total_beds * 100, 1) if total_beds else 0

    avg_eta = 0
    if plan:
        etas = [p["team_route"]["eta_min"] for p in plan if p.get("team_route")]
        avg_eta = round(sum(etas) / len(etas), 1) if etas else 0

    return {
        "type_counts": type_counts,
        "severity_counts": sev_counts,
        "status_counts": status_counts,
        "total_reports": len(reports),
        "active_incidents": len(plan),
        "teams_total": len(teams),
        "teams_available": sum(1 for t in teams if t["available"]),
        "total_beds": total_beds,
        "occupied_beds": occ_beds,
        "free_beds": free_beds,
        "bed_occupancy_pct": bed_pct,
        "roads_total": len(roads),
        "roads_blocked": sum(1 for r in roads if r["blocked"]),
        "avg_team_eta_min": avg_eta,
        "replan_events": db.query("SELECT COUNT(*) as cnt FROM replan_log", one=True)["cnt"],
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "version": "4.0.0",
        "platform": "RescueMind AI",
        "db_engine": db.DB_ENGINE,
        "frontend": "React + Tailwind CSS + Leaflet",
        "auto_approve": True,
        "bed_turnover_sec": BED_TURNOVER_INTERVAL_SEC,
    }


# ------------------------------------------------------------------ website (React SPA)
FRONTEND_DIST = os.path.join(db.BASE_DIR, "frontend", "dist")
FRONTEND_LEGACY = os.path.join(db.BASE_DIR, "frontend")

if os.path.isdir(FRONTEND_DIST):
    assets_dir = os.path.join(FRONTEND_DIST, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = os.path.join(FRONTEND_DIST, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(
            os.path.join(FRONTEND_DIST, "index.html"),
            headers={"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"},
        )
else:
    app.mount("/", StaticFiles(directory=FRONTEND_LEGACY, html=True), name="frontend")
