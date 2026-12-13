"""
Tests for the RescueMind AI engine (backend/ai.py).
Run from the project folder:  venv\\Scripts\\python -m pytest
"""
import itertools
import random

import pytest

from backend import ai


# ------------------------------------------------------------------ small test map
#   1 ---2km--- 2 ---2km--- 3
#   |                       |
#   +---------10km----------+
NODES = [
    {"id": 1, "name": "North", "lat": 31.50, "lon": 74.30},
    {"id": 2, "name": "Centre", "lat": 31.51, "lon": 74.31},
    {"id": 3, "name": "South", "lat": 31.52, "lon": 74.32},
]


def road(rid, a, b, km, traffic=1.0, blocked=0):
    return {"id": rid, "node_a": a, "node_b": b, "distance_km": km,
            "traffic": traffic, "blocked": blocked, "name": f"R{rid}"}


def roads(blocked_ids=()):
    rs = [road(1, 1, 2, 2), road(2, 2, 3, 2), road(3, 1, 3, 10)]
    for r in rs:
        r["blocked"] = 1 if r["id"] in blocked_ids else 0
    return rs


def team(tid, node, skills, available=1):
    return {"id": tid, "name": f"T{tid}", "skills": skills, "node_id": node, "available": available}


def report(rid, node, kind="Earthquake", severity=3, people=10, admitted=0):
    return {"id": rid, "incident_type": kind, "node_id": node, "severity": severity,
            "people": people, "admitted": admitted}


def hospital(hid, node, total, occupied=0):
    return {"id": hid, "name": f"H{hid}", "node_id": node, "total_beds": total, "occupied_beds": occupied}


def nodes_by_id():
    return {n["id"]: n for n in NODES}


# ------------------------------------------------------------------ 1. priority score
def test_priority_score_matches_readme_example():
    # Flood (20) + severity 5 (50) + 80 people (16) = 86
    assert ai.priority_score("Flood", 5, 80) == 86.0


def test_priority_score_caps_at_100_and_adds_compound_bonus():
    assert ai.priority_score("Earthquake", 5, 1000) == 100.0
    single = ai.priority_score("Fire", 2, 10)
    compound = ai.priority_score("Fire + Flood", 2, 10)
    assert compound == single + 5


# ------------------------------------------------------------------ 2. A* search
def test_a_star_finds_shortest_path():
    route = ai.a_star(ai.build_graph(roads()), nodes_by_id(), 1, 3)
    assert route["path"] == [1, 2, 3]          # 4 km via the centre, not the 10 km bypass
    assert route["distance_km"] == 4


def test_a_star_avoids_blocked_road():
    route = ai.a_star(ai.build_graph(roads(blocked_ids={1})), nodes_by_id(), 1, 3)
    assert route["path"] == [1, 3]
    assert 1 not in route["road_ids"]


def test_a_star_respects_traffic():
    rs = roads()
    rs[0]["traffic"] = 5.0                     # heavy jam on 1-2 makes the bypass cheaper
    route = ai.a_star(ai.build_graph(rs), nodes_by_id(), 1, 3)
    assert route["path"] == [1, 3]


def test_a_star_returns_none_when_unreachable():
    assert ai.a_star(ai.build_graph(roads(blocked_ids={1, 3})), nodes_by_id(), 1, 3) is None


# ------------------------------------------------------------------ 3. triage
@pytest.mark.parametrize("kind", list(ai.INCIDENT_TYPES))
@pytest.mark.parametrize("severity", [1, 3, 5])
@pytest.mark.parametrize("people", [0, 1, 7, 20, 250])
def test_triage_accounts_for_every_person(kind, severity, people):
    t = ai.triage(kind, severity, people)
    assert t["critical"] + t["serious"] + t["minor"] == people
    assert t["hospital_needed"] == t["critical"] + t["serious"]
    assert min(t.values()) >= 0


def test_triage_higher_severity_sends_more_to_hospital():
    low = ai.triage("Earthquake", 1, 100)["hospital_needed"]
    high = ai.triage("Earthquake", 5, 100)["hospital_needed"]
    assert high > low


