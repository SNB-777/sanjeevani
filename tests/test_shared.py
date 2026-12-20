import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, replace
from threading import Barrier
from unittest.mock import Mock

import pytest

from backend import shared
from backend.api import DEMO
from backend.session_store import SQLite, DynamoDB, encode
from backend.shared import BASE, handle


def call(db, token="", path="/read", **args):
    status, body = handle(db, BASE + path, encode(args).encode(), "Bearer " + token)
    return status, json.loads(encode(body))


def act(db, token, rev, op, key=None, **args):
    return call(db, token, "/command", revision=rev, key=key or f"action-{rev}", op=op, args=args)


@pytest.fixture
def db(tmp_path):
    return SQLite(tmp_path / "sessions.db")


def create(db, name="Nine beds, nine people"):
    status, result = call(db, path="", preset=name)
    assert status == 201
    invites = result["invites"]
    return invites["Coordinator"], invites["Citizen"], invites["Shelter manager A"]


@pytest.mark.parametrize("count", [2, 10])
@pytest.mark.parametrize("same", [False, True])
def test_race(db, count, same, monkeypatch):
    case = replace(DEMO, shelters=(replace(DEMO.shelters[0], capacity=3),),
                   groups=tuple(replace(DEMO.groups[1], id=f"G{i}") for i in range(count)))
    item, invites = shared.initial(case, [])
    assert db.put(item, None, 0)
    token = invites["Coordinator"]
    barrier = Barrier(count)
    original = db.put

    def simultaneous(*args):
        barrier.wait(timeout=10)  # every worker has read revision zero before anyone commits
        return original(*args)

    def claim(i):
        return act(db, token, 0, "reserve", f"request-{i}", group=f"G{i}", shelter="A")

    with monkeypatch.context() as patch, ThreadPoolExecutor(count) as pool:
        patch.setattr(db, "put", simultaneous)
        responses = list(pool.map(claim, [0] * count if same else range(count)))
    assert sorted(status for status, _ in responses) == ([200] * count if same else [200] + [409] * (count-1))
    view = call(db, token)[1]
    assert view["revision"] == len(view["events"]) == len(view["data"]["confirmed"]) == 1
    assert view["data"]["shelters"][0]["capacity"] - view["data"]["locked"]["accommodated"] == 0
    winner = next(i for i, (status, _) in enumerate(responses) if status == 200)
    assert claim(winner) == responses[winner]
    assert act(db, token, 1, "release", f"request-{winner}")[0] == 409
    assert act(db, token, 1, "reserve", group=f"G{(winner+1)%count}", shelter="A")[0] == 400
    assert call(db, token)[1] == view


def test_roles_and_stays(db):
    co, citizen, manager = create(db)
    assert set(call(db, citizen)[1]) == {"revision", "role", "expiresAt"}
    assert call(db, manager)[1]["data"]["groups"] == []
    assert act(db, citizen, 0, "optimize")[0] == 403
    assert act(db, manager, 0, "close", shelter="B")[0] == 403
    assert act(db, co, 0, "confirm", assignments=[])[0] == 400
    assert act(db, co, 0, "optimize")[0] == 200
    view = call(db, co)[1]
    assert view["result"]["plan"]["person_metres"] == 9097
    assert act(db, co, 1, "confirm")[0] == 200
    view = call(db, manager)[1]
    assert "reports" not in view and len(view["data"]["shelters"]) == 1
    gid, sid = view["data"]["confirmed"][0]
    assert sid == "A"
    stay = dict(group=gid, shelter=sid)
    assert act(db, manager, 2, "stay", **stay, action="arrive")[0] == 200
    assert act(db, manager, 3, "stay", **stay, action="arrive")[0] == 400
    assert act(db, co, 3, "close", shelter="A")[0] == 400
    assert act(db, manager, 3, "stay", **stay, action="depart")[0] == 200
    assert act(db, manager, 4, "stay", **stay, action="depart")[0] == 400
    stock = {"Blankets": 3, "Meal portions": 6, "First-aid kits": 4}
    assert act(db, manager, 4, "stock", stock=stock, shelter="A")[0] == 200
    assert act(db, manager, 5, "raise", kind="Heating unavailable", shelter="A")[0] == 200
    assert act(db, co, 6, "acknowledge", shelter="A")[0] == 200
    assert act(db, co, 7, "resolve", shelter="A")[0] == 200
    assert act(db, manager, 8, "close", shelter="A")[0] == 200
    view = call(db, co)[1]
    assert view["operations"]["A"]["stock"] == stock and view["recovery"]["preserved"]
    assert call(db, co, revision=9)[1] == {"unchanged": True, "revision": 9}


