"""Raw fictional observations are immutable. Verified incidents are scenario groups."""

import re
from dataclasses import dataclass, fields, replace
from datetime import datetime

from .scenario import Group, Location, Scenario, check_confirmations

MAX_REPORTS = 15


@dataclass(frozen=True)
class Report(Location):
    timestamp: str
    size: int
    description: str
    landmark: str = ""
    needs_access: bool | None = None
    status: str = "pending"
    incident: str | None = None

    details: dict | None = None

    @property
    def time(self) -> datetime:
        return datetime.fromisoformat(self.timestamp)


def parse_report(row: dict) -> Report:
    if not isinstance(row, dict) or row.keys() - {f.name for f in fields(Report)}:
        raise ValueError("Unexpected report fields")
    try:
        report = Report(**row)
    except TypeError as exc:
        raise ValueError("Incomplete report") from exc
    if report.synthetic is not True or not isinstance(report.id, str) or not re.fullmatch(
            r"[A-Za-z0-9_-]{1,20}", report.id):
        raise ValueError("Expected a synthetic report and valid ID")
    if type(report.size) is not int or not 1 <= report.size <= 10000:
        raise ValueError("Invalid reported size")
    for value, limit in [(report.lat, 90), (report.lon, 180)]:
        if type(value) not in (float, int) or not -limit <= value <= limit:
            raise ValueError("Invalid report coordinates")
    if not isinstance(report.timestamp, str) or not re.fullmatch(
            r"2026-12-18T[0-9]{2}:[0-9]{2}", report.timestamp):
        raise ValueError("Use the fictional date 2026-12-18 and local HH:MM")
    try:
        report.time
    except ValueError as exc:
        raise ValueError("Invalid report time") from exc
    for text, limit in [(report.description, 160), (report.landmark, 48)]:
        if (not isinstance(text, str) or len(text) > limit or not text.isprintable()
                or re.search(r"@|(?:\d[ .+()-]*){7}", text)):
            raise ValueError("Use short fictional observations without contact details")
    if report.needs_access is not None and type(report.needs_access) is not bool:
        raise ValueError("Invalid accessibility value")
    if report.details is not None:
        d = report.details
        if type(d) is not dict or d.keys() - {"children", "elderly", "wheelchair", "blankets", "other_needs"}:
            raise ValueError("Invalid report details")
        ages = [d.get(k, 0) for k in ("children", "elderly")]
        if any(type(n) is not int or n < 0 for n in ages) or sum(ages) > report.size:
            raise ValueError("Check children and elderly counts against the total")
        if any(k in d and type(d[k]) is not bool for k in ("wheelchair", "blankets")):
            raise ValueError("Invalid needs")
        needs = d.get("other_needs", "")
        if (type(needs) is not str or len(needs) > 160 or not needs.isprintable()
                or re.search(r"@|(?:\d[ .+()-]*){7}", needs)):
            raise ValueError("Check other fictional needs")
    if report.status in ("pending", "deferred"):
        if report.incident is not None:
            raise ValueError("Unresolved report cannot be counted")
    elif report.status not in ("verified", "linked") or not isinstance(report.incident, str):
        raise ValueError("Invalid review state")
    return report


def ledger(case: Scenario, rows: list) -> list[Report]:
    if not isinstance(rows, list) or len(rows) > MAX_REPORTS:
        raise ValueError(f"Limit of {MAX_REPORTS} synthetic reports per scenario")
    reports = [parse_report(row) for row in rows]
    if len({r.id for r in reports}) != len(reports):
        raise ValueError("Duplicate report ID")
    groups = {g.id for g in case.groups}.union(case.departed)
    if any(r.incident is not None and r.incident not in groups for r in reports):
        raise ValueError("Report references an unknown incident")
    roots = [r.incident for r in reports if r.status == "verified"]
    if len(set(roots)) != len(roots):
        raise ValueError("Only one originating report per incident")
    return reports


def unresolved(reports: list[Report], rid: str) -> Report:
    report = next((r for r in reports if r.id == rid), None)
    if not report or report.incident is not None:
        raise ValueError("Choose a pending or deferred report")
    return report


def review(case: Scenario, reports: list[Report], rid: str, decision: dict) -> tuple[Scenario, list[Report]]:
    report = unresolved(reports, rid)
    if not isinstance(decision, dict):
        raise ValueError("Invalid review decision")
    action = decision.get("action")
    if decision == {"action": "defer"}:
        updated = replace(report, status="deferred")
    else:
        if action not in ("link", "separate") or set(decision) != {"action", "incident", "size", "needs_access"}:
            raise ValueError("Explicitly resolve incident, group size and access")
        gid, size, access = decision["incident"], decision["size"], decision["needs_access"]
        if not isinstance(gid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,24}", gid):
            raise ValueError("Invalid incident ID")
        if type(size) is not int or not 1 <= size <= 10000 or type(access) is not bool:
            raise ValueError("Resolve group size and step-free access")
        if action == "separate":
            if gid in case.departed or len(case.groups) >= 64 or any(p.id == gid for p in (*case.groups, *case.shelters)):
                raise ValueError("A new incident requires a unique ID and space in the scenario")
            new = Group(gid, True, report.lat, report.lon, size, access, report.landmark)
            case = replace(case, groups=(*case.groups, new))
            updated = replace(report, status="verified", incident=gid)
        else:
            if not any(g.id == gid for g in case.groups):
                raise ValueError("Unknown incident")
            if gid in dict(case.arrived) and any(
                    g.id == gid and (g.size, g.needs_access) != (size, access) for g in case.groups):
                raise ValueError("Review with the shelter manager. Cannot change an arrived group.")
            case = replace(case, groups=tuple(
                replace(g, size=size, needs_access=access) if g.id == gid else g for g in case.groups))
            updated = replace(report, status="linked", incident=gid)
        check_confirmations(case)
    return case, [updated if r.id == rid else r for r in reports]
