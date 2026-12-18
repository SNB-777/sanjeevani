import json
from dataclasses import asdict, replace
from itertools import product

import pytest

from backend.allocation import counterfactual, greedy, optimize, validate
from backend.api import DEMO, PRESETS, dispatch
from backend.scenario import metres, parse_scenario
from backend.simulation import close, confirm, marginal


def raw(case):
    return json.loads(json.dumps(asdict(case)))


def exhaustive(case):
    scores = []
    for choices in product([None, *case.shelters], repeat=len(case.groups)):
        pairs = list(zip(case.groups, choices))
        placed = [(g, s) for g, s in pairs if s]
        if not set(case.confirmed) <= {(g.id, s.id) for g, s in placed}:
            continue
        if any(not s.open or (g.needs_access and not s.accessible) for g, s in placed):
            continue
        if any(sum(g.size for g, dest in placed if dest == s)
               > s.capacity - s.occupied - s.buffer - s.reserved for s in case.shelters):
            continue
        scores.append((sum(g.size for g, _ in placed), -sum(g.size * metres(g, s) for g, s in placed)))
    return max(scores)


@pytest.mark.parametrize("case", PRESETS.values())
def test_roundtrip_and_marginals(case):
    assert parse_scenario(raw(case)) == case
    assert optimize(case).plan.score == exhaustive(case)
    start = raw(case)
    analysis = marginal(case)
    assert analysis["proven"]
    for row in analysis["options"]:
        trial = replace(case, shelters=tuple(
            replace(s, capacity=s.capacity + 1) if s.id == row["id"] else s for s in case.shelters))
        assert (row["plan"]["accommodated"], -row["plan"]["person_metres"]) == exhaustive(trial)
    assert raw(case) == start


def test_one_bed():
    case = PRESETS["One bed short"]
    result = marginal(case)
    assert result["baseline"]["plan"]["accommodated"] == 7
    assert result["leaders"] == ["A"]
    assert [(r["id"], r["gain"], r["plan"]["person_metres"]) for r in result["options"]] == [
        ("A", 2, 9097), ("B", 2, 16179)]


def test_ties_and_no_benefit():
    case = PRESETS["One bed short"]
    a, b = case.shelters
    tied = replace(case, shelters=(a, replace(b, lat=a.lat, lon=a.lon)))
    assert marginal(tied)["leaders"] == ["A", "B"]
    assert marginal(DEMO)["leaders"] == []
    assert marginal(replace(case, shelters=(replace(a, open=False),)))["options"] == []


def test_budget_exhausted():
    case = PRESETS["One bed short"]
    result = marginal(case, seconds=0)
    assert not result["proven"] and not result["leaders"]
    assert all(row["coverage_status"] == "NOT_RUN" for row in result["options"])
    assert all(row["plan"]["accommodated"] >= result["baseline"]["plan"]["accommodated"]
               for row in result["options"])


@pytest.mark.parametrize("sid", ["A", "B"])
def test_closure(sid):
    case = PRESETS["Sudden shelter closure"]
    locked = confirm(case, optimize(case).plan)
    revised, outcome, report = close(locked, sid)
    assert outcome.plan.score == exhaustive(revised)
    assert report["people"] == (5 if sid == "A" else 4)
    assert set(revised.confirmed) == {p for p in locked.confirmed if p[1] != sid}
    assert set(revised.confirmed) <= set(outcome.plan.assignments)
    assert all(s == "C" for _, s in report["reassigned"])
    assert next(s for s in revised.shelters if s.id == sid).available == 0
    assert greedy(revised).accommodated == 9


def test_confirmations_hold_across_analysis_and_timeout():
    locked = confirm(DEMO, greedy(DEMO))
    assert optimize(locked, seconds_per_stage=0).plan == greedy(locked)
    assert optimize(locked).plan.score == exhaustive(locked)
    for row in marginal(locked)["options"]:
        assert set(locked.confirmed) <= set(row["plan"]["assignments"])
    with pytest.raises(ValueError):
        validate(locked, optimize(DEMO).plan.assignments, "tampered")
    with pytest.raises(ValueError):
        counterfactual(locked, ("G1", "B"), greedy(locked))


@pytest.mark.parametrize("field,value", [("capacity", 4), ("occupied", 1), ("reserved", 1), ("buffer", 1)])
def test_conflicting_reduction(field, value):
    data = raw(confirm(DEMO, optimize(DEMO).plan))
    data["shelters"][0][field] = value
    with pytest.raises(ValueError, match="Review confirmed"):
        parse_scenario(data)


def test_deduct_once_and_access():
    data = raw(DEMO)
    data["shelters"][0].update(capacity=10, occupied=2, reserved=1, buffer=2)
    case = parse_scenario(data)
    assert case.shelters[0].available == 5
    assert optimize(confirm(case, optimize(case).plan)).plan.accommodated == 9
    access = PRESETS["Accessibility constraint"]
    assert greedy(access).accommodated == 4 and optimize(access).plan.accommodated == 9


@pytest.mark.parametrize("key,value", [
    ("id", "G1"), ("id", "B"), ("lat", -91), ("lon", "0"), ("name", " "),
    ("available", 100), ("distance", 0),
])
def test_bad_dynamic_shelter(key, value):
    data = raw(DEMO)
    data["shelters"][0][key] = value
    with pytest.raises(ValueError):
        parse_scenario(data)


def test_dynamic_edits_and_explanation():
    data = raw(DEMO)
    data["groups"].insert(0, dict(data["groups"][1], id="NEW", label="Test", size=1))
    case = parse_scenario(data)
    assert greedy(case).assignments[0] == ("NEW", "A")
    data["groups"].pop(0)
    data["groups"][0].update(lat=28.638, lon=77.229, size=3)
    status, response = dispatch("POST", "/api/scenario", json.dumps({"scenario": data}).encode())
    assert status == 200 and response["distances"]["G1"]["B"] == 0
    assert response["distances"]["G1"]["A"] != 1130
    edited = parse_scenario(data)
    plan = optimize(edited).plan
    answer = counterfactual(edited, ("G1", "A"), plan)
    forced = replace(edited, confirmed=(("G1", "A"),))
    assert answer["alternative"].plan.score == exhaustive(forced)
    assert answer["distance_delta"] == -exhaustive(forced)[1] - plan.person_metres
