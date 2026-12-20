"""HTTP API v2 fixtures shared with adapter tests and the private Lambda checks."""
import base64
import json


def event(endpoint, payload=None, *, encoded=False):
    method = "GET" if payload is None else "POST"
    path = "/api/" + endpoint
    request = {"version": "2.0", "routeKey": "ANY /api/{proxy+}", "rawPath": path,
               "rawQueryString": "demo=true", "queryStringParameters": {"demo": "true"},
               "headers": {"host": "simulation.example", "accept": "application/json"},
               "requestContext": {"stage": "$default", "requestId": "fixture-1",
                                  "http": {"method": method, "path": path, "protocol": "HTTP/1.1",
                                           "sourceIp": "192.0.2.1", "userAgent": "test"}},
               "isBase64Encoded": encoded}
    if payload is not None:
        request["headers"]["Content-Type"] = "application/json; charset=UTF-8"
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        request["body"] = base64.b64encode(text.encode()).decode() if encoded else text
    return request


def raw(case):
    return {k: case[k] for k in ("groups", "shelters", "confirmed", "arrived", "departed")}


class VerificationError(Exception):
    """Only static, operator-safe messages belong here."""


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def exercise_simulation(call):
    """Fourteen ordered checks shared by direct and HTTP invocations."""
    for attempt in (1, 2):
        result = call(f"optimize-{attempt}", event("optimize", {}, encoded=True))
        plan = result["plan"]
        require(result["coverage_status"] == result["distance_status"] == "OPTIMAL"
                and (plan["accommodated"], plan["unassigned"], plan["person_metres"]) == (9, 0, 9097)
                and plan["assignments"] == [["G1", "B"], ["G2", "A"], ["G3", "A"]],
                "Optimization proof or reference plan differs.")

    require(call("health", event("health")) == {"status": "ok"}, "Health check failed.")
    case = raw(call("scenario", event("scenario")))
    require([g["size"] for g in case["groups"]] == [4, 3, 2]
            and [s["capacity"] for s in case["shelters"]] == [5, 4], "Unexpected scenario.")
    current = {"scenario": case}
    greedy = call("greedy", event("greedy", current))["plan"]
    require((greedy["accommodated"], greedy["unassigned"], greedy["person_metres"])
            == (7, 2, 10709), "Greedy result differs.")
    placed = {**current, "assignments": plan["assignments"]}
    forced = call("force-G1-A", event("counterfactual", {**placed, "group": "G1", "shelter": "A"}))
    alt = forced["alternative"]
    require(alt["coverage_status"] == "OPTIMAL" and alt["plan"]["accommodated"] == 7
            and ["G1", "A"] in alt["plan"]["assignments"] and forced["people_delta"] == -2,
            "Forced maximum differs.")

    short = raw(call("presets", event("presets"))["One bed short"])
    extra = call("extra-bed", event("marginal", {"scenario": short}))
    require(extra["proven"] is True and extra["baseline"]["plan"]["accommodated"] == 7
            and [(o["id"], o["plan"]["accommodated"], o["plan"]["person_metres"])
                 for o in extra["options"]] == [("A", 9, 9097), ("B", 9, 16179)],
            "Additional-bed comparison differs.")

    demo = call("reports", event("reports/demo"))
    queue = {"scenario": raw(demo["scenario"]), "reports": demo["reports"], "id": "R2"}
    ranking = call("duplicates", event("reports/analyze", queue, encoded=True))["analysis"]
    first = ranking["matches"][0]
    require(ranking["method"] == "duplicate-v1" and first["id"] == "R1" and first["flag"] is True,
            "Duplicate classifier unavailable or ranking differs.")

    reserved = call("confirm", event("confirm", placed))
    pair = ["G1", "B"]
    require(reserved["confirmed"] == placed["assignments"] and not reserved["arrived"]
            and reserved["locked"]["accommodated"] == 9, "Reservation failed.")
    stay = {"group": "G1", "shelter": "B"}
    arrived = call("arrive", event("stay", {**stay, "action": "arrive", "scenario": raw(reserved)}))
    require(arrived["arrived"] == [pair] and pair not in arrived["confirmed"]
            and arrived["locked"]["accommodated"] == 9, "Arrival did not transfer the reservation.")
    left = call("depart", event("stay", {**stay, "action": "depart", "scenario": raw(arrived)}))
    require(left["departed"] == ["G1"] and not left["arrived"] and pair not in left["confirmed"]
            and left["locked"]["accommodated"] == 5, "Departure did not release the beds.")

    bad = call("invalid-json", {**event("optimize", {}), "body": "{"}, 400)
    require(bad == {"error": "Invalid JSON"}, "Invalid JSON was not rejected as expected.")


def exercise(call):
    """Direct Lambda checks include the disabled route that the public API omits."""
    exercise_simulation(call)
    fallback = call("disabled-ai", event("reports/extract", {"synthetic": True, "text": "Two people"}), 503)
    require(fallback == {"error": "disabled", "manual": True, "available": False},
            "Disabled AI fallback differs.")
