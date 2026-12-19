"""Pure scenario transitions and bounded what-if comparisons."""

from dataclasses import asdict, replace
from time import monotonic

from .allocation import Plan, Result, optimize, validate
from .scenario import Scenario, Shelter


def presets(original: Scenario) -> dict[str, Scenario]:
    a, b = original.shelters
    first, second, third = original.groups
    return {
        "Nine beds, nine people": original,
        "One bed short": replace(original, shelters=(replace(a, capacity=4), b)),
        "Accessibility constraint": replace(
            original, shelters=(a, replace(b, accessible=False)),
            groups=(first, replace(second, needs_access=True), replace(third, needs_access=True))),
        "Sudden shelter closure": replace(original, shelters=(
            a, b, Shelter("C", True, 28.653, 77.238, 5, 0, 0, 0, True, True, "Shelter C"))),
    }


def confirmed_plan(case: Scenario) -> Plan:
    fixed = dict(case.fixed)
    return validate(case, [(g.id, fixed.get(g.id)) for g in case.groups], "Confirmed")


def confirm(case: Scenario, plan: Plan) -> Scenario:
    checked = validate(case, plan.assignments, "Current")
    return replace(case, confirmed=tuple((g, s) for g, s in checked.assignments if s is not None and (g, s) not in case.arrived))


def close(case: Scenario, sid: str, previous: Plan | None = None) -> tuple[Scenario, Result, dict]:
    shelter = next((s for s in case.shelters if s.id == sid and s.open), None)
    if not shelter:
        raise ValueError("Choose an open shelter")
    if any(dest == sid for _, dest in case.arrived):
        raise ValueError("People are on site. Review with the manager before closure. Record only actual simulated departures.")
    before = validate(case, previous.assignments, "Previous") if previous else confirmed_plan(case)
    affected = [gid for gid, dest in before.assignments if dest == sid]
    revised = replace(case,
                      shelters=tuple(replace(s, open=False) if s.id == sid else s for s in case.shelters),
                      confirmed=tuple(pair for pair in case.confirmed if pair[1] != sid))
    result = optimize(revised)
    old = dict(before.assignments)
    return revised, result, {
        "shelter": shelter.name, "lost": shelter.available, "before": asdict(before),
        "affected": affected, "people": sum(g.size for g in case.groups if g.id in affected),
        "preserved": revised.fixed,
        "reassigned": [(g, dest) for g, dest in result.plan.assignments if dest and old[g] != dest],
    }


def marginal(case: Scenario, seconds: float = 3.0) -> dict:
    """Solve sequentially. All candidates can reuse the unchanged baseline as a feasible plan."""
    if not 0 <= seconds <= 3:
        raise ValueError("Invalid analysis budget")
    deadline = monotonic() + seconds
    baseline = optimize(case, deadline=deadline)
    proven = baseline.distance_status == "OPTIMAL"
    options = []
    for s in case.shelters:
        if not s.open or s.capacity >= 10000:
            continue
        trial = replace(case, shelters=tuple(
            replace(t, capacity=t.capacity + 1) if t.id == s.id else t for t in case.shelters))
        result = optimize(trial, deadline=deadline, incumbent=baseline.plan)
        proven = proven and result.distance_status == "OPTIMAL"
        options.append((s, result))
    options.sort(key=lambda pair: pair[1].plan.score, reverse=True)
    leaders = []
    if not options:
        message = "No open shelter below the capacity limit."
    elif not proven:
        message = "Incomplete proof. These are the best plans found. No proven recommendation."
    elif options[0][1].plan.score <= baseline.plan.score:
        message = "One extra bed cannot improve coverage or person-distance here."
    else:
        best = options[0][1].plan
        leaders = [s.id for s, r in options if r.plan.score == best.score]
        names = ", ".join(s.name for s, _ in options if s.id in leaders)
        prefix = "Tied options" if len(leaders) > 1 else "Recommended"
        gain = best.accommodated - baseline.plan.accommodated
        message = (f"{prefix} — {names}. {gain:+d} people at {best.person_metres:,} person-metres. "
                   "Among plans with maximum coverage this is the minimum distance.")
    return {
        "baseline": asdict(baseline), "proven": proven, "leaders": leaders, "message": message,
        "options": [{"id": s.id, "name": s.name, "added": 1,
                     "gain": r.plan.accommodated - baseline.plan.accommodated,
                     "distance_delta": r.plan.person_metres - baseline.plan.person_metres,
                     **asdict(r)} for s, r in options],
    }
