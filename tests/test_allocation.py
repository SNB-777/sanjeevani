from dataclasses import asdict, replace
from itertools import permutations, product

import pytest
from ortools.sat.python import cp_model

from backend.allocation import counterfactual, greedy, optimize, validate
from backend.api import DEMO
from backend.scenario import metres, parse_scenario

A, B = DEMO.shelters
G1, G2, G3 = DEMO.groups


def exhaustive(case, force=None):
    """Independent enumeration including the unassigned option."""
    scores = []
    for choices in product((None, *case.shelters), repeat=len(case.groups)):
        pairs = [(g, s) for g, s in zip(case.groups, choices) if s]
        if force and force not in [(g.id, s.id) for g, s in pairs]:
            continue
        if any(not s.open or (g.needs_access and not s.accessible) for g, s in pairs):
            continue
        if any(sum(g.size for g, dest in pairs if dest == s) >
               s.capacity - s.occupied - s.buffer - s.reserved for s in case.shelters):
            continue
        scores.append((sum(g.size for g, s in pairs), -sum(g.size * metres(g, s) for g, s in pairs)))
    return max(scores)


def test_distances_and_orders():
    assert [[metres(g, s) for s in DEMO.shelters] for g in DEMO.groups] == [
        [1130, 1455], [695, 2063], [596, 2735]]
    assert greedy(DEMO).unassigned == 2
    assert greedy(DEMO).assignments == (("G1", "A"), ("G2", "B"), ("G3", None))
    assert [greedy(replace(DEMO, groups=p)).score for p in permutations(DEMO.groups)] == [
        (7, -10709), (6, -9990), (9, -9097), (9, -9097), (9, -9097), (9, -9097)]


@pytest.mark.parametrize("case", [
    DEMO,
    replace(DEMO, shelters=(replace(A, capacity=3), B)),
    replace(DEMO, shelters=(replace(A, open=False), B)),
    replace(DEMO, groups=(replace(G1, needs_access=True), G2, G3),
            shelters=(A, replace(B, accessible=False))),
    replace(DEMO, shelters=(replace(A, capacity=8, occupied=1, reserved=1, buffer=1), B)),
    replace(DEMO, shelters=(replace(A, capacity=9), replace(B, capacity=9))),
    replace(DEMO, shelters=()),
    replace(DEMO, groups=()),
])
def test_against_enumeration(case):
    result = optimize(case)
    assert result.coverage_status == result.distance_status == "OPTIMAL"
    assert result.plan.score == exhaustive(case)
    assert result.plan.score >= greedy(case).score


def test_forcing_and_proof():
    plan = optimize(DEMO).plan
    assert plan.score == (9, -9097) and plan.unassigned == 0
    assert plan.assignments == (("G1", "B"), ("G2", "A"), ("G3", "A"))
    answer = counterfactual(DEMO, ("G1", "A"), plan)
    assert answer["alternative"].plan.score == exhaustive(DEMO, ("G1", "A")) == (7, -10709)
    assert answer["people_delta"] == -2 and answer["distance_delta"] == 1612
    with pytest.raises(ValueError):
        optimize(replace(DEMO, shelters=(replace(A, open=False),)), ("G1", "A"))


def test_timeout_preserves_only_eligible_incumbents():
    for force in [None, ("G2", "A")]:
        result = optimize(DEMO, force, seconds_per_stage=0)
        assert (result.coverage_status, result.distance_status) == ("UNKNOWN", "NOT_RUN")
        assert result.plan == greedy(DEMO, force)


def test_second_stage_timeout(monkeypatch):
    solve = cp_model.CpSolver.solve
    calls = 0

    def timeout_second(self, model):
        nonlocal calls
        calls += 1
        if calls == 2:
            self.parameters.max_time_in_seconds = 0
        return solve(self, model)

    monkeypatch.setattr(cp_model.CpSolver, "solve", timeout_second)
    result = optimize(DEMO)
    assert result.plan.accommodated == 9
    assert result.distance_status == "UNKNOWN"


@pytest.mark.parametrize("rows", [
    [("G1", "A"), ("G1", "B"), ("G2", None), ("G3", None)],
    [("G1", "A"), ("G2", "A"), ("G3", None)],
    [("G1", "X"), ("G2", "A"), ("G3", None)],
    [("G1", "B"), ("G2", "A")],
])
def test_invalid_assignments(rows):
    with pytest.raises(ValueError):
        validate(DEMO, rows, "test")


@pytest.mark.parametrize("field,value", [
    ("lat", float("nan")), ("lon", 181), ("open", 1), ("capacity", True),
    ("reserved", -1), ("occupied", 6), ("synthetic", False), ("id", "G2"), ("other", 0),
])
def test_bad_inputs(field, value):
    data = {k: list(v) for k, v in asdict(DEMO).items()}
    data["shelters"][0][field] = value
    with pytest.raises(ValueError):
        parse_scenario(data)


def test_feasible_does_not_start_distance_stage(monkeypatch):
    solve = cp_model.CpSolver.solve

    def feasible(self, model):
        assert solve(self, model) == cp_model.OPTIMAL
        return cp_model.FEASIBLE

    monkeypatch.setattr(cp_model.CpSolver, "solve", feasible)
    result = optimize(DEMO)
    assert result.plan.accommodated == 9
    assert (result.coverage_status, result.distance_status) == ("FEASIBLE", "NOT_RUN")
    answer = counterfactual(DEMO, ("G1", "A"), result.plan)
    assert "at least" not in answer["explanation"].lower()


def test_no_values_read_on_solver_failure(monkeypatch):
    def fail_if_called(*args):
        pytest.fail("Attempted to read a solution from an invalid model")

    monkeypatch.setattr(cp_model.CpSolver, "solve", lambda *_: cp_model.MODEL_INVALID)
    monkeypatch.setattr(cp_model.CpSolver, "boolean_value", fail_if_called)
    result = optimize(DEMO)
    assert result.plan == greedy(DEMO)
    assert (result.coverage_status, result.distance_status) == ("MODEL_INVALID", "NOT_RUN")


def test_accessibility_checked_independently():
    case = replace(DEMO, groups=(replace(G1, needs_access=True),),
                   shelters=(replace(A, accessible=False),))
    assert greedy(case).unassigned == optimize(case).plan.unassigned == 4
    with pytest.raises(ValueError):
        validate(case, [("G1", "A")], "test")


@pytest.mark.parametrize("size", [0, -1, True, 2.5, 10001])
def test_invalid_group_size(size):
    data = {key: list(rows) for key, rows in asdict(DEMO).items()}
    data["groups"][0]["size"] = size
    with pytest.raises(ValueError):
        parse_scenario(data)
