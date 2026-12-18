"""Stateless API for one fixed, synthetic snapshot."""

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

from .allocation import counterfactual, greedy, optimize, validate
from .scenario import metres, parse_scenario

DEMO = parse_scenario(json.loads((Path(__file__).parents[1] / "data/delhi.json").read_text(encoding="utf-8")))
MAX_BYTES = 8192


def dispatch(method: str, path: str, body: bytes) -> tuple[int, dict[str, Any]]:
    if len(body) > MAX_BYTES:
        return 413, {"error": "Request too large"}
    if method == "GET" and path == "/api/health":
        return 200, {"status": "ok"}
    if method == "GET" and path == "/api/scenario":
        distances = {g.id: {s.id: metres(g, s) for s in DEMO.shelters} for g in DEMO.groups}
        return 200, {**asdict(DEMO), "distances": distances}
    if method != "POST" or path not in ("/api/greedy", "/api/optimize", "/api/counterfactual"):
        return 404, {"error": "Unknown endpoint"}
    try:
        payload = json.loads(body.decode("utf-8"))
    except (ValueError, RecursionError):
        return 400, {"error": "Invalid JSON"}
    if path == "/api/counterfactual":
        if not isinstance(payload, dict) or set(payload) != {"group", "shelter", "assignments"}:
            return 400, {"error": "Expected group, shelter and assignments"}
        gid, sid, rows = payload["group"], payload["shelter"], payload["assignments"]
        if not (isinstance(gid, str) and isinstance(sid, str) and isinstance(rows, list)
                and all(isinstance(r, list) and len(r) == 2 and isinstance(r[0], str)
                        and (r[1] is None or isinstance(r[1], str)) for r in rows)):
            return 400, {"error": "Invalid placement data"}
        try:
            current = validate(DEMO, ((g, s) for g, s in rows), "Current")
            comparison = counterfactual(DEMO, (gid, sid), current)
        except ValueError as exc:
            return 400, {"error": str(exc)}
        return 200, {**comparison, "alternative": asdict(comparison["alternative"])}
    if payload != {}:
        return 400, {"error": "Expected an empty JSON object"}
    if path == "/api/greedy":
        return 200, {"plan": asdict(greedy(DEMO))}
    return 200, {**asdict(optimize(DEMO)), "baseline": asdict(greedy(DEMO))}
