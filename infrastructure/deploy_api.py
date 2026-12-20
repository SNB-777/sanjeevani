"""Operator-only creation of one explicitly routed HTTP API in Mumbai."""
import base64
import json
from pathlib import Path
import re
import sys
import time

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from infrastructure import deploy_lambda as aws, http_smoke
from infrastructure.lambda_smoke import require

NAME = "sanjeevani-http-api"
STAGE = "$default"  # A stage at the root, never a route.
RECEIPT = aws.ROOT / "deployment-artifacts/http-api/deployment.json"
LOCAL = ("http://127.0.0.1:5173", "http://localhost:5173")
PRODUCTION_ORIGIN = ""  # Optional, reviewed HTTPS origin only, before initial creation.
ROUTES = (
    "GET /api/health", "GET /api/scenario", "GET /api/presets", "GET /api/reports/demo",
    "POST /api/scenario", "POST /api/greedy", "POST /api/optimize", "POST /api/counterfactual",
    "POST /api/marginal", "POST /api/confirm", "POST /api/close", "POST /api/stay",
    "POST /api/shelter", "POST /api/reports/add", "POST /api/reports/analyze",
    "POST /api/reports/review",
)
THROTTLE = {"ThrottlingRateLimit": 5, "ThrottlingBurstLimit": 10}


def origins():
    if not PRODUCTION_ORIGIN:
        return LOCAL
    require(re.fullmatch(r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)+", PRODUCTION_ORIGIN)
            and PRODUCTION_ORIGIN != http_smoke.UNRELATED, "Invalid production origin.")
    return (*LOCAL, PRODUCTION_ORIGIN)


def items(result):
    rows = result.get("Items")
    require(isinstance(rows, list) and not result.get("NextToken")
            and all(isinstance(row, dict) for row in rows), "Incomplete API Gateway listing.")
    return rows


def identifier(result, key):
    value = result.get(key)
    require(isinstance(value, str) and re.fullmatch(r"[a-z0-9]{1,32}", value), f"Invalid {key}.")
    return value


def check_names(gateway, expected=None):
    # Let the CLI auto-paginate. A partial list cannot establish absence.
    rows = items(gateway("get-apis", "--query", "{Items:Items[].{Name:Name,ApiId:ApiId},NextToken:NextToken}"))
    require(all(isinstance(row.get("Name"), str) for row in rows), "Incomplete API names.")
    matches = [identifier(row, "ApiId") for row in rows if row["Name"].casefold() == NAME]
    require(matches == ([] if expected is None else [expected]),
            "API name conflict or unconfirmed ownership. Inspect existing and partial deployments.")


def check_cors(api, allowed):
    cors = api.get("CorsConfiguration", {})
    require(api.get("Name") == NAME and api.get("ProtocolType") == "HTTP"
            and set(cors.get("AllowOrigins", [])) == set(allowed)
            and set(cors.get("AllowMethods", [])) == {"GET", "POST", "OPTIONS"}
            and [h.lower() for h in cors.get("AllowHeaders", [])] == ["content-type"]
            and not cors.get("AllowCredentials"), "Unexpected API or CORS configuration.")


