"""Authorized actions on one private copy. The service owns revision and persistence."""
import json
import secrets
from dataclasses import asdict, replace

from . import api, report_api, simulation, stays
from .reports import ledger
from .scenario import parse_scenario
from .session_store import encode

COORD = "Coordinator"
MANAGER = "Shelter manager"
CITIZEN = "Citizen"
STOCK = {"Blankets", "Meal portions", "First-aid kits"}
ISSUES = ("Heating unavailable", "Water interruption", "Entrance obstructed", "Supply delivery delayed")
FIELDS = {
    "add": "report", "review": "id decision", "analyze": "id", "optimize": "", "greedy": "",
    "confirm": "", "release": "", "reserve": "group shelter", "close": "shelter",
    "reopen": "shelter", "stay": "shelter group action", "edit": "row reviewed", "group": "row order",
    "remove": "group", "stock": "shelter stock", "raise": "shelter kind",
    "acknowledge": "shelter", "resolve": "shelter", "counterfactual": "group shelter",
    "marginal": "",
}
READ_ONLY = {"analyze", "counterfactual", "marginal"}
ALLOWED = {COORD: set(FIELDS) - {"stay", "stock", "raise"},
           CITIZEN: {"add"}, MANAGER: {"stay", "stock", "raise", "edit", "close", "reopen"}}


def require(condition):
    if not condition:
        raise ValueError("Invalid simulation action")


def operations(state, sid, op, args):
    seed = ord(sid[0])
    entry = state["operations"].setdefault(sid, {"stock": {
        "Blankets": 2 + seed % 3, "Meal portions": 3 + seed % 2, "First-aid kits": 1 + seed % 2}})
    issue = entry.get("issue")
    if op == "stock":
        stock = args["stock"]
        require(isinstance(stock, dict) and stock.keys() == STOCK and
                all(type(n) is int and 0 <= n <= 10000 for n in stock.values()))
        entry["stock"] = stock
    elif op == "raise":
        require(args["kind"] in ISSUES and (not issue or issue["status"] == "Resolved"))
        entry["issue"] = {"kind": args["kind"], "status": "Open"}
    else:
        before, after = ("Open", "Acknowledged") if op == "acknowledge" else ("Acknowledged", "Resolved")
        require(issue and issue["status"] == before)
        issue["status"] = after


def edit(case, row, reviewed, role, order=None):
    require(type(reviewed) is bool and isinstance(row, dict))
    key = row["id"]
    shelter = next((s for s in case.shelters if s.id == key), None)
    if role == MANAGER:
        require(shelter and all(row.get(k) == v and type(row.get(k)) is type(v)
                                for k, v in asdict(shelter).items()
                                if k not in ("capacity", "occupied", "reserved", "buffer")))
    if shelter:
        require(order is None)
        return stays.update_shelter(case, row, reviewed)
    require(key not in dict(case.fixed))
    raw = json.loads(encode(asdict(case)))
    if order is None:
        raw["shelters"].append(row)
    else:
        groups = [g for g in raw["groups"] if g["id"] != key]
        require(type(order) is int and 1 <= order <= len(groups) + 1)
        groups.insert(order - 1, row)
        raw["groups"] = groups
    return parse_scenario(raw)


def apply(state, grant, op, args):
    role, scope = grant
    if op not in ALLOWED[role]:
        raise PermissionError
    require(isinstance(args, dict) and args.keys() == set(FIELDS[op].split()))
    case = parse_scenario(state["case"])
    sid = args["row"]["id"] if op == "edit" else args.get("shelter")
    if scope and sid != scope:
        raise PermissionError
    if "shelter" in args:
        require(any(s.id == sid for s in case.shelters))
    prior = state.get("result")
    plan = api.read_plan(case, prior["plan"]["assignments"]) if prior else simulation.confirmed_plan(case)
    outcome, result = {}, None
    if op in ("add", "review", "analyze"):
        if role == CITIZEN:
            require(isinstance(args["report"], dict))
            args = {"report": dict(args["report"], id="R-" + secrets.token_hex(6).upper())}
        case, response = report_api.operate("/api/reports/" + op, case, {"reports": state["reports"], **args})
        if op == "analyze":
            return {"analysis": response["analysis"]}
        state["reports"] = response["reports"]
        if op == "add":
            outcome["reference"] = response["id"]
    elif op == "marginal":
        return simulation.marginal(case)
    elif op == "counterfactual":
        return api.calculate("/api/counterfactual", {"scenario": state["case"], **args,
                                                     "assignments": prior["plan"]["assignments"]
                                                     if prior else [list(p) for p in plan.assignments]})
    elif op in ("optimize", "greedy"):
        result = api.calculate("/api/" + op, {"scenario": state["case"]})
    elif op == "confirm":
        require(prior and prior.get("coverage_status"))
        case = simulation.confirm(case, plan)
    elif op == "reserve":
        # Explicit single manual placement, independently checked against all fixed groups.
        gid = args["group"]
        require(gid not in dict(case.fixed) and any(g.id == gid for g in case.groups))
        case = replace(case, confirmed=case.confirmed + ((gid, sid),))
        simulation.confirmed_plan(case)
    elif op == "release":
        case = replace(case, confirmed=())
    elif op == "close":
        case, solution, recovery = simulation.close(case, sid, plan)
        state["recovery"] = recovery
        result = asdict(solution)
    elif op == "reopen":
        require(any(s.id == sid and not s.open for s in case.shelters))
        case = replace(case, shelters=tuple(replace(s, open=True) if s.id == sid else s for s in case.shelters))
    elif op == "stay":
        case = stays.transition(case, **args)
    elif op == "edit":
        case = edit(case, **args, role=role)
    elif op == "group":
        require(type(args["order"]) is int)
        case = edit(case, **args, role=role, reviewed=False)
    elif op == "remove":
        gid = args["group"]
        require(gid not in dict(case.fixed) and any(g.id == gid for g in case.groups))
        case = replace(case, groups=tuple(g for g in case.groups if g.id != gid))
    else:
        operations(state, sid, op, args)
    raw = json.loads(encode(asdict(case)))
    ledger(parse_scenario(raw), state["reports"])
    state["case"] = raw
    if op != "close":
        state.pop("recovery", None)
    state["result"] = result
    return outcome


def projection(item, grant):
    role, scope = grant
    state = item["state"]
    view = {"role": role, "revision": item["revision"], "expiresAt": item["expiresAt"]}
    if role == CITIZEN:
        return view
    case = parse_scenario(state["case"])
    if role == MANAGER:
        ids = {g for g, s in case.fixed if s == scope}
        case = replace(case, groups=tuple(g for g in case.groups if g.id in ids),
                       shelters=tuple(s for s in case.shelters if s.id == scope),
                       confirmed=tuple(p for p in case.confirmed if p[1] == scope),
                       arrived=tuple(p for p in case.arrived if p[1] == scope), departed=())
        return dict(view, data=api.snapshot(case),
                    operations={k: v for k, v in state["operations"].items() if k == scope})
    return dict(view, data=api.snapshot(case), reports=state["reports"], result=state.get("result"),
                recovery=state.get("recovery"), events=state["events"], operations=state["operations"])
