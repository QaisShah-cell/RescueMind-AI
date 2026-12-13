"""
ai.py - Decision-Support & AI Engine of RescueMind AI.
  1. priority_score()  -> Incident Prioritization (supports compound multi-hazard emergencies)
  2. a_star()          -> A* Pathfinding on the road network
  3. build_plan()      -> Team Allocation (+ optional support unit) + Multi-Hospital Allocation
  4. compare_plans()   -> Automatic Replanning (detects what changed)
"""
import heapq
import math

from .database import haversine_km

INCIDENT_TYPES = {
    "Earthquake": {"weight": 30, "skill": "rescue"},
    "Building Collapse": {"weight": 30, "skill": "rescue"},
    "Fire": {"weight": 25, "skill": "fire"},
    "Flood": {"weight": 20, "skill": "water"},
    "Landslide": {"weight": 20, "skill": "rescue"},
    "Medical Emergency": {"weight": 20, "skill": "medical"},
    "Road Accident": {"weight": 15, "skill": "medical"},
}

AVERAGE_SPEED_KMH = 40

# ------------------------------------------------------------------ TRIAGE (START method)
# Share of affected people that are CRITICAL (red) / SERIOUS (yellow) at severity 3.
# Everyone else is MINOR (green): treated on scene by the rescue team and released.
TRIAGE_BASE = {
    "Earthquake":        (0.15, 0.25),
    "Building Collapse": (0.18, 0.27),
    "Fire":              (0.12, 0.23),
    "Flood":             (0.06, 0.14),
    "Landslide":         (0.12, 0.23),
    "Medical Emergency": (0.30, 0.40),
    "Road Accident":     (0.20, 0.30),
}
AMBULANCE_CAPACITY = 2          # patients one ambulance carries per trip
MAX_AMBULANCES_PER_HOSPITAL = 3  # ambulances a hospital can send to one incident
LOADING_MIN = 5                  # minutes to load patients at the scene per trip


def triage(incident_type, severity, people):
    """
    Split every affected person into START triage categories.
    Severity scales the injured share: severity 1 -> x0.6, 3 -> x1.0, 5 -> x1.4.
    Returns {"critical", "serious", "minor", "hospital_needed"}; the three groups always sum to `people`.
    """
    people = max(0, int(people or 0))
    if people == 0:
        return {"critical": 0, "serious": 0, "minor": 0, "hospital_needed": 0}
    types = parse_incident_types(incident_type)
    crit_r = max(TRIAGE_BASE.get(t, (0.12, 0.23))[0] for t in types)
    ser_r = max(TRIAGE_BASE.get(t, (0.12, 0.23))[1] for t in types)
    factor = 0.6 + (max(1, min(5, int(severity or 3))) - 1) * 0.2
    critical = min(people, math.ceil(people * crit_r * factor))
    serious = min(people - critical, round(people * ser_r * factor))
    # anyone at a severity 4+ scene with a reported casualty is at least serious
    if critical + serious == 0 and severity >= 4:
        serious = 1
    minor = people - critical - serious
    return {"critical": critical, "serious": serious, "minor": minor, "hospital_needed": critical + serious}


def _val(x):
    return None if x is None else max(0, int(x))


