"""Stateless simulation API. Only raw scenario fields cross the input boundary."""

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

from . import report_api
from .stays import transition, update_shelter
from .allocation import Plan, counterfactual, greedy, optimize, validate
from .scenario import Scenario, metres, parse_scenario
from .simulation import close, confirm, confirmed_plan, marginal, presets

DEMO = parse_scenario(json.loads((Path(__file__).parents[1] / "data/delhi.json").read_text(encoding="utf-8")))
PRESETS = presets(DEMO)
MAX_BYTES = 8192


def request_limit(path: str) -> int:
    return 24576 if path in report_api.ROUTES else MAX_BYTES


def snapshot(case: Scenario) -> dict:
    return {
        **asdict(case),
        "distances": {g.id: {s.id: metres(g, s) for s in case.shelters} for g in case.groups},
        "locked": asdict(confirmed_plan(case)),
    }


def read_plan(case: Scenario, rows: Any) -> Plan:
    if not (isinstance(rows, list) and all(
            isinstance(r, list) and len(r) == 2 and isinstance(r[0], str)
            and (r[1] is None or isinstance(r[1], str)) for r in rows)):
        raise ValueError("Invalid placement data")
    return validate(case, ((g, s) for g, s in rows), "Current")


def calculate(path: str, payload: dict) -> dict:
    if path in report_api.ROUTES:
        case = parse_scenario(payload.pop("scenario", None))
        updated, response = report_api.operate(path, case, payload)
        return {**response, "scenario": snapshot(updated)}
    case = parse_scenario(payload.pop("scenario")) if "scenario" in payload else DEMO
    if path == "/api/stay" and set(payload) == {"shelter", "group", "action"}:
        return snapshot(transition(case, **payload))
    if path == "/api/shelter" and set(payload) == {"shelter", "reviewed"}:
        return snapshot(update_shelter(case, **payload))
    if path == "/api/counterfactual" and set(payload) == {"group", "shelter", "assignments"}:
        gid, sid = payload["group"], payload["shelter"]
        if not isinstance(gid, str) or not isinstance(sid, str):
            raise ValueError("Invalid placement data")
        comparison = counterfactual(case, (gid, sid), read_plan(case, payload["assignments"]))
        return {**comparison, "alternative": asdict(comparison["alternative"])}
    if path == "/api/confirm" and set(payload) == {"assignments"}:
        return snapshot(confirm(case, read_plan(case, payload["assignments"])))
    if path == "/api/close" and set(payload) in ({"shelter"}, {"shelter", "assignments"}):
        before = read_plan(case, payload["assignments"]) if "assignments" in payload else None
        revised, result, report = close(case, payload["shelter"], before)
        return {"scenario": snapshot(revised), "result": asdict(result), "report": report}
    if payload:
        raise ValueError("Unexpected fields")
    if path == "/api/scenario":
        return snapshot(case)
    if path == "/api/greedy":
        return {"plan": asdict(greedy(case))}
    if path == "/api/optimize":
        return {**asdict(optimize(case)), "baseline": asdict(greedy(case))}
    if path == "/api/marginal":
        return marginal(case)
    raise ValueError("Missing request fields")


def dispatch(method: str, path: str, body: bytes, *, extraction_mode: str = "local") -> tuple[int, dict[str, Any]]:
    if len(body) > request_limit(path):
        return 413, {"error": "Request too large"}
    if method == "GET":
        if path == "/api/health":
            return 200, {"status": "ok"}
        if path == "/api/scenario":
            return 200, snapshot(DEMO)
        if path == "/api/reports/demo":
            case, reports = report_api.demo(DEMO)
            return 200, {"scenario": snapshot(case), "reports": reports}
        if path == "/api/presets":
            return 200, {name: snapshot(case) for name, case in PRESETS.items()}
    if method != "POST" or path not in (
        "/api/scenario", "/api/greedy", "/api/optimize", "/api/counterfactual",
        "/api/close", "/api/stay", "/api/shelter", "/api/confirm", "/api/marginal", "/api/reports/extract", *report_api.ROUTES,
    ):
        return 404, {"error": "Unknown endpoint"}
    try:
        payload = json.loads(body.decode("utf-8"))
    except (ValueError, RecursionError):
        return 400, {"error": "Invalid JSON"}
    if not isinstance(payload, dict):
        return 400, {"error": "Expected a JSON object"}
    try:
        if path == "/api/reports/extract":
            from .extraction import extract
            return extract(payload, mode=extraction_mode)
        return 200, calculate(path, payload)
    except ValueError as exc:
        return 400, {"error": str(exc)}
