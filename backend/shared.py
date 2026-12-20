"""Fictional sessions. Bearer grants are demo capabilities, never staff identities."""
import hashlib
import json
import re
import secrets
import time
from dataclasses import asdict
from datetime import datetime, timezone

from . import api, report_api
from .session_store import Store, encode
from .shared_actions import CITIZEN, COORD, MANAGER, READ_ONLY, apply, projection, require

BASE = "/api/sessions"
CONFLICT = (409, {"error": "Session changed. Refresh, review and retry against the new revision."})


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def initial(case, reports):
    sid = secrets.token_urlsafe(18)
    grants, invites = {}, {}
    for role, scope in [(COORD, None), (CITIZEN, None), *((MANAGER, s.id) for s in case.shelters)]:
        token = sid + "." + secrets.token_urlsafe(32)
        grants[digest(token)] = [role, scope]
        invites[role + (" " + scope if scope else "")] = token
    state = dict(schema=1, case=json.loads(encode(asdict(case))), reports=reports, operations={},
                 events=[], receipts=[], grants=grants)
    return dict(sessionId=sid, revision=0, expiresAt=int(time.time()) + 86400, state=state), invites


def authorize(store, sid, actor):
    item = store.load(sid)
    if not item or actor not in item["state"]["grants"]:
        raise PermissionError
    if item["expiresAt"] <= int(time.time()):
        raise TimeoutError("expired")
    return item, item["state"]["grants"][actor]


def receipt(item, actor, key, fingerprint):
    for row in item["state"]["receipts"]:
        if row["actor"] == actor and row["key"] == key:
            if row["hash"] != fingerprint:
                return 409, {"error": "Request key already used for another action."}
            return 200, row["outcome"]


def command(store, sid, actor, item, grant, payload):
    require(payload.keys() == {"key", "revision", "op", "args"})
    key, rev, op, args = (payload[k] for k in ("key", "revision", "op", "args"))
    require(type(rev) is int and rev >= 0 and isinstance(op, str) and isinstance(key, str)
            and re.fullmatch(r"[A-Za-z0-9_-]{8,64}", key))
    fingerprint = digest(json.dumps([op, args], sort_keys=True, allow_nan=False))
    if prior := receipt(item, actor, key, fingerprint):
        return prior
    if item["revision"] != rev:
        return CONFLICT
    state = item["state"]
    outcome = apply(state, grant, op, args)
    if op in READ_ONLY:
        return 200, dict(outcome, revision=rev)
    item["revision"] = outcome["revision"] = rev + 1
    state["receipts"] = state["receipts"][-31:] + [
        dict(actor=actor, key=key, hash=fingerprint, outcome=outcome)]
    page = "Reports" if op in ("add", "review") else "Shelters" if "shelter" in args else "Allocation"
    event = dict(id=str(rev + 1), simulationId=sid, role=grant[0], page=page,
                 at=datetime.now(timezone.utc).isoformat(), title="Simulation · " + op,
                 detail=outcome.get("reference") or args.get("shelter") or args.get("id") or f"Revision {rev+1}")
    state["events"] = [event, *state["events"][:49]]
    if store.put(item, rev, int(time.time())):
        return 200, outcome
    current, _ = authorize(store, sid, actor)
    return receipt(current, actor, key, fingerprint) or CONFLICT


def handle(store: Store, path: str, body: bytes, authorization: str = ""):
    if len(body) > api.MAX_BYTES:
        return 413, {"error": "Request too large"}
    try:
        payload = json.loads(body.decode())
        require(isinstance(payload, dict))
        if path == BASE:
            require(payload.keys() == {"preset"})
            name = payload["preset"]
            case, reports = report_api.demo(api.DEMO) if name == "Duplicate reports" else (api.PRESETS[name], [])
            item, invites = initial(case, reports)
            if store.put(item, None, int(time.time())):
                return 201, {"invites": invites}
            return CONFLICT
        match = re.fullmatch(r"Bearer ([\w-]{24})\.[\w-]{43}", authorization, re.ASCII)
        if not match:
            raise PermissionError
        actor = digest(authorization[7:])
        sid = match[1]
        item, grant = authorize(store, sid, actor)
        if path == BASE + "/read":
            require(not payload or (payload.keys() == {"revision"} and type(payload["revision"]) is int))
            if payload.get("revision") == item["revision"]:
                return 200, {"unchanged": True, "revision": item["revision"]}
            return 200, projection(item, grant)
        if path == BASE + "/command":
            return command(store, sid, actor, item, grant, payload)
        return 404, {"error": "Unknown endpoint"}
    except PermissionError:
        return 403, {"error": "Invitation or action unavailable."}
    except TimeoutError as exc:
        if exc.args == ("expired",):
            return 410, {"error": "Simulation expired."}
        raise
    except (KeyError, ValueError, TypeError, RecursionError, OverflowError):
        return 400, {"error": "Check action, report limits, beds and current placements."}
