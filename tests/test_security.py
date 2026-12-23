"""
Security tests: password hashing, admin-only actions, login expiry, wrong-password lockout and
private data on the public tracking page.

They call the API functions directly on a throw-away SQLite database (the real rescuemind.db is
never touched), so no web server or extra packages are needed.
"""
import importlib
import sys
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from starlette.requests import Request


@pytest.fixture(scope="module")
def app(tmp_path_factory):
    from backend import database as db
    db.DB_PATH = str(tmp_path_factory.mktemp("sec") / "test.db")
    db.pymysql = None                     # force SQLite, never a local MySQL server
    sys.modules.pop("backend.main", None)
    main = importlib.import_module("backend.main")   # runs init_db() + secure_passwords()
    yield main, db
    sys.modules.pop("backend.main", None)


@pytest.fixture(autouse=True)
def clear_lockouts(app):
    app[1].execute("DELETE FROM login_failures")


def req(ip="10.0.0.1"):
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": (ip, 1234)})


def login(main, username, password, ip="10.0.0.1"):
    res = main.staff_login(main.StaffLoginIn(username=username, password=password), req(ip))
    return "Bearer " + res["token"]


def status_of(fn, *args, **kw):
    try:
        fn(*args, **kw)
    except HTTPException as e:
        return e.status_code
    return 200


# ------------------------------------------------------------------ 1. password hashing
def test_hash_roundtrip_and_salt(app):
    _, db = app
    h1, h2 = db.hash_password("secret99"), db.hash_password("secret99")
    assert h1 != h2                               # random salt: same password, different hash
    assert "secret99" not in h1 and len(h1) <= 80  # fits the VARCHAR(80) columns
    assert db.verify_password("secret99", h1)
    assert not db.verify_password("secret98", h1)
    assert not db.verify_password("secret99", "secret99")   # plain text is never accepted


def test_no_plain_text_passwords_in_database(app):
    _, db = app
    staff = db.query("SELECT password FROM staff_users")
    hosps = db.query("SELECT officer_password FROM hospitals")
    assert staff and hosps
    assert all(db.is_hashed(r["password"]) for r in staff)
    assert all(db.is_hashed(r["officer_password"]) for r in hosps)
    assert db.query("SELECT 1 FROM staff_users WHERE password='admin123'") == []


def test_demo_logins_still_work_after_hashing(app):
    main, _ = app
    assert login(main, "admin", "admin123")
    assert login(main, "coordinator", "rescue1122")
    assert status_of(login, main, "admin", "wrong") == 401


def test_hospital_login_uses_hash(app):
    main, db = app
    hid = db.query("SELECT id FROM hospitals ORDER BY id LIMIT 1", one=True)["id"]
    db.execute("UPDATE hospitals SET officer_password=? WHERE id=?", (db.hash_password("ward-pass"), hid))
    body = main.HospitalLoginIn(hospital_id=hid, password="ward-pass")
    assert main.hospital_login(body, req())["ok"]
    bad = main.HospitalLoginIn(hospital_id=hid, password="hosp123")
    assert status_of(main.hospital_login, bad, req()) == 401


# ------------------------------------------------------------------ 2. admin-only actions
def test_coordinator_cannot_use_admin_actions(app):
    main, db = app
    coord = login(main, "coordinator", "rescue1122")
    hid = db.query("SELECT id FROM hospitals ORDER BY id LIMIT 1", one=True)["id"]
    tid = db.query("SELECT id FROM teams ORDER BY id LIMIT 1", one=True)["id"]
    assert status_of(main.reset_all, coord) == 403
    assert status_of(main.get_hospital_credentials, coord) == 403
    assert status_of(main.delete_hospital, hid, coord) == 403
    assert status_of(main.delete_team, tid, coord) == 403
    new_h = main.HospitalIn(name="Test Hospital", node_id=1, total_beds=10, occupied_beds=0, officer_password="abcdef")
    assert status_of(main.add_hospital, new_h, coord) == 403
    # still allowed: normal dispatcher work, e.g. updating beds without touching the password
    h = db.query("SELECT * FROM hospitals WHERE id=?", (hid,), one=True)
    beds = main.HospitalIn(name=h["name"], node_id=h["node_id"], total_beds=h["total_beds"], occupied_beds=0)
    assert status_of(main.update_hospital, hid, beds, coord) == 200
    pwd = main.HospitalIn(name=h["name"], node_id=h["node_id"], total_beds=h["total_beds"],
                          occupied_beds=0, officer_password="newpass1")
    assert status_of(main.update_hospital, hid, pwd, coord) == 403