def deploy(executable, account, apply=False):
    allowed = origins()
    aws.verify_identity(executable, account)
    arn = f"arn:aws:lambda:{aws.REGION}:{account}:function:{aws.NAME}"
    role = f"arn:aws:iam::{account}:role/{aws.ROLE}"
    config = aws.request(executable, "lambda", "get-function-configuration",
                         "--function-name", arn, "--query", aws.CONFIG)
    aws.verify_active(config, arn, role, base64.b64encode(bytes.fromhex(aws.SHA256)).decode())
    require(config.get("LastUpdateStatus") == "Successful", "Lambda update state is not ready.")

    def gateway(operation, *args):
        return aws.request(executable, "apigatewayv2", operation, *args)

    check_names(gateway)
    require(not RECEIPT.exists(), "Prior deployment receipt found. Reconcile resources before retrying.")
    print(f"Verified caller, account and Lambda. Plan: {NAME} in {aws.REGION}, {len(ROUTES)} public routes.")
    print("CORS:", ", ".join(allowed))
    print("No authentication. Best-effort 5 requests/s, burst 10. Public traffic can incur charges.")
    print("Two scoped Lambda grants. No Gemini route. Up to 24 sequential HTTPS probes.")
    if not apply:
        print("Read-only plan complete. No changes or HTTP probes.")
        return

    # A crash or lost CreateApi response must block a blind retry from this checkout.
    RECEIPT.parent.mkdir(parents=True, exist_ok=True)
    record = {"region": aws.REGION, "name": NAME, "stage": STAGE, "routes": list(ROUTES),
              "origins": allowed, "permissions": [], "status": "creating-api"}
    with RECEIPT.open("x", encoding="utf-8") as stream:
        json.dump(record, stream)

    def checkpoint(status, **fields):
        record.update(fields, status=status)
        temp = RECEIPT.with_suffix(".tmp")
        temp.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        temp.replace(RECEIPT)
        print(status, flush=True)

    cors = {"AllowMethods": ["GET", "POST", "OPTIONS"], "AllowHeaders": ["content-type"],
            "AllowOrigins": list(allowed), "MaxAge": 300}
    # No quick-create target. There is no stage during route assembly.
    created = gateway("create-api", "--name", NAME, "--protocol-type", "HTTP",
                      "--cors-configuration", json.dumps(cors))
    api_id = identifier(created, "ApiId")
    host = f"{api_id}.execute-api.{aws.REGION}.amazonaws.com"
    endpoint = "https://" + host
    checkpoint("api-created", apiId=api_id, endpoint=endpoint)
    require(created.get("ApiEndpoint") == endpoint, "Unexpected API endpoint.")

    def api(operation, *args):
        return gateway(operation, "--api-id", api_id, *args)

    integration = api("create-integration", "--integration-type", "AWS_PROXY",
                      "--integration-uri", arn, "--integration-method", "POST",
                      "--payload-format-version", "2.0", "--timeout-in-millis", "30000")
    integration_id = identifier(integration, "IntegrationId")
    checkpoint("assembling-routes", integrationId=integration_id)
    require(integration.get("IntegrationType") == "AWS_PROXY"
            and integration.get("IntegrationUri") == arn
            and integration.get("PayloadFormatVersion") == "2.0", "Unexpected integration.")
    target = "integrations/" + integration_id
    for route in ROUTES:
        api("create-route", "--route-key", route, "--target", target, "--authorization-type", "NONE")

    check_names(gateway, api_id)
    check_cors(api("get-api"), allowed)
    routes = items(api("get-routes"))
    require(len(routes) == len(ROUTES) and {r["RouteKey"] for r in routes} == set(ROUTES)
            and all(r.get("Target") == target and r.get("AuthorizationType") == "NONE" for r in routes),
            "Route inventory or integration differs. No stage authorized.")
    checkpoint("routes-verified")
    deployment = api("create-deployment")
    revision = identifier(deployment, "DeploymentId")
    checkpoint("deployment-created", deploymentId=revision)
    for _ in range(15):
        if deployment.get("DeploymentStatus") != "PENDING":
            break
        time.sleep(2)
        deployment = api("get-deployment", "--deployment-id", revision)
    require(deployment.get("DeploymentStatus") == "DEPLOYED", "API deployment not ready.")
    # Bind the immutable snapshot and both throttle settings in the same request.
    api("create-stage", "--stage-name", STAGE, "--no-auto-deploy", "--deployment-id", revision,
        "--default-route-settings", json.dumps(THROTTLE))
    stage = api("get-stage", "--stage-name", STAGE)
    defaults = stage.get("DefaultRouteSettings", {})
    require(stage.get("StageName") == STAGE and stage.get("DeploymentId") == revision
            and not stage.get("AutoDeploy") and not stage.get("RouteSettings")
            and not stage.get("AccessLogSettings") and not defaults.get("DataTraceEnabled")
            and all(defaults.get(k) == v for k, v in THROTTLE.items()),
            "Stage or throttles unverified. No invocation permission granted.")
    checkpoint("throttled-stage-verified")
    for method in ("GET", "POST"):
        sid = f"sanjeevani-{api_id}-{method}"
        source = f"arn:aws:execute-api:{aws.REGION}:{account}:{api_id}/{STAGE}/{method}/api/*"
        checkpoint("granting-" + method, pendingPermission=sid)
        grant = aws.request(executable, "lambda", "add-permission", "--function-name", arn,
                            "--statement-id", sid, "--principal", "apigateway.amazonaws.com",
                            "--action", "lambda:InvokeFunction", "--source-arn", source,
                            "--source-account", account)
        statement = aws.cli_object(grant["Statement"], "permission statement")
        # IAM condition key names are case-insensitive. Compare their values exactly.
        condition = statement.get("Condition", {})
        def matches(operator, key, expected):
            fields = condition.get(operator, {})
            return len(fields) == 1 and any(k.lower() == key and v == expected for k, v in fields.items())

        require(statement.get("Sid") == sid and statement.get("Resource") == arn
                and statement.get("Effect") == "Allow" and statement.get("Action") == "lambda:InvokeFunction"
                and statement.get("Principal") == {"Service": "apigateway.amazonaws.com"}
                and len(condition) == 2
                and (matches("ArnLike", "aws:sourcearn", source) or matches("StringLike", "aws:sourcearn", source))
                and matches("StringEquals", "aws:sourceaccount", account),
                "Unexpected invocation grant. Inspect policy before proceeding.")
        record["permissions"].append(sid)
        checkpoint("granted-" + method, pendingPermission=None)

    checkpoint("checking-public-api")
    http_smoke.verify(host, allowed)
    checkpoint("verified")
    print("VITE_API_BASE_URL=" + endpoint)


if __name__ == "__main__":
    sys.exit(aws.main(deploy))
