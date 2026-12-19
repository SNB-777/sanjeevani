"""Exercise v2 envelopes against the same dispatcher used by the loopback server."""
import base64
import json
from types import SimpleNamespace

import pytest

from backend import extraction, lambda_handler as gateway
from backend.api import dispatch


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


def invoke(request, status=200):
    response = gateway.handler(request, None)
    assert response["statusCode"] == status, response
    assert response["headers"]["content-type"] == "application/json"
    assert response["headers"]["cache-control"] == "no-store"
    assert response["isBase64Encoded"] is False
    return json.loads(response["body"])


def compare(endpoint, payload=None, *, encoded=False, status=200):
    request = event(endpoint, payload, encoded=encoded)
    body = request.get("body", "").encode()
    code, expected = dispatch(request["requestContext"]["http"]["method"], request["rawPath"],
                              base64.b64decode(body) if encoded else body)
    result = invoke(request, status)
    assert code == status and result == json.loads(json.dumps(expected))
    return result


def raw(case):
    return {k: case[k] for k in ("groups", "shelters", "confirmed", "arrived", "departed")}


def test_reference_and_what_if():
    assert compare("health") == {"status": "ok"}
    original = compare("scenario")
    current = {"scenario": raw(original)}
    assert compare("scenario", current) == original
    first = compare("greedy", current)["plan"]
    assert (first["accommodated"], first["person_metres"]) == (7, 10709)
    best = compare("optimize", current, encoded=True)
    assert best["distance_status"] == best["coverage_status"] == "OPTIMAL"
    assert (best["plan"]["accommodated"], best["plan"]["person_metres"]) == (9, 9097)
    forced = compare("counterfactual", {**current, "group": "G1", "shelter": "A",
                                        "assignments": best["plan"]["assignments"]})
    assert forced["alternative"]["plan"]["accommodated"] == 7
    short = compare("presets")["One bed short"]
    marginal = compare("marginal", {"scenario": raw(short)})
    assert marginal["proven"] and marginal["baseline"]["plan"]["accommodated"] == 7
    assert [(o["id"], o["plan"]["accommodated"], o["plan"]["person_metres"])
            for o in marginal["options"]] == [("A", 9, 9097), ("B", 9, 16179)]


def test_stays_and_closure():
    case = raw(compare("presets")["Sudden shelter closure"])
    plan = compare("optimize", {"scenario": case})["plan"]
    reserved = raw(compare("confirm", {"scenario": case, "assignments": plan["assignments"]}))
    closed = compare("close", {"scenario": reserved, "shelter": "A"})
    assert closed["report"]["preserved"] == [["G1", "B"]]
    stay = {"shelter": "B", "group": "G1", "action": "arrive"}
    arrived = raw(compare("stay", {"scenario": reserved, **stay}))
    assert arrived["arrived"] == [["G1", "B"]]
    compare("stay", {"scenario": arrived, **stay}, status=400)
    compare("close", {"scenario": arrived, "shelter": "B"}, status=400)
    edit = {"scenario": arrived, "shelter": {**arrived["shelters"][1], "capacity": 6}}
    compare("shelter", {**edit, "reviewed": False}, status=400)
    revised = raw(compare("shelter", {**edit, "reviewed": True}))
    assert revised["shelters"][1]["capacity"] == 6
    departed = compare("stay", {"scenario": revised, **stay, "action": "depart"})
    assert departed["departed"] == ["G1"] and not departed["arrived"]


def test_manual_report_and_duplicate_verification():
    demo = compare("reports/demo")
    queue = {"scenario": raw(demo["scenario"]), "reports": demo["reports"]}
    analysis = compare("reports/analyze", {**queue, "id": "R2"}, encoded=True)["analysis"]
    assert analysis["method"] == "duplicate-v1" and analysis["matches"][0]["id"] == "R1"
    linked = compare("reports/review", {**queue, "id": "R2", "decision": {
        "action": "link", "incident": "I1", "size": 4, "needs_access": False}})
    assert linked["reports"][1]["status"] == "linked"
    report = {**queue["reports"][3], "id": "R5", "description": "दो लोग"}
    added = compare("reports/add", {**queue, "reports": linked["reports"], "report": report})
    assert added["reports"][-1]["status"] == "pending" and not added["changed"]