def test_admin_can_set_but_never_read_hospital_passwords(app):
    main, db = app
    admin = login(main, "admin", "admin123")
    rows = main.get_hospital_credentials(admin)["hospitals"]
    assert rows and all("officer_password" not in r for r in rows)
    h = db.query("SELECT * FROM hospitals ORDER BY id LIMIT 1", one=True)
    body = main.HospitalIn(name=h["name"], node_id=h["node_id"], total_beds=h["total_beds"],
                           occupied_beds=h["occupied_beds"], officer_password="fresh-pass")
    main.update_hospital(h["id"], body, admin)
    stored = db.query("SELECT officer_password FROM hospitals WHERE id=?", (h["id"],), one=True)["officer_password"]
    assert db.verify_password("fresh-pass", stored)
    short = body.model_copy(update={"officer_password": "abc"})
    assert status_of(main.update_hospital, h["id"], short, admin) == 400


# ------------------------------------------------------------------ 3. login expiry
def test_login_expires_after_session_hours(app):
    main, db = app
    tok = login(main, "coordinator", "rescue1122")
    assert main._get_session(tok)
    old = (datetime.now() - timedelta(hours=main.SESSION_HOURS, minutes=1)).strftime("%Y-%m-%d %H:%M:%S")
    db.execute("UPDATE sessions SET created_at=? WHERE token=?", (old, tok.split()[1]))
    assert main._get_session(tok) is None
    assert status_of(main.get_analytics, tok) == 401         # expired token is refused


# ------------------------------------------------------------------ 4. wrong-password limit
def test_lockout_after_too_many_wrong_passwords(app):
    main, _ = app
    for _ in range(main.MAX_FAILED_LOGINS):
        assert status_of(login, main, "admin", "guess", "6.6.6.6") == 401
    assert status_of(login, main, "admin", "admin123", "6.6.6.6") == 429   # even the right one
    assert login(main, "admin", "admin123", "10.0.0.9")                    # other address unaffected


def test_successful_login_resets_the_counter(app):
    main, _ = app
    for _ in range(main.MAX_FAILED_LOGINS - 1):
        login_fail = status_of(login, main, "coordinator", "nope", "7.7.7.7")
        assert login_fail == 401
    assert login(main, "coordinator", "rescue1122", "7.7.7.7")
    assert status_of(login, main, "coordinator", "nope", "7.7.7.7") == 401   # not locked


# ------------------------------------------------------------------ 5. public tracking privacy
def test_tracking_hides_caller_details_and_needs_tracking_id(app):
    main, _ = app
    rep = main.create_report(main.ReportIn(
        incident_types=["Fire"], node_id=1, severity=3, people=2,
        reporter_name="Ali Raza Khan", reporter_phone="0300-1234567"), None)
    out = main.public_track_incident(rep["tracking_id"], req())["report"]
    assert out["reporter_name"] == "Ali K."
    assert out["reporter_phone"] == "0300-•••••67"
    assert "1234567" not in str(out) and "public_user_id" not in out
    # the plain incident number no longer works
    assert status_of(main.public_track_incident, str(rep["id"]), req()) == 404


def test_tracking_guesses_are_limited(app):
    main, _ = app
    for _ in range(main.MAX_FAILED_LOGINS):
        assert status_of(main.public_track_incident, "RM-ZZZZZ", req("8.8.8.8")) == 404
    assert status_of(main.public_track_incident, "RM-ZZZZZ", req("8.8.8.8")) == 429


