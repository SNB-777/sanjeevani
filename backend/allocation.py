"""Whole-group allocation, with a separate check of every candidate."""

from collections import Counter
from dataclasses import dataclass
from typing import Iterable
from time import monotonic

from ortools.sat.python import cp_model

from .scenario import Scenario, metres

Assignment = tuple[str, str | None]
Force = tuple[str, str]


@dataclass(frozen=True)
class Plan:
    assignments: tuple[Assignment, ...]
    accommodated: int
    unassigned: int
    person_metres: int
    source: str

    @property
    def score(self) -> tuple[int, int]:
        return self.accommodated, -self.person_metres


@dataclass(frozen=True)
class Result:
    plan: Plan
    coverage_status: str
    distance_status: str


def validate(case: Scenario, rows: Iterable[Assignment], source: str, force: Force | None = None) -> Plan:
    """Check raw rows before converting to a lookup so duplicates cannot disappear."""
    groups = {g.id: g for g in case.groups}
    shelters = {s.id: s for s in case.shelters}
    used: Counter[str] = Counter()
    seen = set()
    people = distance = pending = 0
    raw = tuple(rows)
    for gid, sid in raw:
        if gid in seen or gid not in groups:
            raise ValueError("Duplicate or unknown group")
        seen.add(gid)
        group = groups[gid]
        if sid is None:
            pending += group.size
            continue
        shelter = shelters.get(sid)
        if not shelter or not shelter.open or (group.needs_access and not shelter.accessible):
            raise ValueError("Unknown or incompatible shelter")
        used[sid] += group.size
        if used[sid] > shelter.available:
            raise ValueError("Capacity exceeded")
        people += group.size
        distance += group.size * metres(group, shelter)
    if seen != groups.keys() or (force is not None and force not in raw):
        raise ValueError("Missing group or forced placement")
    if not set(case.confirmed).issubset(raw):
        raise ValueError("Confirmed placement changed")
    return Plan(raw, people, pending, distance, source)


def greedy(case: Scenario, force: Force | None = None) -> Plan:
    remaining = {s.id: s.available for s in case.shelters}
    rows: list[Assignment] = []
    # Reserve a required placement first, even for a later arrival.
    fixed = dict(case.confirmed)
    if force:
        if force[0] in fixed and fixed[force[0]] != force[1]:
            raise ValueError("Cannot move a confirmed group")
        fixed[force[0]] = force[1]
    for gid, sid in fixed.items():
        group = next((g for g in case.groups if g.id == gid), None)
        shelter = next((s for s in case.shelters if s.id == sid), None)
        if not group or not shelter or not shelter.accepts(group) or remaining[sid] < group.size:
            raise ValueError("Placement conflicts with access, capacity or confirmations")
        remaining[sid] -= group.size
    for group in case.groups:
        if group.id in fixed:
            rows.append((group.id, fixed[group.id]))
            continue
        choices = (s for s in case.shelters if s.accepts(group) and remaining[s.id] >= group.size)
        closest = min(choices, key=lambda s: (metres(group, s), s.id), default=None)
        if closest:
            remaining[closest.id] -= group.size
        rows.append((group.id, closest.id if closest else None))
    return validate(case, rows, "Nearest First", force)


def optimize(case: Scenario, force: Force | None = None, *, seconds_per_stage: float = 1.0,
             deadline: float | None = None, incumbent: Plan | None = None) -> Result:
    if not 0 <= seconds_per_stage <= 2:
        raise ValueError("Invalid stage budget")
    best = greedy(case, force)
    if incumbent:
        previous = validate(case, incumbent.assignments, "Baseline", force)
        best = max(best, previous, key=lambda plan: plan.score)
    if deadline is not None and monotonic() >= deadline:
        return Result(best, "NOT_RUN", "NOT_RUN")
    model = cp_model.CpModel()
    variables: dict[Assignment, cp_model.IntVar] = {}
    coverage, distance = [], []
    for group in case.groups:
        missing = model.new_bool_var(f"unassigned_{group.id}")
        variables[group.id, None] = missing
        options = [missing]
        for shelter in case.shelters:
            if shelter.accepts(group):
                x = model.new_bool_var(f"{group.id}_{shelter.id}")
                variables[group.id, shelter.id] = x
                options.append(x)
                coverage.append(group.size * x)
                distance.append(group.size * metres(group, shelter) * x)
        model.add_exactly_one(options)
    for shelter in case.shelters:
        model.add(sum(g.size * variables[g.id, shelter.id] for g in case.groups
                      if (g.id, shelter.id) in variables) <= shelter.available)
    for placement in case.confirmed:
        model.add(variables[placement] == 1)
    if force:
        model.add(variables[force] == 1)

    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.random_seed = 0
    solver.parameters.max_time_in_seconds = seconds_per_stage

    def run(incumbent: Plan) -> tuple[str, Plan]:
        if deadline is not None:
            left = deadline - monotonic()
            if left <= 0:
                return "NOT_RUN", incumbent
            solver.parameters.max_time_in_seconds = min(seconds_per_stage, left)
        status = solver.solve(model)
        if status not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
            return status.name, incumbent
        rows = [pair for pair, var in variables.items() if solver.boolean_value(var)]
        candidate = validate(case, rows, "CP-SAT", force)
        return status.name, max(candidate, incumbent, key=lambda plan: plan.score)

    model.maximize(sum(coverage))
    first, best = run(best)
    second = "NOT_RUN"
    if first == "OPTIMAL":
        model.add(sum(coverage) == best.accommodated)
        model.minimize(sum(distance))
        second, best = run(best)
    return Result(best, first, second)


def counterfactual(case: Scenario, force: Force, current: Plan) -> dict:
    """Compare with the displayed snapshot, even if its solver timed out."""
    before = validate(case, current.assignments, current.source)
    if force in before.assignments:
        raise ValueError("Choose a different shelter")
    alternative = optimize(case, force)
    after = alternative.plan
    delta = after.accommodated - before.accommodated
    cost = after.person_metres - before.person_metres
    if delta < 0 and alternative.coverage_status == "OPTIMAL":
        summary = f"At least {-delta} fewer people can be accommodated than in this plan."
    elif delta == 0 and alternative.distance_status == "OPTIMAL" and cost > 0:
        summary = f"Keeping the same coverage requires at least {cost:,} extra person-metres."
    else:
        summary = f"The alternative found changes coverage by {delta:+d} and person-metres by {cost:+,d}."
    name = next(s.name for s in case.shelters if s.id == force[1])
    return {"alternative": alternative, "people_delta": delta, "distance_delta": cost,
            "explanation": f"With {force[0]} at {name}, {after.accommodated} people fit. {summary}"}
