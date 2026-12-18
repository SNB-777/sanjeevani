import json
from http.client import HTTPConnection
from http.server import HTTPServer
from threading import Thread

import pytest

from backend.server import Handler


@pytest.fixture(scope="module")
def api():
    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()

        def request(path, payload=None, status=200):
            conn = HTTPConnection(*server.server_address, timeout=5)
            body = payload if isinstance(payload, bytes) else json.dumps(payload)
            conn.request("GET" if payload is None else "POST", "/api/" + path,
                         body if payload is not None else None, {"Content-Type": "application/json"})
            response = conn.getresponse()
            data = json.loads(response.read())
            conn.close()
            assert response.status == status
            return data

        try:
            yield request
        finally:
            server.shutdown()
            thread.join()


def test_workflow(api):
    assert api("health")["status"] == "ok"
    assert api("scenario")["distances"]["G1"]["B"] == 1455
    baseline = api("greedy", {})["plan"]
    result = api("optimize", {})
    assert result["baseline"] == baseline and baseline["accommodated"] == 7
    assert result["plan"]["person_metres"] == 9097
    answer = api("counterfactual", {"group": "G1", "shelter": "A",
                                    "assignments": result["plan"]["assignments"]})
    assert answer["alternative"]["plan"]["unassigned"] == 2


@pytest.mark.parametrize("path,body,status", [
    ("greedy", b"{", 400), ("optimize", b"x" * 8193, 413), ("other", {}, 404),
    ("greedy", {"extra": True}, 400), ("counterfactual", {}, 400),
    ("counterfactual", {"group": "G1", "shelter": "A", "assignments": [["G1", None]]}, 400),
])
def test_errors(api, path, body, status):
    assert api(path, body, status)["error"]


def test_dynamic_http(api):
    presets = api("presets")
    assert len(presets) == 4

    def snapshot(data):
        return {k: data[k] for k in ("groups", "shelters", "confirmed")}

    case = snapshot(presets["Sudden shelter closure"])
    plan = api("optimize", {"scenario": case})["plan"]
    body = {"scenario": case, "assignments": plan["assignments"]}
    locked = snapshot(api("confirm", body))
    assert len(locked["confirmed"]) == 3
    recovery = api("close", {"scenario": locked, "shelter": "A"})
    assert recovery["report"]["people"] == 5
    assert recovery["scenario"]["confirmed"] == [["G1", "B"]]
    assert recovery["result"]["plan"]["accommodated"] == 9
    assert api("marginal", {"scenario": snapshot(presets["One bed short"])})["leaders"] == ["A"]
    locked["shelters"][0]["capacity"] = 4
    assert "Review" in api("scenario", {"scenario": locked}, 400)["error"]
    body["assignments"][0][1] = "A"
    assert api("confirm", body, 400)["error"]
    assert api("optimize", {"scenario": case, "objective": 999}, 400)["error"]