def test_masking_helpers(app):
    main, _ = app
    assert main._mask_phone("+92 300 1234567") == "9230-••••••67"
    assert main._mask_phone("") == "•••"
    assert main._mask_name("Hamza") == "Hamza"
    assert main._mask_name("") == "Anonymous"


# ------------------------------------------------------------------ 6. serverless-safe (Vercel)
def test_lockout_is_stored_in_the_database(app):
    """Wrong tries live in the DB, so another server copy (or a restart) still sees them."""
    main, db = app
    for _ in range(main.MAX_FAILED_LOGINS):
        status_of(login, main, "admin", "guess", "9.9.9.9")
    rows = db.query("SELECT lkey FROM login_failures")
    assert len(rows) == main.MAX_FAILED_LOGINS and all("9.9.9.9" in r["lkey"] for r in rows)
    assert status_of(login, main, "admin", "admin123", "9.9.9.9") == 429


def test_only_one_request_claims_a_turnover_round(app):
    _, db = app
    db.upsert_meta("claim_test", "100")
    assert db.claim_meta("claim_test", "100", "200") is True
    assert db.claim_meta("claim_test", "100", "300") is False    # the second copy loses
    assert db.get_meta("claim_test")["value"] == "200"


def test_bed_turnover_runs_on_request_only_after_the_interval(app, monkeypatch):
    main, db = app
    ticks = []
    monkeypatch.setattr(main, "_run_bed_turnover_tick", lambda: ticks.append(1))
    now = 1_000_000.0
    monkeypatch.setattr(main.time, "time", lambda: now)
    db.upsert_meta(main.TURNOVER_META_KEY, f"{now - 5:.3f}")          # only 5 s ago
    main._maybe_bed_turnover()
    assert ticks == []
    db.upsert_meta(main.TURNOVER_META_KEY, f"{now - main.BED_TURNOVER_INTERVAL_SEC - 1:.3f}")
    main._maybe_bed_turnover()
    assert ticks == [1]
    main._maybe_bed_turnover()                                        # same moment: already done
    assert ticks == [1]
    db.upsert_meta(main.TURNOVER_META_KEY, f"{now - 3600:.3f}")       # an hour asleep
    main._maybe_bed_turnover()
    assert len(ticks) == 1 + main.MAX_CATCHUP_TICKS                   # catch-up is capped


# ------------------------------------------------------------------ published hospital beds
def test_old_bed_totals_are_upgraded_once_and_manual_edits_kept(app):
    _, db = app
    beds = lambda n: db.query("SELECT total_beds FROM hospitals WHERE name=?", (n,), one=True)["total_beds"]
    assert beds("Mayo Hospital") == 2484                              # fresh database: published total
    try:
        db.execute("UPDATE hospitals SET total_beds=180, occupied_beds=126 WHERE name='Mayo Hospital'")
        db.execute("UPDATE hospitals SET total_beds=777 WHERE name='Jinnah Hospital'")
        db.upsert_meta("bed_data_version", "old")
        db.upgrade_hospital_beds()
        assert beds("Mayo Hospital") == 2484                          # old demo value replaced
        assert beds("Jinnah Hospital") == 777                         # edited by hand: kept
        db.execute("UPDATE hospitals SET total_beds=180 WHERE name='Mayo Hospital'")
        db.upgrade_hospital_beds()
        assert beds("Mayo Hospital") == 180                           # runs only once
    finally:
        for n, _node, total, occ, *_ in db.HOSPITALS:
            db.execute("UPDATE hospitals SET total_beds=?, occupied_beds=? WHERE name=?", (total, occ, n))


def test_every_hospital_has_beds_and_an_old_value_to_upgrade_from(app):
    _, db = app
    assert {h[0] for h in db.HOSPITALS} == set(db.OLD_DEMO_BEDS)
    assert all(0 < h[3] < h[2] for h in db.HOSPITALS)
