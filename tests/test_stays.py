import json
from dataclasses import asdict, replace

import pytest

from backend.api import DEMO, PRESETS, dispatch
from backend.allocation import optimize
from backend.scenario import parse_scenario
from backend.simulation import close, confirm
from backend.stays import transition, update_shelter


def request(path, case, expected=200, **fields):
    payload = json.dumps({"scenario": asdict(case), **fields}).encode()
    status, response = dispatch("POST", "/api/" + path, payload)
    assert status == expected, response
    return response


def scenario(response):
    return parse_scenario(json.loads(json.dumps({
        k: response[k] for k in ("groups", "shelters", "confirmed", "arrived", "departed")
    })))


def test_capacity_cycle_and_wrong_shelter():
    case = replace(DEMO, groups=(DEMO.groups[1],), shelters=(
        replace(DEMO.shelters[0], capacity=10, occupied=2),))

    def free(state):
        return state.shelters[0].available - request("scenario", state)["locked"]["accommodated"]

    def step(state, action):
        return scenario(request("stay", state, group="G2", shelter="A", action=action))

    plan = request("optimize", case)["plan"]
    assert free(case) == 8
    reserved = scenario(request("confirm", case, assignments=[list(p) for p in plan["assignments"]]))
    assert free(reserved) == 5
    arrived = step(reserved, "arrive")
    assert not arrived.confirmed and free(arrived) == 5
    assert confirm(arrived, optimize(arrived).plan) == arrived
    departed = step(arrived, "depart")
    assert free(departed) == 8
    assert departed.shelters == case.shelters and departed.departed == ("G2",)
    assert not optimize(departed).plan.assignments
    for state, action in [(case, "arrive"), (reserved, "depart"), (arrived, "arrive"),
                          (departed, "depart"), (departed, "arrive"), (reserved, "cancel")]:
        with pytest.raises(ValueError):
            transition(state, "A", "G2", action)
    for state, action in [(reserved, "arrive"), (arrived, "depart")]:
        with pytest.raises(ValueError):
            transition(state, "B", "G2", action)
    assert [free(c) for c in (case, reserved, arrived, departed)] == [8, 5, 5, 8]


def test_review_and_reoptimization():
    case = PRESETS["Sudden shelter closure"]
    arrived = transition(confirm(case, optimize(case).plan), "B", "G1", "arrive")
    with pytest.raises(ValueError, match="on site"):
        close(arrived, "B")
    revised, result, _ = close(arrived, "A")
    assert revised.arrived == (("G1", "B"),)
    assert ("G1", "B") in result.plan.assignments
    assert result.plan.accommodated == 9
    edit = asdict(arrived.shelters[1])
    with pytest.raises(ValueError, match="Review"):
        update_shelter(arrived, dict(edit, capacity=10), False)
    with pytest.raises(ValueError):
        update_shelter(arrived, dict(edit, capacity=2), True)
    with pytest.raises(ValueError):
        update_shelter(arrived, dict(edit, lat=20), True)
    larger = scenario(request("shelter", arrived, shelter=dict(edit, capacity=8), reviewed=True))
    assert larger.arrived == arrived.arrived
    assert ("G1", "B") in optimize(replace(larger, confirmed=())).plan.assignments


@pytest.mark.parametrize("changes", [
    {"confirmed": [["G2", "A"]]}, {"arrived": [["G2", "A"], ["G2", "A"]]},
    {"departed": ["G2"]}, {"departed": ["old", "old"]}, {"arrived": [["missing", "A"]]},
])
def test_invalid_snapshots(changes):
    raw = json.loads(json.dumps(asdict(DEMO)))
    raw["arrived"] = [["G2", "A"]]
    with pytest.raises(ValueError):
        parse_scenario({**raw, **changes})


def test_citizen_submission_through_departure():
    case = PRESETS["Sudden shelter closure"]
    report = dict(id="R-test", synthetic=True, timestamp="2026-12-18T20:15",
                  size=2, description="Two at the arch", lat=28.65, lon=77.238)
    inbox = request("reports/add", case, reports=[], report=report)
    assert inbox["reports"][0]["status"] == "pending" and scenario(inbox["scenario"]) == case
    assert inbox["analysis"]["method"] == "duplicate-v1"
    duplicate = request("reports/add", case, expected=400, reports=inbox["reports"], report=report)
    assert duplicate["error"] == "Duplicate report ID"
    reviewed = request("reports/review", case, reports=inbox["reports"], id=report["id"],
                       decision=dict(action="separate", incident="new", size=2, needs_access=False))
    case = scenario(reviewed["scenario"])
    locked = confirm(case, optimize(case).plan)
    sid = dict(locked.confirmed)["new"]
    arrived = transition(locked, sid, "new", "arrive")
    departed = transition(arrived, sid, "new", "depart")
    assert "new" not in dict(optimize(departed).plan.assignments)
    again = request("reports/add", departed, reports=reviewed["reports"], report=dict(report, id="R-next"))
    assert len(again["analysis"]["matches"]) == 1
    repeat = request("reports/review", departed, expected=400, reports=again["reports"], id="R-next",
                     decision=dict(action="separate", incident="new", size=2, needs_access=False))
    assert "unique ID" in repeat["error"]
