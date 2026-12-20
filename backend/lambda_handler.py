"""API Gateway HTTP API v2 adapter for the $default stage."""
import base64
import json
import os
import re

from .api import dispatch, request_limit


def allowed(origin: str) -> bool:
    origins = os.getenv("SANJEEVANI_ORIGINS", "").split(",")
    return (origin in {s.strip() for s in origins}
            and bool(re.fullmatch(r"https?://[A-Za-z0-9.-]+(?::\d{1,5})?", origin)))


def handle(event, headers):
    # A v2 proxy envelope can never be this exact top-level direct invocation.
    if isinstance(event, dict) and set(event) == {"ownerPreset"} and isinstance(event["ownerPreset"], str):
        from .cloud_sessions import owner
        return owner(event["ownerPreset"])
    if not isinstance(event, dict) or event.get("version") != "2.0":
        return 400, {"error": "Invalid gateway event"}
    request = event.get("requestContext")
    http = request.get("http") if isinstance(request, dict) else None
    method = http.get("method") if isinstance(http, dict) else None
    # rawPath excludes the query string. No simulation endpoint consumes query fields.
    path = event.get("rawPath")
    raw = event.get("headers", {})
    if (not isinstance(method, str) or not method or not isinstance(path, str)
            or not path.startswith("/") or not isinstance(raw, dict)
            or not all(isinstance(k, str) and isinstance(v, str) for k, v in raw.items())):
        return 400, {"error": "Invalid gateway event"}
    incoming = {k.lower(): v for k, v in raw.items()}
    origin = incoming.get("origin", "")
    if allowed(origin):
        headers["access-control-allow-origin"] = origin
    if method == "OPTIONS":
        if ("access-control-allow-origin" not in headers
                or incoming.get("access-control-request-method") not in ("GET", "POST")
                or any(k.strip().lower() not in ("", "content-type")
                       for k in incoming.get("access-control-request-headers", "").split(","))):
            return 403, {"error": "Preflight denied"}
        headers.update({"access-control-allow-methods": "GET, POST, OPTIONS",
                        "access-control-allow-headers": "Content-Type"})
        return 204, None
    if method not in ("GET", "POST"):
        headers["allow"] = "GET, POST, OPTIONS"
        return 405, {"error": "Method not allowed"}

    body = event.get("body")
    if body is None:
        body = ""
    encoded = event.get("isBase64Encoded", False)
    if not isinstance(body, str) or type(encoded) is not bool:
        return 400, {"error": "Invalid gateway body"}
    limit = request_limit(path)
    if len(body) > (4 * ((limit + 2) // 3) if encoded else limit):
        return 413, {"error": "Request too large"}
    try:
        content = base64.b64decode(body, validate=True) if encoded else body.encode("utf-8")
    except ValueError:
        return 400, {"error": "Invalid body encoding"}
    if len(content) > limit:
        return 413, {"error": "Request too large"}
    if method == "POST" and incoming.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        return 415, {"error": "Expected application/json"}

    if method == "POST" and path in ("/api/sessions/read", "/api/sessions/command"):
        from .cloud_sessions import public
        return public(path, content, incoming.get("authorization", ""))

    # Never use local file configuration. Only a protected integration may opt in.
    mode = "disabled"
    if (path == "/api/reports/extract" and os.getenv("SANJEEVANI_LAMBDA_AI") == "enabled"
            and isinstance(request.get("authorizer"), dict) and request["authorizer"]):
        mode = "environment"
    return dispatch(method, path, content, extraction_mode=mode)


def handler(event, context):
    headers = {"content-type": "application/json", "cache-control": "no-store", "vary": "Origin"}
    try:
        status, result = handle(event, headers)
        body = "" if status == 204 else json.dumps(result, allow_nan=False)
    except Exception:
        status, body = 500, '{"error":"Calculation failed. Retry the request."}'
    return {"statusCode": status, "headers": headers, "body": body, "isBase64Encoded": False}
