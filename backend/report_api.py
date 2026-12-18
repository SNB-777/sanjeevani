"""Stateless report queue operations. A scenario group is one verified incident."""

import json
from dataclasses import asdict, replace
from pathlib import Path

from .matching import rank
from .reports import ledger, parse_report, review, unresolved
from .scenario import Scenario

ROUTES = {"/api/reports/add", "/api/reports/analyze", "/api/reports/review"}


def demo(original: Scenario) -> tuple[Scenario, list]:
    rows = json.loads((Path(__file__).parents[1] / "data/reports.json").read_text(encoding="utf-8"))
    # Seed only the two fictional coordinator-verified observations.
    case = replace(original, groups=())
    reports = []
    for row in rows:
        if row["status"] == "verified":
            reports.append(parse_report({**row, "status": "pending", "incident": None}))
            case, reports = review(case, reports, row["id"], {
                "action": "separate", "incident": row["incident"],
                "size": row["size"], "needs_access": row["needs_access"]})
        else:
            reports.append(parse_report(row))
    return case, [asdict(r) for r in reports]


def operate(path: str, case: Scenario, payload: dict) -> tuple[Scenario, dict]:
    rows = payload.pop("reports", None)
    reports = ledger(case, rows)
    if path == "/api/reports/add" and set(payload) == {"report"}:
        report = parse_report(payload["report"])
        if report.status != "pending":
            raise ValueError("New reports must be pending")
        reports = ledger(case, [*rows, payload["report"]])
    elif path == "/api/reports/analyze" and set(payload) == {"id"}:
        report = unresolved(reports, payload["id"])
    elif path == "/api/reports/review" and set(payload) == {"id", "decision"}:
        updated, reports = review(case, reports, payload["id"], payload["decision"])
        return updated, {"reports": [asdict(r) for r in reports], "changed": updated != case}
    else:
        raise ValueError("Invalid report operation")
    return case, {"reports": [asdict(r) for r in reports], "analysis": rank(report, reports),
                  "id": report.id, "changed": False}
