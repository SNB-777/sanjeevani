"""Pure placement transitions. External counts are never mutated by a stay."""

from dataclasses import asdict, replace

from .scenario import Scenario, check_confirmations, parse_scenario


def transition(case: Scenario, shelter: str, group: str, action: str) -> Scenario:
    check_confirmations(case)
    pair = (group, shelter)
    if action == "arrive" and pair in case.confirmed:
        return replace(case, confirmed=tuple(p for p in case.confirmed if p != pair),
                       arrived=case.arrived + (pair,))
    if action == "depart" and pair in case.arrived:
        if len(case.departed) >= 256:
            raise ValueError("Simulation departure limit reached")
        return replace(case, groups=tuple(g for g in case.groups if g.id != group),
                       arrived=tuple(p for p in case.arrived if p != pair),
                       departed=case.departed + (group,))
    raise ValueError("Check the selected shelter and current placement before recording this change")


def update_shelter(case: Scenario, shelter: dict, reviewed: bool) -> Scenario:
    if not isinstance(shelter, dict) or type(reviewed) is not bool:
        raise ValueError("Invalid shelter update")
    prior = next((s for s in case.shelters if s.id == shelter.get("id")), None)
    if not prior or shelter.get("open") is not prior.open:
        raise ValueError("Use the status action for closures or reopening")
    if any(sid == prior.id for _, sid in case.arrived):
        if not reviewed:
            raise ValueError("Review the people on site before changing this shelter")
        if (prior.lat, prior.lon) != (shelter.get("lat"), shelter.get("lon")):
            raise ValueError("Cannot relocate a shelter with people on site")
    return parse_scenario({
        "groups": [asdict(g) for g in case.groups],
        "shelters": [shelter if s == prior else asdict(s) for s in case.shelters],
        "confirmed": [list(p) for p in case.confirmed],
        "arrived": [list(p) for p in case.arrived],
        "departed": list(case.departed),
    })