def test_incident_triage_uses_estimate_when_nothing_else_known():
    t = ai.incident_triage(report(1, 2, "Earthquake", 5, 20))
    assert t["source"] == "estimate"
    assert (t["critical"], t["serious"], t["minor"]) == (5, 7, 8)


def test_incident_triage_uses_caller_answers():
    rep = report(1, 2, "Road Accident", 3, 10)
    rep.update(caller_unconscious=4, caller_bleeding=3, caller_trapped=0)
    t = ai.incident_triage(rep)
    assert t["source"] == "caller"
    assert t["critical"] == 4 and t["serious"] == 3 and t["minor"] == 3
    assert t["critical"] + t["serious"] + t["minor"] == 10


def test_caller_answers_never_go_below_half_the_estimate():
    rep = report(1, 2, "Earthquake", 5, 20)          # estimate: 5 critical, 7 serious
    rep.update(caller_unconscious=0, caller_bleeding=0, caller_trapped=0)
    t = ai.incident_triage(rep)
    assert t["critical"] >= 2 and t["serious"] >= 3   # a single caller can't see everyone


def test_trapped_people_count_as_needing_hospital():
    rep = report(1, 2, "Building Collapse", 3, 10)
    rep.update(caller_unconscious=1, caller_bleeding=0, caller_trapped=6)
    t = ai.incident_triage(rep)
    assert t["hospital_needed"] >= 6


def test_confirmed_triage_overrides_everything_and_changes_the_plan():
    rep = report(1, 2, "Earthquake", 5, 20)
    rep.update(caller_unconscious=8, caller_bleeding=8)
    hosps = [hospital(1, 3, total=50)]
    teams = [team(1, 1, "rescue")]
    before = ai.build_plan(NODES, roads(), [rep], teams, hosps)[0]

    rep.update(conf_critical=1, conf_serious=2, conf_minor=17)   # team found far fewer injured
    after = ai.build_plan(NODES, roads(), [rep], teams, hosps)[0]
    assert after["triage"]["source"] == "confirmed"
    assert after["triage"]["hospital_needed"] == 3
    assert after["hospital"]["reserved"] == 3 < before["hospital"]["reserved"]
    assert after["ambulances"] <= before["ambulances"]


def test_ambulance_trips_respect_capacity():
    t = ai.ambulance_trips(9, to_incident_min=6, to_hospital_min=5)
    assert t["ambulances"] == ai.MAX_AMBULANCES_PER_HOSPITAL
    assert t["ambulances"] * t["trips"] * ai.AMBULANCE_CAPACITY >= 9
    assert ai.ambulance_trips(0, 6, 5)["trips"] == 0


# ------------------------------------------------------------------ 4. Hungarian algorithm
def test_hungarian_matches_brute_force():
    rng = random.Random(42)
    for _ in range(100):
        n = rng.randint(1, 6)
        m = [[rng.randint(0, 50) for _ in range(n)] for _ in range(n)]
        assign = ai.hungarian(m)
        assert sorted(assign) == list(range(n))
        best = min(sum(m[i][p[i]] for i in range(n)) for p in itertools.permutations(range(n)))
        assert sum(m[i][assign[i]] for i in range(n)) == best