def test_protected_extraction(monkeypatch):
    env = {"GEMINI_MODEL": extraction.MODEL}
    for module in (gateway, extraction):
        monkeypatch.setattr(module, "os", SimpleNamespace(getenv=env.get))
    monkeypatch.setattr(extraction, "config", lambda: pytest.fail("local file lookup"))
    monkeypatch.setattr(extraction, "_next", 0)
    monkeypatch.setattr(extraction, "send", lambda *_: pytest.fail("unexpected provider call"))
    request = event("reports/extract", {"synthetic": True, "text": "Two people"}, encoded=True)
    assert invoke(request, 503)["manual"]
    env["SANJEEVANI_LAMBDA_AI"] = "enabled"
    assert invoke(request, 503)["error"] == "disabled"
    request["requestContext"]["authorizer"] = {"jwt": {"claims": {"sub": "fixture"}}}
    assert invoke(request, 503)["error"] == "missing_key"
    env["GEMINI_API_KEY"] = "mock-value"
    draft = {**dict.fromkeys(extraction.PROPS), **{k: [] for k in extraction.LISTS},
             "size": 2, "count_quote": "Two"}
    def mock_send(key, text):
        assert key == "mock-value" and text == "Two people"
        return 200, json.dumps({"candidates": [{"finishReason": "STOP", "content": {
            "parts": [{"text": json.dumps(draft)}]}}]}).encode()
    monkeypatch.setattr(extraction, "send", mock_send)
    assert invoke(request) == {"available": True, "draft": draft}
    assert invoke(request, 429)["manual"]


@pytest.mark.parametrize("endpoint,limit", [("greedy", 8192), ("reports/analyze", 24576)])
@pytest.mark.parametrize("encoded", [False, True])
def test_bytes(endpoint, limit, encoded):
    for extra in (0, 1):
        body = ('{"a":"é"}'.encode()).ljust(limit + extra)
        request = event(endpoint, {}, encoded=encoded)
        request["body"] = base64.b64encode(body).decode() if encoded else body.decode()
        invoke(request, 413 if extra else 400)


def test_errors(monkeypatch):
    compare("unknown", status=404)
    compare("unknown", {}, status=404)
    compare("counterfactual", {}, status=400)
    compare("confirm", {"assignments": []}, status=400)
    compare("reports/review", {}, status=400)
    request = event("optimize", {})
    for bad in [None, {}, {**request, "version": "1.0"}, {**request, "headers": []},
                {**request, "body": "{"}, {**request, "body": "[]"}, {**request, "body": 3},
                {**request, "body": None}, {**request, "isBase64Encoded": "false"},
                {**request, "body": "***", "isBase64Encoded": True},
                {**request, "body": "/w==", "isBase64Encoded": True}]:
        invoke(bad, 400)
    invoke({**request, "headers": {"content-type": "text/plain"}}, 415)
    invoke({**request, "requestContext": {"http": {"method": "DELETE"}}}, 405)

    def fail(*args, **kwargs):
        raise RuntimeError("private diagnostic")
    monkeypatch.setattr(gateway, "dispatch", fail)
    assert invoke(request, 500) == {"error": "Calculation failed. Retry the request."}


def test_explicit_cors(monkeypatch):
    origin = "http://127.0.0.1:5173"
    request = event("health")
    request["headers"].update({"Origin": origin, "Access-Control-Request-Method": "POST",
                               "Access-Control-Request-Headers": "content-type"})
    monkeypatch.setenv("SANJEEVANI_ORIGINS", "*")
    assert "access-control-allow-origin" not in gateway.handler(request, None)["headers"]
    monkeypatch.setenv("SANJEEVANI_ORIGINS", "https://demo.example, " + origin)
    assert gateway.handler(request, None)["headers"]["access-control-allow-origin"] == origin
    request["requestContext"]["http"]["method"] = "OPTIONS"
    response = gateway.handler(request, None)
    assert response["statusCode"] == 204 and response["body"] == ""
    request["headers"]["Origin"] = "https://demo.example.invalid"
    invoke(request, 403)
