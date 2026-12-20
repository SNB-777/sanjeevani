"""Bounded HTTPS checks for the new HTTP API. Never follow redirects or log bodies."""
import base64
import http.client
import json
import time

from infrastructure.lambda_smoke import VerificationError, exercise_simulation, require

LIMIT = 24
UNRELATED = "https://unrelated.invalid"


def send(host, method, path, body, headers):
    connection = http.client.HTTPSConnection(host, timeout=12)
    try:
        connection.request(method, path, body=body, headers=headers)
        reply = connection.getresponse()
        data = reply.read(256 * 1024 + 1)
        require(len(data) <= 256 * 1024, "HTTP response exceeded verification limit.")
        return reply.status, {key.lower(): reply.getheader(key) for key in reply.headers}, data
    except (OSError, http.client.HTTPException):
        raise VerificationError("HTTPS connection failed or timed out.") from None
    finally:
        connection.close()


def verify(host, origins):
    count = 0

    def fetch(label, method, path, body=None, origin=origins[0]):
        nonlocal count
        require(count < LIMIT, "HTTP verification limit reached.")
        if count:
            time.sleep(0.35)
        count += 1
        print(f"[HTTP {count}/{LIMIT}] {label}", flush=True)
        headers = {"Origin": origin}
        if method == "OPTIONS":
            headers.update({"Access-Control-Request-Method": "POST",
                            "Access-Control-Request-Headers": "content-type"})
        if body is not None:
            headers["Content-Type"] = "application/json"
        return send(host, method, "/api/" + path, body, headers)

    # Check propagation using only health. Never retry writes or optimization.
    for attempt in range(3):
        status, _, _ = fetch("readiness", "GET", "health")
        if status == 200:
            break
        require(status in (404, 500, 502, 503, 504), "Unexpected gateway readiness status.")
        if attempt < 2:
            time.sleep(4)
    else:
        raise VerificationError("Gateway not ready. Inspect deployment and permission before retrying.")

    for origin in origins:
        status, headers, _ = fetch("allowed preflight", "OPTIONS", "optimize", origin=origin)
        methods = {s.strip() for s in headers.get("access-control-allow-methods", "").split(",")}
        allowed = {s.strip().lower() for s in headers.get("access-control-allow-headers", "").split(",")}
        require(status in (200, 204) and headers.get("access-control-allow-origin") == origin
                and "POST" in methods and "content-type" in allowed, "Allowed CORS preflight failed.")
    for method, path in (("OPTIONS", "optimize"), ("GET", "health")):
        status, headers, _ = fetch("unrelated origin", method, path, origin=UNRELATED)
        require(status in ((200, 204, 400, 403, 404) if method == "OPTIONS" else (200,))
                and "access-control-allow-origin" not in headers, "Unexpected unrelated-origin response.")

    for method, path in (("GET", "unknown"), ("POST", "reports/extract")):
        status, _, _ = fetch("route exclusion", method, path, b"{}" if method == "POST" else None)
        require(status == 404, "Excluded route did not return 404.")

    def call(label, event, expected=200):
        payload = event.get("body")
        if payload is not None:
            payload = base64.b64decode(payload) if event["isBase64Encoded"] else payload.encode()
        method = event["requestContext"]["http"]["method"]
        status, headers, data = fetch(label, method, event["rawPath"].removeprefix("/api/"), payload)
        require(status == expected, f"{label} returned HTTP {status}, expected {expected}.")
        require(headers.get("access-control-allow-origin") == origins[0], "Missing actual-response CORS.")
        require(headers.get("content-type", "").startswith("application/json"), "Expected JSON response.")
        try:
            result = json.loads(data)
        except ValueError:
            raise VerificationError("Malformed HTTP response JSON.") from None
        require(isinstance(result, dict), "Expected an HTTP JSON object.")
        return result

    exercise_simulation(call)
    print(f"{count} HTTP checks and probes passed. Reference plans, lifecycle, CORS and exclusions verified.")