def incident_triage(inc):
    """
    Best available triage for an incident, from most to least reliable:
      1. "confirmed" - the rescue team counted on scene (conf_critical / conf_serious / conf_minor)
      2. "caller"    - the caller answered the SOS questions (unconscious / bleeding / trapped)
      3. "estimate"  - typical injury rates for the incident type and severity (triage())
    Returns the triage dict plus "source" and, when not the model, the model "estimate" for comparison.
    """
    model = triage(inc["incident_type"], inc["severity"], inc["people"])

    conf = [_val(inc.get(k)) for k in ("conf_critical", "conf_serious", "conf_minor")]
    if all(v is not None for v in conf):
        c, s, m = conf
        return {"critical": c, "serious": s, "minor": m, "hospital_needed": c + s,
                "source": "confirmed", "estimate": model}

    unconscious = _val(inc.get("caller_unconscious"))
    bleeding = _val(inc.get("caller_bleeding"))
    trapped = _val(inc.get("caller_trapped"))
    if unconscious is None and bleeding is None and trapped is None:
        return {**model, "source": "estimate"}

    # Callers only see part of the scene, so their answers are a floor, not the full picture:
    # unconscious / not breathing -> critical; bleeding badly / can't walk -> serious;
    # trapped people are assumed to need hospital (serious) unless already counted.
    people = max(0, int(inc["people"] or 0))
    critical = min(people, unconscious or 0)
    serious = min(people - critical, max(bleeding or 0, (trapped or 0) - critical))
    # don't drop below half the model estimate: one caller can't see every casualty
    critical = max(critical, min(people, model["critical"] // 2))
    serious = max(serious, min(people - critical, model["serious"] // 2))
    minor = people - critical - serious
    return {"critical": critical, "serious": serious, "minor": minor, "hospital_needed": critical + serious,
            "source": "caller", "estimate": model, "trapped": trapped or 0}


def ambulance_trips(patients, to_incident_min, to_hospital_min):
    """
    How many ambulances a hospital sends and how many round trips they make.
    Total time = drive to scene + (trips-1) x (load + to hospital + back) + load + to hospital.
    """
    if patients <= 0:
        return {"ambulances": 0, "trips": 0, "total_min": 0}
    needed = math.ceil(patients / AMBULANCE_CAPACITY)
    ambulances = min(needed, MAX_AMBULANCES_PER_HOSPITAL)
    trips = math.ceil(patients / (ambulances * AMBULANCE_CAPACITY))
    cycle = LOADING_MIN + to_hospital_min + to_incident_min
    total = to_incident_min + (trips - 1) * cycle + LOADING_MIN + to_hospital_min
    return {"ambulances": ambulances, "trips": trips, "total_min": round(total)}


def parse_incident_types(incident_type_str):
    """Parse single or compound types (e.g. 'Earthquake + Fire') into a clean ordered list."""
    raw = [p.strip() for p in str(incident_type_str or "").replace(",", "+").split("+") if p.strip()]
    valid = []
    for t in raw:
        if t in INCIDENT_TYPES and t not in valid:
            valid.append(t)
    if not valid and raw:
        return [raw[0]]
    return valid or ["Medical Emergency"]


# ------------------------------------------------------------------ 1. PRIORITY
def priority_score(incident_type, severity, people):
    """
    Score out of 100:
        primary type weight (10-30) + compound hazard bonus (+5 per extra type, max +10)
        + severity (1-5) x 10 + people affected (max 20)
    """
    types = parse_incident_types(incident_type)
    primary_weight = max(INCIDENT_TYPES.get(t, {"weight": 10})["weight"] for t in types)
    compound_bonus = min(10, max(0, len(types) - 1) * 5)
    people_points = min(people, 100) * 0.2
    return round(min(100.0, primary_weight + compound_bonus + severity * 10 + people_points), 1)


# ------------------------------------------------------------------ 2. A* SEARCH
def build_graph(roads):
    """Build adjacency graph skipping blocked roads."""
    graph = {}
    for r in roads:
        if r["blocked"]:
            continue
        cost = r["distance_km"] * r["traffic"]
        graph.setdefault(r["node_a"], []).append((r["node_b"], cost, r["id"], r["distance_km"], r["name"], r["traffic"]))
        graph.setdefault(r["node_b"], []).append((r["node_a"], cost, r["id"], r["distance_km"], r["name"], r["traffic"]))
    return graph


def a_star(graph, nodes, start, goal):
    """
    A* search: f(n) = g(n) + h(n)
    Returns None if no path exists.
    """
    if start not in nodes or goal not in nodes:
        return None

    def h(n):
        a, b = nodes[n], nodes[goal]
        return haversine_km(a["lat"], a["lon"], b["lat"], b["lon"])

    open_list = [(h(start), 0.0, start)]
    best_g = {start: 0.0}
    came_from = {}
    closed = set()
    explored_order = []

    while open_list:
        _, g, current = heapq.heappop(open_list)
        if current in closed:
            continue
        explored_order.append(current)
        if current == goal:
            path, road_names, road_ids, steps, dist = [goal], [], [], [], 0.0
            cur = goal
            while cur != start:
                prev, r_id, d, r_name, traffic, step_g = came_from[cur]
                dist += d
                road_names.append(r_name)
                road_ids.append(r_id)
                h_val = round(h(cur), 3)
                steps.append({
                    "node_id": cur,
                    "name": nodes[cur]["name"],
                    "road_name": r_name,
                    "distance_km": round(d, 2),
                    "traffic": traffic,
                    "g_cost": round(step_g, 3),
                    "h_cost": h_val,
                    "f_cost": round(step_g + h_val, 3),
                })
                path.append(prev)
                cur = prev
            path.reverse()
            road_names.reverse()
            road_ids.reverse()
            steps.reverse()
            start_h = round(h(start), 3)
            steps.insert(0, {
                "node_id": start,
                "name": nodes[start]["name"],
                "road_name": "Origin",
                "distance_km": 0.0,
                "traffic": 1.0,
                "g_cost": 0.0,
                "h_cost": start_h,
                "f_cost": start_h,
            })
            return {
                "path": path,
                "names": [nodes[n]["name"] for n in path],
                "roads": road_names,
                "road_ids": road_ids,
                "coords": [[nodes[n]["lat"], nodes[n]["lon"]] for n in path],
                "distance_km": round(dist, 2),
                "eta_min": max(1, round(g / AVERAGE_SPEED_KMH * 60)),
                "cost": round(g, 3),
                "astar_details": {
                    "nodes_explored": len(explored_order),
                    "steps": steps,
                },
            }
        closed.add(current)
        for neighbour, cost, road_id, d, r_name, traffic in graph.get(current, []):
            new_g = g + cost
            if new_g < best_g.get(neighbour, math.inf):
                best_g[neighbour] = new_g
                came_from[neighbour] = (current, road_id, d, r_name, traffic, new_g)
                heapq.heappush(open_list, (new_g + h(neighbour), new_g, neighbour))
    return None


def infer_vehicle_type(team, incident_type=None):
    skills = set(t_skills(team))
    if incident_type:
        types = parse_incident_types(incident_type)
        req_skills = {INCIDENT_TYPES.get(t, {"skill": "rescue"})["skill"] for t in types}
        if req_skills == {"medical"}:
            return "ambulance"
    types = parse_incident_types(incident_type)
    if "fire" in skills or (incident_type and types[0] == "Fire"):
        return "fire_engine"
    if "water" in skills or (incident_type and types[0] == "Flood"):
        return "water_rescue"
    if "medical" in skills and "rescue" not in skills:
        return "ambulance"
    return "rescue_unit"


def _attach_endpoint(route, lat, lon, is_origin=True):
    """Attach an exact GPS coordinate (hospital or pinned incident) to route start or end with aligned coord_node_ids."""
    if not route:
        return route
    out = dict(route)
    coords = [list(c) for c in route["coords"]]
    node_ids = list(route.get("coord_node_ids") or route["path"])
    if lat is None or lon is None or not coords:
        out["coord_node_ids"] = node_ids
        return out

    anchor = coords[0] if is_origin else coords[-1]
    gap_km = haversine_km(anchor[0], anchor[1], lat, lon)
    if gap_km > 0.02:
        if is_origin:
            coords.insert(0, [lat, lon])
            node_ids.insert(0, None)
        else:
            coords.append([lat, lon])
            node_ids.append(None)
        extra_road_km = round(gap_km * 1.2, 2)
        new_dist = round(out.get("distance_km", 0.0) + extra_road_km, 2)
        new_cost = round(out.get("cost", 0.0) + extra_road_km, 3)
        out["distance_km"] = new_dist
        out["cost"] = new_cost
        out["eta_min"] = max(1, round(new_cost / AVERAGE_SPEED_KMH * 60))

    out["coords"] = coords
    out["coord_node_ids"] = node_ids
    return out


# ------------------------------------------------------------------ 3a. TEAM ALLOCATION
# Cost of sending a team = priority weight x (travel minutes + skill penalty).
# Weighting by priority means a minute saved on a P90 incident counts more than on a P40 one.
NO_SKILL_PENALTY_MIN = 120      # team has none of the needed skills
MISSING_SKILL_PENALTY_MIN = 30  # per needed skill the team lacks (a support unit may cover it)
UNASSIGNED_PENALTY_MIN = 600    # incident left with no team at all
UNREACHABLE = 10 ** 9
# Plan stability: a unit already committed to an incident is only replaced when another one is
# at least this many minutes better. Stops teams flip-flopping on every small change (e.g. each
# road blockage) — a team that is already driving loses time if it is swapped.
STICKY_MIN = 5


def _sticky_cost_units():
    """STICKY_MIN expressed in route-cost units (km x traffic), for comparing routes directly."""
    return STICKY_MIN / 60 * AVERAGE_SPEED_KMH


def _is_current(inc, cand, key="assigned_team_id"):
    return cand is not None and inc.get(key) is not None and cand["team"]["id"] == inc.get(key)


def required_skills(sub_types):
    req = []
    for t_name in sub_types:
        sk = INCIDENT_TYPES.get(t_name, {"skill": "rescue"})["skill"]
        if sk not in req:
            req.append(sk)
    return req


def _team_candidates(incidents, teams, graph, nodes):
    """A* route from every free team to every incident (computed once, shared by both strategies)."""
    out = {}
    for inc in incidents:
        medical_only = inc["req_skills"] == ["medical"]
        cands = []
        for t in teams:
            if not t["available"]:
                continue
            route = a_star(graph, nodes, t["node_id"], inc["node_id"])
            if not route:
                continue
            route = _attach_endpoint(route, inc.get("lat"), inc.get("lon"), is_origin=False)
            skills_set = set(t_skills(t))
            matches = sum(1 for sk in inc["req_skills"] if sk in skills_set)
            pure_med_bonus = 0 if (medical_only and skills_set == {"medical"}) else 1
            cands.append({"team": t, "route": route, "matches": matches, "pure_med_bonus": pure_med_bonus})
        out[inc["id"]] = cands
    return out


def travel_min(route):
    return route["cost"] / AVERAGE_SPEED_KMH * 60


def assignment_cost(inc, cand, sticky=False):
    """
    Priority-weighted cost (in 'weighted minutes') of sending cand's team to inc.
    With sticky=True, keeping the team already committed to inc is STICKY_MIN cheaper.
    """
    if cand is None:
        return inc["score"] / 100 * UNASSIGNED_PENALTY_MIN
    missing = len(inc["req_skills"]) - cand["matches"]
    penalty = NO_SKILL_PENALTY_MIN if cand["matches"] == 0 else missing * MISSING_SKILL_PENALTY_MIN
    tie = 0.01 * cand["pure_med_bonus"]  # prefer dedicated EMS for medical-only calls on a tie
    keep = STICKY_MIN if sticky and _is_current(inc, cand) else 0
    return inc["score"] / 100 * (travel_min(cand["route"]) + penalty - keep) + tie


def hungarian(cost):
    """
    Hungarian (Kuhn-Munkres) algorithm, O(n^3), for a square cost matrix.
    Returns assign where assign[row] = column, minimising the total cost.
    Uses row/column potentials u, v so that reduced costs cost[i][j] - u[i] - v[j] stay >= 0.
    """
    n = len(cost)
    INF = float("inf")
    u = [0.0] * (n + 1)
    v = [0.0] * (n + 1)
    p = [0] * (n + 1)      # p[col] = row matched to col (1-indexed, 0 = free)
    way = [0] * (n + 1)
    for i in range(1, n + 1):
        p[0] = i
        j0 = 0
        minv = [INF] * (n + 1)
        used = [False] * (n + 1)
        while True:
            used[j0] = True
            i0, delta, j1 = p[j0], INF, 0
            for j in range(1, n + 1):
                if not used[j]:
                    cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j], way[j] = cur, j0
                    if minv[j] < delta:
                        delta, j1 = minv[j], j
            for j in range(n + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while True:  # augment along the alternating path
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
            if j0 == 0:
                break
    assign = [0] * n
    for j in range(1, n + 1):
        if p[j]:
            assign[p[j] - 1] = j - 1
    return assign


def _greedy_primary(incidents, cands_by_inc):
    """Baseline: highest priority first, each takes the best-skilled, then closest, free team."""
    used, chosen = set(), {}
    for inc in incidents:
        free = [c for c in cands_by_inc[inc["id"]] if c["team"]["id"] not in used]
        skilled = [c for c in free if c["matches"] > 0]
        pick = None
        keep = _sticky_cost_units()

        def eff(c):  # route cost, with the committed team made STICKY_MIN cheaper
            return c["route"]["cost"] - (keep if _is_current(inc, c) else 0)

        if skilled:
            best = max(c["matches"] for c in skilled)
            pick = min((c for c in skilled if c["matches"] == best),
                       key=lambda c: (eff(c), c["pure_med_bonus"]))
        elif free:
            pick = min(free, key=eff)
        if pick:
            used.add(pick["team"]["id"])
        chosen[inc["id"]] = pick
    return chosen


def _optimal_primary(incidents, cands_by_inc):
    """Globally optimal: minimise the total priority-weighted cost over ALL incidents at once."""
    team_ids = []
    for inc in incidents:
        for c in cands_by_inc[inc["id"]]:
            if c["team"]["id"] not in team_ids:
                team_ids.append(c["team"]["id"])
    n_inc, n_team = len(incidents), len(team_ids)
    if n_inc == 0:
        return {}
    # rows = incidents + one dummy row per team (team stays at base)
    # cols = teams + one dummy "no team" column per incident
    # so every incident can always fall back to "no team", even when no team can reach it.
    size = n_inc + n_team
    lookup = [{c["team"]["id"]: c for c in cands_by_inc[inc["id"]]} for inc in incidents]
    matrix = []
    for r in range(size):
        row = []
        for col in range(size):
            if r >= n_inc:
                row.append(0.0)  # dummy row: a team staying at base / an unused "no team" slot costs nothing
            elif col >= n_team:
                row.append(assignment_cost(incidents[r], None))  # incident gets no team
            else:
                cand = lookup[r].get(team_ids[col])
                row.append(assignment_cost(incidents[r], cand, sticky=True) if cand else UNREACHABLE)
        matrix.append(row)
    assign = hungarian(matrix)
    chosen = {}
    for r, inc in enumerate(incidents):
        col = assign[r]
        cand = lookup[r].get(team_ids[col]) if col < n_team else None
        chosen[inc["id"]] = cand
    return chosen


def _summarise(incidents, chosen):
    total, eta_sum, unassigned, unskilled = 0.0, 0.0, 0, 0
    for inc in incidents:
        c = chosen.get(inc["id"])
        total += assignment_cost(inc, c)
        if c is None:
            unassigned += 1
        else:
            eta_sum += travel_min(c["route"])
            if c["matches"] == 0:
                unskilled += 1
    return {
        "weighted_cost": round(total, 1),
        "total_eta_min": round(eta_sum, 1),
        "unassigned": unassigned,
        "unskilled": unskilled,
    }


def allocate_teams(incidents, cands_by_inc, strategy="optimal"):
    """
    Choose a primary team (and an optional support team) for every incident.
    Runs both strategies so the dashboard can show how much the optimal one saves.
    """
    greedy = _greedy_primary(incidents, cands_by_inc)
    optimal = _optimal_primary(incidents, cands_by_inc)
    g_sum, o_sum = _summarise(incidents, greedy), _summarise(incidents, optimal)
    saved = g_sum["weighted_cost"] - o_sum["weighted_cost"]
    report = {
        "strategy": strategy,
        "greedy": g_sum,
        "optimal": o_sum,
        "saved_weighted_min": round(max(0.0, saved), 1),
        "saved_pct": round(max(0.0, saved) / g_sum["weighted_cost"] * 100, 1) if g_sum["weighted_cost"] else 0.0,
        "changed_incidents": [
            inc["id"] for inc in incidents
            if (greedy.get(inc["id"]) or {}).get("team", {}).get("id") != (optimal.get(inc["id"]) or {}).get("team", {}).get("id")
        ],
    }
    primary = optimal if strategy == "optimal" else greedy

    used = {c["team"]["id"] for c in primary.values() if c}
    by_incident = {}
    for inc in incidents:  # highest priority first, so they get first pick of support units
        req = inc["req_skills"]
        medical_only = req == ["medical"]
        c = primary.get(inc["id"])
        entry = {"team": None, "route": None, "support_team": None, "support_route": None}
        if c is None:
            entry["note"] = (
                "No team can reach this incident (all busy or roads blocked)."
                if not cands_by_inc[inc["id"]]
                else "All reachable teams are committed to higher-impact incidents."
            )
        else:
            team = c["team"]
            entry["team"], entry["route"] = team, c["route"]
            if _is_current(inc, c):
                how = "assigned team en route"
            else:
                how = "optimal assignment" if strategy == "optimal" else "closest available"
            if c["matches"] == 0:
                entry["note"] = f"No free '{req[0]}' unit available — nearest ready unit assigned."
            elif medical_only:
                entry["note"] = "Single medical ambulance dispatched directly to pinned scene."
            else:
                matched = [sk for sk in req if sk in t_skills(team)]
                entry["note"] = f"Covers {', '.join(matched)} ({how}, {c['route']['eta_min']} min)."
            uncovered = [sk for sk in req if sk not in t_skills(team)]
            if uncovered and not medical_only:
                sup = [
                    s for s in cands_by_inc[inc["id"]]
                    if s["team"]["id"] not in used and any(sk in t_skills(s["team"]) for sk in uncovered)
                ]
                if sup:
                    keep = _sticky_cost_units()
                    s = min(sup, key=lambda s: s["route"]["cost"]
                            - (keep if _is_current(inc, s, "assigned_support_id") else 0))
                    used.add(s["team"]["id"])
                    entry["support_team"], entry["support_route"] = s["team"], s["route"]
                    entry["note"] += f" Support dispatch: {s['team']['name']} for {', '.join(uncovered)}."
        by_incident[inc["id"]] = entry
    return {"by_incident": by_incident, "report": report}


# ------------------------------------------------------------------ 3. PLAN
def build_plan(nodes_list, roads, approved_reports, teams, hospitals, strategy="optimal", report=None):
    """
    Build response plan:
      - Rank incidents by priority score (supports compound multi-hazard emergencies)
      - Assign teams with the Hungarian algorithm (strategy="optimal") or greedily by priority
        (strategy="greedy"); pass a dict as `report` to receive the greedy-vs-optimal comparison
      - Single-ambulance dispatch when only medical assistance is needed
      - Rescue-first + ambulance staging for structural/fire/flood disasters
      - Exact pinned GPS coordinate tail routing & single-hospital capacity preference
    """
    nodes = {n["id"]: n for n in nodes_list}
    graph = build_graph(roads)

    incidents = []
    for r in approved_reports:
        item = dict(r)
        node_obj = nodes.get(r["node_id"])
        item["location"] = node_obj["name"] if node_obj else "?"
        if item.get("lat") is None or item.get("lon") is None:
            item["lat"] = node_obj["lat"] if node_obj else 31.48
            item["lon"] = node_obj["lon"] if node_obj else 74.33
        item["score"] = priority_score(r["incident_type"], r["severity"], r["people"])
        item["sub_types"] = parse_incident_types(r["incident_type"])
        item["req_skills"] = required_skills(item["sub_types"])
        incidents.append(item)
    incidents.sort(key=lambda x: (-x["score"], x["id"]))

    candidates_by_inc = _team_candidates(incidents, teams, graph, nodes)
    allocation = allocate_teams(incidents, candidates_by_inc, strategy)
    if report is not None:
        report.update(allocation["report"])

    beds_left = {h["id"]: max(0, h["total_beds"] - h["occupied_beds"]) for h in hospitals}
    plan = []

    for rank, inc in enumerate(incidents, start=1):
        sub_types = inc["sub_types"]
        req_skills = inc["req_skills"]
        primary_skill = req_skills[0]
        medical_only = req_skills == ["medical"]
        inc_lat = inc.get("lat")
        inc_lon = inc.get("lon")
        tri = incident_triage(inc)
        already_admitted = min(tri["hospital_needed"], int(inc.get("admitted") or 0))
        beds_needed = tri["hospital_needed"] - already_admitted

        # ---- rescue / medical unit allocation (decided above for all incidents at once)
        chosen = allocation["by_incident"].get(inc["id"], {})
        team, team_route = chosen.get("team"), chosen.get("route")
        support_team, support_route = chosen.get("support_team"), chosen.get("support_route")
        team_note = chosen.get("note", "No team can reach this incident (all busy or roads blocked).")

        # ---- hospital allocation (prefer 1 single hospital that covers all needed beds)
        allocated_hospitals = []
        hospital_note = ""
        remaining = 0
        if beds_needed == 0 and already_admitted > 0:
            hospital_note = f"All {already_admitted} hospital patient(s) already admitted."
        elif beds_needed == 0:
            hospital_note = "No casualties requiring hospital admission."
        else:
            h_candidates = []
            for h in hospitals:
                if beds_left[h["id"]] <= 0:
                    continue
                to_inc = a_star(graph, nodes, h["node_id"], inc["node_id"])
                to_hosp = a_star(graph, nodes, inc["node_id"], h["node_id"])
                if to_inc and to_hosp:
                    h_lat = h.get("lat") if h.get("lat") is not None else nodes[h["node_id"]]["lat"]
                    h_lon = h.get("lon") if h.get("lon") is not None else nodes[h["node_id"]]["lon"]

                    to_inc_r = _attach_endpoint(to_inc, h_lat, h_lon, is_origin=True)
                    to_inc_r = _attach_endpoint(to_inc_r, inc_lat, inc_lon, is_origin=False)

                    to_hosp_r = _attach_endpoint(to_hosp, inc_lat, inc_lon, is_origin=True)
                    to_hosp_r = _attach_endpoint(to_hosp_r, h_lat, h_lon, is_origin=False)

                    h_candidates.append((h, to_inc_r, to_hosp_r, h_lat, h_lon))

            committed_hosp = inc.get("assigned_hospital_id")

            def hosp_cost(c):  # round-trip cost; the hospital already expecting these patients is kept unless clearly worse
                bonus = _sticky_cost_units() if committed_hosp is not None and c[0]["id"] == committed_hosp else 0
                return c[1]["cost"] + c[2]["cost"] - bonus

            single_fit =[c for c in h_candidates if beds_left[c[0]["id"]] >= beds_needed]
            if single_fit:
                best_h, best_inc_r, best_hosp_r, best_lat, best_lon = min(single_fit, key=hosp_cost)
                beds_left[best_h["id"]] -= beds_needed
                allocated_hospitals.append({
                    "id": best_h["id"],
                    "name": best_h["name"],
                    "node_id": best_h["node_id"],
                    "lat": best_lat,
                    "lon": best_lon,
                    "location": nodes[best_h["node_id"]]["name"],
                    "reserved": beds_needed,
                    "free_now": max(0, best_h["total_beds"] - best_h["occupied_beds"]),
                    "to_incident_route": best_inc_r,
                    "to_hospital_route": best_hosp_r,
                })
                remaining = 0
            else:
                h_candidates.sort(key=hosp_cost)
                remaining = beds_needed
                for h, to_inc_r, to_hosp_r, h_lat, h_lon in h_candidates:
                    if remaining <= 0:
                        break
                    avail = beds_left[h["id"]]
                    if avail <= 0:
                        continue
                    take = min(remaining, avail)
                    beds_left[h["id"]] -= take
                    remaining -= take
                    allocated_hospitals.append({
                        "id": h["id"],
                        "name": h["name"],
                        "node_id": h["node_id"],
                        "lat": h_lat,
                        "lon": h_lon,
                        "location": nodes[h["node_id"]]["name"],
                        "reserved": take,
                        "free_now": max(0, h["total_beds"] - h["occupied_beds"]),
                        "to_incident_route": to_inc_r,
                        "to_hospital_route": to_hosp_r,
                    })

            total_reserved = sum(x["reserved"] for x in allocated_hospitals)
            for ah in allocated_hospitals:
                ah.update(ambulance_trips(
                    ah["reserved"],
                    ah["to_incident_route"]["eta_min"],
                    ah["to_hospital_route"]["eta_min"],
                ))
            # One station ambulance can only do the whole job if it can carry everyone in one trip.
            if medical_only and (beds_needed > AMBULANCE_CAPACITY or len(allocated_hospitals) > 1):
                medical_only = False
                if team:
                    team_note = "Medical unit stabilises patients on scene."
                team_note += f" {beds_needed} patients exceed one ambulance ({AMBULANCE_CAPACITY} seats) — hospital ambulances added."
            if not allocated_hospitals:
                remaining = beds_needed
                hospital_note = f"No hospital with free beds can be reached — {beds_needed} patient(s) waiting for a bed."
            elif medical_only and team and remaining == 0:
                hospital_note = (
                    f"1 ambulance ({team['name']}) assigned for scene-to-hospital transport; "
                    f"{total_reserved} bed(s) reserved at {allocated_hospitals[0]['name']}."
                )
            elif remaining == 0:
                if len(allocated_hospitals) == 1:
                    hospital_note = f"Nearest hospital covers all {beds_needed} needed beds."
                else:
                    hospital_note = f"Dispatched ambulances from {len(allocated_hospitals)} hospitals to cover all {beds_needed} beds."
            else:
                hospital_note = (
                    f"Allocated {total_reserved} of {beds_needed} beds across {len(allocated_hospitals)} hospital(s) — "
                    f"{remaining} patient(s) waiting for a bed (auto-assigned when beds free up)."
                )

        primary_hosp = allocated_hospitals[0] if allocated_hospitals else None

        def _format_team(t_obj, t_type_hint):
            return {
                "id": t_obj["id"],
                "name": t_obj["name"],
                "skills": t_obj["skills"],
                "node_id": t_obj["node_id"],
                "station_name": t_obj.get("station_name") or f"{nodes[t_obj['node_id']]['name']} Station",
                "lead_name": t_obj.get("lead_name") or "Team Lead",
                "lead_phone": t_obj.get("lead_phone") or "+92 300 1122000",
                "vehicle_type": infer_vehicle_type(t_obj, t_type_hint),
                "from": nodes[t_obj["node_id"]]["name"],
            }

        plan.append({
            "rank": rank,
            "incident": inc,
            "score": inc["score"],
            "sub_types": sub_types,
            "required_skill": primary_skill,
            "required_skills": req_skills,
            "medical_only": medical_only,
            "beds_needed": beds_needed,
            "triage": tri,
            "admitted": already_admitted,
            "waiting_for_bed": remaining,
            "ambulances": sum(x.get("ambulances", 0) for x in allocated_hospitals),
            "transport_min": max((x.get("total_min", 0) for x in allocated_hospitals), default=0),
            "team": _format_team(team, inc["incident_type"]) if team else None,
            "team_route": team_route,
            "support_team": _format_team(support_team, inc["incident_type"]) if support_team else None,
            "support_team_route": support_route,
            "team_note": team_note,
            "hospital": {
                "id": primary_hosp["id"],
                "name": primary_hosp["name"],
                "node_id": primary_hosp["node_id"],
                "lat": primary_hosp["lat"],
                "lon": primary_hosp["lon"],
                "location": primary_hosp["location"],
                "reserved": sum(x["reserved"] for x in allocated_hospitals),
                "free_now": primary_hosp["free_now"],
            } if primary_hosp else None,
            "hospital_route": primary_hosp["to_hospital_route"] if primary_hosp else None,
            "hospitals": allocated_hospitals,
            "hospital_note": hospital_note,
        })
    return plan


def t_skills(team):
    return [s.strip() for s in team["skills"].split(",") if s.strip()]


# ------------------------------------------------------------------ 4. REPLANNING
def plan_signature(plan):
    sig = {}
    for p in plan:
        inc = p["incident"]
        sig[str(inc["id"])] = {
            "label": f"Incident #{inc['id']} ({inc['incident_type']} at {inc['location']})",
            "team_id": p["team"]["id"] if p["team"] else None,
            "team_name": p["team"]["name"] if p["team"] else None,
            "team_path": p["team_route"]["path"] if p["team_route"] else None,
            "team_eta": p["team_route"]["eta_min"] if p["team_route"] else None,
            "hosp_ids": [h["id"] for h in p.get("hospitals", [])],
            "hosp_reserved": [(h["id"], h["reserved"]) for h in p.get("hospitals", [])],
            "hosp_name": p["hospital"]["name"] if p["hospital"] else None,
            "hosp_path": p["hospital_route"]["path"] if p["hospital_route"] else None,
            "hosp_eta": p["hospital_route"]["eta_min"] if p["hospital_route"] else None,
        }
    return sig


def compare_plans(old_sig, new_plan, reason):
    messages = []
    for key, n in plan_signature(new_plan).items():
        o = old_sig.get(key)
        if not o:
            continue
        tag = f"[{reason}] {n['label']}: "
        if o["team_id"] != n["team_id"]:
            if n["team_id"] is None:
                messages.append(tag + f"no team available any more (was {o['team_name']}).")
            elif o["team_id"] is None:
                messages.append(tag + f"now assigned to {n['team_name']}.")
            else:
                messages.append(tag + f"rescue team changed from {o['team_name']} to {n['team_name']}.")
        elif n["team_path"] != o["team_path"] and n["team_path"] is not None:
            messages.append(tag + f"route for {n['team_name']} updated (ETA {o['team_eta']} -> {n['team_eta']} min).")

        old_hids = o.get("hosp_ids") or []
        new_hids = n.get("hosp_ids") or []
        old_res = o.get("hosp_reserved") or []
        new_res = n.get("hosp_reserved") or []
        if old_hids != new_hids or old_res != new_res:
            if not new_hids:
                messages.append(tag + "no hospital recommendation available any more.")
            elif not old_hids:
                messages.append(tag + f"hospital(s) assigned: {n['hosp_name']}.")
            else:
                messages.append(tag + f"hospital bed allocation updated (primary: {n['hosp_name']}).")
        elif n["hosp_path"] != o["hosp_path"] and n["hosp_path"] is not None:
            messages.append(tag + f"ambulance route to {n['hosp_name']} updated (ETA {o['hosp_eta']} -> {n['hosp_eta']} min).")
    return messages