def test_optimal_beats_greedy_on_classic_trap():
    """
    Two fire incidents, two fire teams, on one road:   D --2km-- A --1km-- B --1km-- C
    Team 1 waits at B (close to both incidents), team 2 at D (close only to A).
    Greedy: A (top priority) grabs team 1 (1 km), so C gets team 2 (4 km)  -> 5 km in total.
    Optimal: A gets team 2 (2 km), C gets team 1 (1 km)                     -> 3 km in total.
    """
    nodes = [{"id": i, "name": n, "lat": 31.5, "lon": 74.3 + x / 100}
             for i, n, x in [(1, "A", 0), (2, "B", 1), (3, "C", 2), (4, "D", -2)]]
    rs = [road(1, 4, 1, 2), road(2, 1, 2, 1), road(3, 2, 3, 1)]
    teams = [team(1, 2, "fire"), team(2, 4, "fire")]
    reports = [report(1, 1, "Fire", 5, 50),           # P85 at A
               report(2, 3, "Fire", 5, 40)]           # P83 at C
    greedy_plan = ai.build_plan(nodes, rs, reports, teams, [], strategy="greedy")
    rep = {}
    optimal_plan = ai.build_plan(nodes, rs, reports, teams, [], strategy="optimal", report=rep)

    greedy_team = {p["incident"]["id"]: p["team"]["id"] for p in greedy_plan}
    optimal_team = {p["incident"]["id"]: p["team"]["id"] for p in optimal_plan}
    assert greedy_team == {1: 1, 2: 2}
    assert optimal_team == {1: 2, 2: 1}
    assert rep["optimal"]["weighted_cost"] < rep["greedy"]["weighted_cost"]
    assert rep["optimal"]["total_eta_min"] < rep["greedy"]["total_eta_min"]
    assert sorted(rep["changed_incidents"]) == [1, 2]


# ------------------------------------------------------------------ plan stability (sticky units)
#   A(1) --4km-- C(3)          team 1 waits at A and is already committed to the incident at C
#   A(1) --5km-- B(2) --0km-- C (via B: 5 km)
#   D(4) --3.5km-- C           team 2 waits at D
STICKY_NODES = [{"id": i, "name": n, "lat": 31.5 + y / 100, "lon": 74.3 + x / 100}
                for i, n, x, y in [(1, "A", 0, 0), (2, "B", 2, 2), (3, "C", 3, 0), (4, "D", 5, 0)]]


def sticky_roads(direct_blocked=False, bypass_km=5):
    return [road(1, 1, 3, 4, blocked=1 if direct_blocked else 0),
            road(2, 1, 2, bypass_km), road(3, 2, 3, 0.01), road(4, 4, 3, 3.5)]


@pytest.mark.parametrize("strategy", ["optimal", "greedy"])
def test_committed_team_is_kept_when_switch_saves_little(strategy):
    teams = [team(1, 1, "rescue"), team(2, 4, "rescue")]
    rep = report(1, 3, "Earthquake", 4, 0)
    rs = sticky_roads(direct_blocked=True)        # team 1 now needs ~7.5 min, team 2 only ~5.3 min

    fresh = ai.build_plan(STICKY_NODES, rs, [rep], teams, [], strategy=strategy)[0]
    assert fresh["team"]["id"] == 2                # with no history, the closer team wins

    rep["assigned_team_id"] = 1                    # but team 1 is already driving there
    kept = ai.build_plan(STICKY_NODES, rs, [rep], teams, [], strategy=strategy)[0]
    assert kept["team"]["id"] == 1                 # ~2 min gain is not worth a swap
    assert "en route" in kept["team_note"]


@pytest.mark.parametrize("strategy", ["optimal", "greedy"])
def test_committed_team_is_replaced_when_switch_saves_a_lot(strategy):
    teams = [team(1, 1, "rescue"), team(2, 4, "rescue")]
    rep = report(1, 3, "Earthquake", 4, 0)
    rep["assigned_team_id"] = 1
    rs = sticky_roads(direct_blocked=True, bypass_km=20)   # team 1 detour ~30 min vs ~5 min
    p = ai.build_plan(STICKY_NODES, rs, [rep], teams, [], strategy=strategy)[0]
    assert p["team"]["id"] == 2


def test_committed_team_is_replaced_when_unavailable():
    teams = [team(1, 1, "rescue", available=0), team(2, 4, "rescue")]
    rep = report(1, 3, "Earthquake", 4, 0)
    rep["assigned_team_id"] = 1
    p = ai.build_plan(STICKY_NODES, sticky_roads(), [rep], teams, [])[0]
    assert p["team"]["id"] == 2