def test_reports_isolation_expiry(db, monkeypatch):
    co, citizen, manager = create(db)
    other = create(db)[0]
    report = dict(id="R-12345678", lat=28, lon=77, synthetic=True, size=2,
                  timestamp="2026-12-18T20:05", description="Fictional")
    response = act(db, citizen, 0, "add", report=report)
    reference = response[1]["reference"]
    assert reference.startswith("R-") and response == (200, {"reference": reference, "revision": 1})
    assert act(db, citizen, 0, "add", report=report) == response
    assert call(db, other)[1]["reports"] == []
    assert call(db, other.split(".")[0] + "." + citizen.split(".")[1])[0] == 403
    assert "Fictional" not in encode(call(db, manager))
    assert act(db, co, 1, "analyze", id=reference)[0] == 200
    assert act(db, co, 1, "review", id=reference, decision={"action":"defer"})[0] == 200
    decision = dict(action="separate", incident="G4", size=2, needs_access=False)
    assert act(db, co, 2, "review", id=reference, decision=decision)[0] == 200
    assert len(call(db, co)[1]["data"]["groups"]) == 4
    assert act(db, co, 3, "edit", row=asdict(DEMO.shelters[0]), reviewed=False)[0] == 200
    assert act(db, manager, 4, "edit", row=dict(asdict(DEMO.shelters[0]), accessible=False), reviewed=True)[0] == 400
    assert call(db, co, role="Citizen")[0] == 400
    assert handle(db, BASE, b"x"*8193)[0] == 413
    expiry = call(db, citizen)[1]["expiresAt"]
    monkeypatch.setattr(shared.time, "time", lambda: expiry)
    assert call(db, co)[0] == act(db, citizen, 0, "add", report=report)[0] == 410


def test_bounds_and_recovery(tmp_path):
    path = tmp_path / "bounded.db"
    db = SQLite(path)
    co, _, _ = create(db, "Duplicate reports")
    assert act(db, co, 0, "analyze", id="R2")[1]["analysis"]["matches"][0]["id"] == "R1"
    for rev in range(52):
        assert act(db, co, rev, "greedy")[0] == 200
    db = SQLite(path)
    item = db.load(co.split(".")[0])
    assert len(item["state"]["receipts"]) == 32
    assert len(item["state"]["events"]) == 50
    assert co not in encode(item)
    assert act(db, co, 0, "greedy")[0] == 409
    item["state"]["extra"] = "ह" * 50000
    with pytest.raises(ValueError):
        db.put(item, 52, 1)
    assert "extra" not in db.load(item["sessionId"])["state"]


def test_dynamo_contract():
    client = Mock()
    client.exceptions.ConditionalCheckFailedException = FileExistsError
    store = DynamoDB(client, "test")
    item, _ = shared.initial(DEMO, [])
    assert store.put(item, None, 1)
    args = client.put_item.call_args.kwargs
    assert args["ConditionExpression"] == "attribute_not_exists(sessionId)"
    client.get_item.return_value = {"Item": args["Item"]}
    assert store.load(item["sessionId"]) == item
    assert client.get_item.call_args.kwargs["ConsistentRead"]
    client.put_item.side_effect = FileExistsError
    assert not store.put(item, 0, 10)
    assert client.put_item.call_args.kwargs["ConditionExpression"] == "#rev = :rev AND expiresAt > :now"
    client.put_item.side_effect = ConnectionError
    with pytest.raises(ConnectionError):
        store.put(item, 0, 10)


def test_revision_bound_proposals_and_analysis(db):
    co, _, manager = create(db)
    assert act(db, co, 0, "optimize")[0] == 200
    forced = act(db, co, 1, "counterfactual", group="G1", shelter="A")
    assert forced[1]["alternative"]["plan"]["accommodated"] == 7
    assert act(db, co, 1, "marginal")[1]["proven"]
    assert act(db, manager, 1, "edit", row=dict(asdict(DEMO.shelters[0]), capacity=4), reviewed=False)[0] == 200
    assert act(db, co, 1, "confirm", key="previous-plan")[0] == 409
    assert act(db, co, 2, "confirm")[0] == 400
    assert act(db, co, 2, "group", row=asdict(DEMO.groups[0]), order=3)[0] == 200
    assert call(db, co)[1]["data"]["groups"][-1]["id"] == "G1"
    assert act(db, co, 3, "group", row=asdict(DEMO.groups[0]), order=0)[0] == 400
    assert act(db, co, 3, "optimize")[0] == 200
    assert call(db, co)[1]["result"]["plan"]["accommodated"] == 7


def test_lost_response_and_fresh_preset(db, monkeypatch):
    co, _, _ = create(db)
    original = db.put

    def lost(*args):
        assert original(*args)
        raise ConnectionError

    with monkeypatch.context() as patch:
        patch.setattr(db, "put", lost)
        with pytest.raises(ConnectionError):
            act(db, co, 0, "reserve", group="G2", shelter="A")
    assert act(db, co, 0, "reserve", group="G2", shelter="A") == (200, {"revision": 1})
    fresh = create(db)[0]
    assert call(db, fresh)[1]["data"]["confirmed"] == []
    assert call(db, co)[1]["data"]["confirmed"] == [["G2", "A"]]
