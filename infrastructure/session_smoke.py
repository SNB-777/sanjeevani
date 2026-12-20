"""Operator-only probes. Direct IAM creation, two public capability routes."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import json
import time

from .http_smoke import send
from .lambda_smoke import require

ORIGIN = "https://main.d1n3cen9ozh3xq.amplifyapp.com"
PRESET = "Nine beds, nine people"
BASE = "/api/sessions"
ROUTES = ("POST " + BASE + "/read", "POST " + BASE + "/command")


def verify(host, create):
    budget = 42

    def call(path, token="", body=None, expected=200, race=False):
        nonlocal budget
        if not race:
            budget -= 1
            require(budget >= 0, "Probe limit reached.")
            time.sleep(0.4)
        headers = {"Content-Type": "application/json", "Origin": ORIGIN}
        if token:
            headers["Authorization"] = "Bearer " + token
        status, response, data = send(host, "POST", BASE + path, json.dumps(body or {}).encode(), headers)
        require(status != 429, "HTTP 429 throttling. Reservation race inconclusive. Wait and repeat Smoke.")
        require(status in ((200, 409) if race else (expected,)), f"Session probe returned HTTP {status}.")
        if expected == 404:
            return
        require(response.get("access-control-allow-origin") == ORIGIN and
                "no-store" in response.get("cache-control", ""), "Session CORS or caching mismatch.")
        result = json.loads(data)
        require(isinstance(result, dict) and "invites" not in result, "Unexpected session response.")
        return (status, result) if race else result

    def read(token, expected=200):
        return call("/read", token, expected=expected)

    def mutate(token, revision, op, expected=200, **args):
        return call("/command", token, dict(key=f"probe-{op}-{revision}", revision=revision,
                                            op=op, args=args), expected)

    status, headers, _ = send(host, "OPTIONS", BASE + "/command", None, {
        "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type"})
    require(status in (200, 204) and headers.get("access-control-allow-origin") == ORIGIN
            and {"authorization", "content-type"} <= {h.strip().lower() for h in
                 headers.get("access-control-allow-headers", "").split(",")}, "Session preflight failed.")
    call("", body={"preset": PRESET}, expected=404)
    read("", 403)
    grants = create(PRESET)
    co, citizen, manager = (grants[k] for k in ("Coordinator", "Citizen", "Shelter manager A"))
    require(set(read(citizen)) == {"revision", "role", "expiresAt"}, "Citizen projection failed.")
    mutate(citizen, 0, "optimize", 403)
    mutate(manager, 0, "close", 403, shelter="B")
    report = dict(synthetic=True, size=2, lat=28.63, lon=77.21, timestamp="2026-12-18T20:15",
                  description="Fictional smoke test")
    ack = mutate(citizen, 0, "add", report=report)
    require(ack == mutate(citizen, 0, "add", report=report) and ack["revision"] == 1,
            "Retry did not converge.")
    mutate(citizen, 0, "add", 409, report=dict(report, size=3))
    require(read(co)["reports"][0]["id"] == ack["reference"], "Coordinator missed report.")
    mutate(co, 0, "release", 409)
    mutate(co, 1, "analyze", id=ack["reference"])
    mutate(co, 1, "review", id=ack["reference"], decision={"action": "defer"})
    mutate(co, 2, "optimize")
    solution = read(co)["result"]
    require(solution["coverage_status"] == solution["distance_status"] == "OPTIMAL"
            and solution["plan"]["person_metres"] == 9097 and solution["plan"]["accommodated"] == 9,
            "Reference proof failed.")
    mutate(co, 3, "confirm")
    projection = read(manager)
    require(len(projection["data"]["shelters"]) == 1 and "reports" not in projection,
            "Manager projection failed.")
    gid, sid = projection["data"]["confirmed"][0]
    require(sid == "A", "Wrong shelter.")
    mutate(manager, 4, "stay", action="arrive", group=gid, shelter=sid)
    require([gid, sid] in read(co)["data"]["arrived"], "Coordinator missed arrival.")
    mutate(manager, 5, "stay", action="depart", group=gid, shelter=sid)
    require(gid in read(co)["data"]["departed"] and read(manager)["revision"] == 6,
            "Fresh read missed departure.")

    other = create(PRESET)["Coordinator"]
    read(other.split(".")[0] + "." + co.split(".")[1], 403)
    start = read(other)
    require(start["revision"] == 0 and not start["reports"], "Isolation failed.")
    mutate(other, 0, "edit", row=dict(start["data"]["shelters"][0], capacity=3), reviewed=False)
    mutate(other, 1, "group", row=dict(start["data"]["groups"][0], size=3), order=1)
    barrier = Barrier(2)

    def claim(group):
        body = dict(key="claim-" + group, revision=2, op="reserve", args=dict(group=group, shelter="A"))
        barrier.wait(timeout=5)
        return body, call("/command", other, body, race=True)

    time.sleep(1)
    with ThreadPoolExecutor(2) as pool:
        attempts = list(pool.map(claim, ["G1", "G2"]))
    require(sorted(result[0] for _, result in attempts) == [200, 409], "Expected one revision conflict.")
    winner, (_, outcome) = next(a for a in attempts if a[1][0] == 200)
    require(call("/command", other, winner) == outcome, "Reservation replay mismatch.")
    final = read(other)
    require(final["revision"] == 3 and final["data"]["confirmed"] == [[winner["args"]["group"], "A"]]
            and final["data"]["locked"]["accommodated"] == final["data"]["shelters"][0]["capacity"] == 3,
            "Reservation invariant failed.")
    short = create("expiry-probe")["Coordinator"]
    read(short)
    time.sleep(6)
    read(short, 410)
    mutate(short, 0, "optimize", 410)
    print("Session smoke passed. One reservation, one conflict, safe replay, expiry and isolation verified.")