def test_committed_hospital_is_kept_when_switch_saves_little():
    hosps = [hospital(1, 1, total=50), hospital(2, 4, total=50)]   # H2 at D is slightly closer
    rep = report(1, 3, "Earthquake", 4, 10)
    fresh = ai.build_plan(STICKY_NODES, sticky_roads(), [rep], [], hosps)[0]
    assert fresh["hospital"]["id"] == 2
    rep["assigned_hospital_id"] = 1
    kept = ai.build_plan(STICKY_NODES, sticky_roads(), [rep], [], hosps)[0]
    assert kept["hospital"]["id"] == 1


def test_repeated_blockages_do_not_make_the_team_flip_flop():
    """Block roads one by one; once committed, the team only changes when it is cut off badly."""
    teams = [team(1, 1, "rescue"), team(2, 4, "rescue")]
    rep = report(1, 3, "Earthquake", 4, 0)
    base = sticky_roads()
    base[3]["distance_km"] = 4.5                       # team 2: 6.75 min, team 1: 6 min -> team 1 first
    seen = []
    for blocked in [set(), {1}, {1}, {1}]:             # blocking A-C makes team 1 7.5 min (team 2 now faster)
        rs = [dict(r, blocked=1 if r["id"] in blocked else 0) for r in base]
        p = ai.build_plan(STICKY_NODES, rs, [rep], teams, [])[0]
        rep["assigned_team_id"] = p["team"]["id"]      # what replan() commits
        seen.append(p["team"]["id"])
    assert seen == [1, 1, 1, 1]

    # without the commitment, the planner would have swapped to team 2 after the block
    rep["assigned_team_id"] = None
    rs = [dict(r, blocked=1 if r["id"] == 1 else 0) for r in base]
    assert ai.build_plan(STICKY_NODES, rs, [rep], teams, [])[0]["team"]["id"] == 2


# ------------------------------------------------------------------ 5. full plan
def test_team_used_only_once():
    reports = [report(1, 1), report(2, 2), report(3, 3)]
    teams = [team(1, 1, "rescue"), team(2, 3, "rescue")]
    plan = ai.build_plan(NODES, roads(), reports, teams, [])
    used = [p["team"]["id"] for p in plan if p["team"]]
    assert len(used) == len(set(used)) == 2
    assert sum(1 for p in plan if p["team"] is None) == 1


def test_unavailable_team_is_never_assigned():
    plan = ai.build_plan(NODES, roads(), [report(1, 2)], [team(1, 2, "rescue", available=0), team(2, 3, "rescue")], [])
    assert plan[0]["team"]["id"] == 2


def test_skilled_team_preferred_over_closer_unskilled():
    teams = [team(1, 2, "medical"), team(2, 3, "fire")]
    plan = ai.build_plan(NODES, roads(), [report(1, 2, "Fire", 4, 5)], teams, [])
    assert plan[0]["team"]["id"] == 2


def test_patients_wait_when_beds_run_out_and_are_assigned_later():
    rep = report(1, 2, "Earthquake", 5, 20)          # 12 need hospital
    hosps = [hospital(1, 3, total=10, occupied=6)]   # only 4 free
    p = ai.build_plan(NODES, roads(), [rep], [team(1, 1, "rescue")], hosps)[0]
    assert p["hospital"]["reserved"] == 4
    assert p["waiting_for_bed"] == p["triage"]["hospital_needed"] - 4

    rep["admitted"] = 4                              # first 4 delivered
    hosps[0]["occupied_beds"] = 0                    # beds freed by discharges
    p = ai.build_plan(NODES, roads(), [rep], [team(1, 1, "rescue")], hosps)[0]
    assert p["waiting_for_bed"] == 0
    assert p["hospital"]["reserved"] == p["triage"]["hospital_needed"] - 4


def test_compare_plans_reports_reroute_after_blockage():
    reports, teams = [report(1, 3)], [team(1, 1, "rescue")]
    before = ai.build_plan(NODES, roads(), reports, teams, [])
    after = ai.build_plan(NODES, roads(blocked_ids={2}), reports, teams, [])
    msgs = ai.compare_plans(ai.plan_signature(before), after, "Road blocked")
    assert any("route" in m for m in msgs)
