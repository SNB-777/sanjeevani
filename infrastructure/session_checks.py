"""Fail-closed checks for the existing reviewed production resources."""
import base64
import re
from zipfile import ZipFile

from . import deploy_api as api, deploy_lambda as aws, package_candidate as pkg
from .lambda_smoke import require
from .session_smoke import ORIGIN, ROUTES

TABLE = "sanjeevani-sessions"
LAYER = "sanjeevani-session-sdk"
LIMITS = {"MaxReadRequestUnits": 64, "MaxWriteRequestUnits": 128}
CODE_HASH = "ec68cd067f6b365a3b3ecf02a770ebe0c4255a2c312e8028b63c3d1504303a11"
LAYER_HASH = "882e68b59b8164079a64e2292679c2aadba4a9f607f07caf0b003c316910514a"
QUERY = aws.CONFIG[:-1] + ",RevisionId:RevisionId,Layers:Layers[].Arn,Table:Environment.Variables.SANJEEVANI_TABLE}"
ORIGINS = (*api.LOCAL, ORIGIN)


def b64(value):
    return base64.b64encode(bytes.fromhex(value)).decode("ascii")


def artifacts():
    for path, expected in ((pkg.CODE, CODE_HASH), (pkg.LAYER, LAYER_HASH), (aws.ARCHIVE, aws.SHA256)):
        require(pkg.base.digest(path) == expected, "Candidate or rollback hash mismatch.")
    with ZipFile(pkg.CODE) as z:
        for name in pkg.APP:
            require(z.read(name) == (aws.ROOT / name).read_bytes().replace(b"\r\n", b"\n"),
                    "Source differs from candidate.")


def function(config, arn, role, layer=None, updated=False):
    require(config.get("LastUpdateStatus") == "Successful" and config.get("RevisionId"),
            "Lambda update incomplete or missing revision.")
    require((config.get("Layers") or []) == ([layer] if layer else [])
            and config.get("Table") == (TABLE if layer else None)
            and config.get("VariableCount") == (3 if layer else 2), "Unexpected layers or environment.")
    expected = dict(Arn=arn, State="Active", Role=role, Runtime="python3.13", Handler=aws.HANDLER,
                    Architectures=["x86_64"], MemorySize=1024, Timeout=30, PackageType="Zip",
                    CodeSize=pkg.CODE.stat().st_size if updated else aws.SIZE, AI="off", Threads="1",
                    CodeSha256=b64(CODE_HASH if updated else aws.SHA256))
    require(all(config.get(k) == v for k, v in expected.items()), "Lambda code or configuration drift.")


def grants(policy, account, api_id, arn):
    rows = aws.cli_object(policy["Policy"], "Lambda policy")["Statement"]
    require(len(rows) == 2, "Review additional or missing Lambda grants.")
    for method in ("GET", "POST"):
        sid = f"sanjeevani-{api_id}-{method}"
        entry = next((r for r in rows if r["Sid"] == sid), {})
        source = f"arn:aws:execute-api:{aws.REGION}:{account}:{api_id}/{api.STAGE}/{method}/api/*"
        conditions = entry.get("Condition", {})
        match = conditions.get("ArnLike", conditions.get("StringLike", {}))
        equals = conditions.get("StringEquals", {})
        require(entry.get("Resource") == arn and entry.get("Effect") == "Allow"
                and entry.get("Principal") == {"Service": "apigateway.amazonaws.com"}
                and entry.get("Action") == "lambda:InvokeFunction" and len(conditions) == 2
                and {k.lower(): v for k, v in match.items()} == {"aws:sourcearn": source}
                and {k.lower(): v for k, v in equals.items()} == {"aws:sourceaccount": account},
                "Unverified invocation scope. No permission changes.")


def gateway(gw, receipt, arn, extra=(), auth=False):
    api_id = api.identifier(receipt, "apiId")
    integration = api.identifier(receipt, "integrationId")
    endpoint = f"https://{api_id}.execute-api.{aws.REGION}.amazonaws.com"
    require(receipt["status"] == "verified" and receipt["region"] == aws.REGION
            and receipt["stage"] == api.STAGE and receipt["endpoint"] == endpoint
            and receipt["name"] == api.NAME and set(receipt["routes"]) == set(api.ROUTES),
            "Unverified original HTTP receipt.")
    info = gw("get-api")
    cors = info["CorsConfiguration"]
    require(info["Name"] == api.NAME and info["ApiId"] == api_id and info["ApiEndpoint"] == endpoint
            and info["ProtocolType"] == "HTTP" and not info.get("DisableExecuteApiEndpoint")
            and set(cors["AllowOrigins"]) == set(ORIGINS) and not cors.get("AllowCredentials")
            and set(cors["AllowMethods"]) == {"GET", "POST", "OPTIONS"}
            and {h.lower() for h in cors["AllowHeaders"]} == ({"content-type", "authorization"}
                                                               if auth else {"content-type"}),
            "API endpoint or CORS drift.")
    proxy = gw("get-integration", "--integration-id", integration)
    require(proxy["IntegrationType"] == "AWS_PROXY" and proxy["IntegrationUri"] == arn
            and proxy["PayloadFormatVersion"] == "2.0" and proxy["TimeoutInMillis"] == 30000
            and proxy["IntegrationMethod"] == "POST" and not proxy.get("RequestParameters")
            and not proxy.get("ResponseParameters"), "Unexpected Lambda integration.")
    rows = api.items(gw("get-routes"))
    require(set(extra) <= set(ROUTES) and len(rows) == len(api.ROUTES)+len(extra)
            and {r["RouteKey"] for r in rows} == set(api.ROUTES).union(extra)
            and all(r.get("Target") == "integrations/" + integration and r.get("AuthorizationType") == "NONE"
                    for r in rows), "Unexpected API routes.")
    stage = gw("get-stage", "--stage-name", api.STAGE)
    defaults = stage["DefaultRouteSettings"]
    require(stage["StageName"] == api.STAGE and not stage.get("AutoDeploy") and not stage.get("RouteSettings")
            and not stage.get("AccessLogSettings") and not defaults.get("DataTraceEnabled")
            and all(defaults.get(k) == v for k, v in api.THROTTLE.items()), "Stage or throttle drift.")
    deployment = api.identifier(stage, "DeploymentId")
    require(gw("get-deployment", "--deployment-id", deployment)["DeploymentStatus"] == "DEPLOYED",
            "Active API deployment not ready.")
    return deployment, cors


def table(row, account, table_id):
    require(table_id and row.get("TableId") == table_id and row.get("TableName") == TABLE
            and row.get("TableArn") == f"arn:aws:dynamodb:{aws.REGION}:{account}:table/{TABLE}"
            and row["BillingModeSummary"]["BillingMode"] == "PAY_PER_REQUEST"
            and row["KeySchema"] == [{"AttributeName":"sessionId", "KeyType":"HASH"}]
            and row["AttributeDefinitions"] == [{"AttributeName":"sessionId", "AttributeType":"S"}]
            and row.get("OnDemandThroughput") == LIMITS and not row.get("GlobalSecondaryIndexes")
            and not row.get("LocalSecondaryIndexes") and not row.get("Replicas")
            and not row.get("SSEDescription", {}).get("KMSMasterKeyArn")
            and not row.get("StreamSpecification", {}).get("StreamEnabled"), "Table settings or ownership differ.")


def layer_arn(value, account):
    require(re.fullmatch(f"arn:aws:lambda:{aws.REGION}:{account}:layer:{LAYER}:[1-9][0-9]*", value),
            "Layer identity mismatch.")
    return value
