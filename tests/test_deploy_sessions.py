"""No network, AWS process, SDK client, credentials or real deployment receipt."""
import json
from pathlib import Path
import time
import pytest

from backend import cloud_sessions, lambda_handler
from backend.session_store import SQLite
from infrastructure import deploy_sessions as release, session_checks as check, session_smoke as smoke
from infrastructure import deploy_api as api, deploy_lambda as aws
from infrastructure.lambda_smoke import VerificationError, event

ACCOUNT = "0"*12
ARN = f"arn:aws:lambda:ap-south-1:{ACCOUNT}:function:{aws.NAME}"
ENDPOINT = "https://example123.execute-api.ap-south-1.amazonaws.com"
LAYER = f"arn:aws:lambda:ap-south-1:{ACCOUNT}:layer:{check.LAYER}:1"


@pytest.fixture
def runtime(tmp_path, monkeypatch):
    monkeypatch.setenv("SANJEEVANI_TABLE", check.TABLE)
    monkeypatch.setenv("SANJEEVANI_AI", "off")
    monkeypatch.setenv("AWS_REGION", "ap-south-1")
    db = SQLite(tmp_path/"local.db")
    monkeypatch.setattr(cloud_sessions, "store", lambda: db)
    clock = [time.time()]
    monkeypatch.setattr(time, "time", lambda: clock[0])
    monkeypatch.setattr(time, "sleep", lambda delay: clock.__setitem__(0, clock[0]+delay))
    return db


def invoke(payload):
    response = lambda_handler.handler(payload, None)
    return response["statusCode"], json.loads(response["body"])


def test_creation_boundary(runtime, monkeypatch):
    direct = {"ownerPreset": smoke.PRESET}
    for route in ["sessions", "sessions/read", "sessions/command", "optimize"]:
        data = event(route, direct)
        data.update(direct)
        status, body = invoke(data)
        assert status in (400,403,404) and "invites" not in body
    assert invoke(direct)[0] == 201
    monkeypatch.delenv("SANJEEVANI_TABLE")
    assert invoke(direct)[0] == 403
    assert invoke(event("sessions/read", {}))[0] == 404
    assert invoke(event("health"))[0] == 200


def test_smoke(runtime, monkeypatch, capsys):
    def fake(host, method, path, body, headers):
        assert host == "fake" and "Bearer" not in path
        response = {"access-control-allow-origin": smoke.ORIGIN, "cache-control":"no-store",
                    "access-control-allow-headers":"content-type,authorization"}
        if method == "OPTIONS":
            return 204, response, b""
        request = event(path.removeprefix("/api/"), json.loads(body))
        request["headers"] = headers
        status, data = invoke(request)
        return status, response, json.dumps(data).encode()

    def create(preset):
        return invoke({"ownerPreset":preset})[1]["invites"]

    monkeypatch.setattr(smoke, "send", fake)
    smoke.verify("fake", create)
    assert "Bearer" not in capsys.readouterr().out

    def throttled(*args):
        if args[3] and b"claim-" in args[3]:
            return 429, {}, b""
        return fake(*args)
    monkeypatch.setattr(smoke, "send", throttled)
    with pytest.raises(VerificationError, match="throttling"):
        smoke.verify("fake", create)


class Control:
    def __init__(self):
        self.calls = []
        self.routes = list(api.ROUTES)
        self.active = "manual"
        self.ttl = "DISABLED"
        self.table = None
        self.cors = dict(AllowHeaders=["content-type"], AllowOrigins=list(check.ORIGINS),
                         AllowMethods=["POST","GET","OPTIONS"], MaxAge=300)
        self.config = dict(Arn=ARN, State="Active", LastUpdateStatus="Successful",
                           RevisionId="1", Role=f"arn:aws:iam::{ACCOUNT}:role/{aws.ROLE}",
                           Runtime="python3.13", Handler=aws.HANDLER, Architectures=["x86_64"],
                           MemorySize=1024, Timeout=30, PackageType="Zip", CodeSize=aws.SIZE,
                           CodeSha256=check.b64(aws.SHA256), VariableCount=2, AI="off", Threads="1")
        self.fault = ""

    def request(self, executable, service, op, *args):
        def get(k):
            return args[args.index("--"+k)+1]
        assert executable == "mock"
        self.calls.append(op)
        if self.fault == op:
            raise ConnectionError
        if op == "get-function-configuration":
            return self.config.copy()
        if op == "get-policy":
            rows = []
            for method in ("GET","POST"):
                source = f"arn:aws:execute-api:ap-south-1:{ACCOUNT}:example123/$default/{method}/api/*"
                rows.append(dict(Sid="sanjeevani-example123-"+method, Resource=ARN, Effect="Allow",
                                 Principal={"Service":"apigateway.amazonaws.com"}, Action="lambda:InvokeFunction",
                                 Condition={"StringEquals":{"AWS:SourceAccount":ACCOUNT},
                                            "ArnLike":{"AWS:SourceArn":source if self.fault!="policy" else "*"}}))
            return {"Policy":json.dumps({"Statement":rows})}
        if op in ("list-tables","list-layers"):
            return {"Names":[check.TABLE] if self.fault == "collision" or self.table else []}
        if op == "create-table":
            assert get("billing-mode") == "PAY_PER_REQUEST" and json.loads(get("on-demand-throughput")) == check.LIMITS
            self.table = dict(TableId="owned", TableName=check.TABLE, TableStatus="ACTIVE",
                              TableArn=f"arn:aws:dynamodb:ap-south-1:{ACCOUNT}:table/{check.TABLE}",
                              BillingModeSummary={"BillingMode":"PAY_PER_REQUEST"}, OnDemandThroughput=check.LIMITS,
                              AttributeDefinitions=[{"AttributeName":"sessionId","AttributeType":"S"}],
                              KeySchema=[{"AttributeName":"sessionId","KeyType":"HASH"}])
            return {"TableDescription":self.table}
        if op == "describe-table":
            return {"Table":self.table}
        if op == "describe-time-to-live":
            return {"TimeToLiveDescription":{"TimeToLiveStatus":self.ttl,"AttributeName":"expiresAt"}}
        if op == "update-time-to-live":
            self.ttl = "ENABLED"
            return {"TimeToLiveSpecification":{"Enabled":True}}
        if op == "publish-layer-version":
            return {"LayerVersionArn":LAYER,"Content":{"CodeSha256":check.b64(check.LAYER_HASH)}}
        if op == "get-layer-version":
            assert get("version-number") == "1" and get("layer-name") == check.LAYER
            return {"Arn":LAYER,"Hash":check.b64(check.LAYER_HASH),"Version":1}
        if op.startswith("update-function-"):
            assert get("revision-id") == self.config["RevisionId"] and get("function-name") == ARN
            if op.endswith("configuration"):
                assert get("layers") == LAYER and "SANJEEVANI_AI=off" in get("environment")
                self.config.update(RevisionId="2", VariableCount=3, Table=check.TABLE, Layers=[LAYER])
            else:
                self.config.update(RevisionId="3", CodeSha256=check.b64(check.CODE_HASH),
                                   CodeSize=check.pkg.CODE.stat().st_size)
            return self.config.copy()
        if op == "invoke":
            request = json.loads(Path(get("payload").removeprefix("fileb://")).read_bytes())
            Path(args[-1]).write_bytes(json.dumps(lambda_handler.handler(request,None)).encode())
            return {"StatusCode":200}
        assert service == "apigatewayv2" and get("api-id") == "example123"
        if op == "get-api":
            return dict(ApiId="example123", ApiEndpoint=ENDPOINT, Name=api.NAME, ProtocolType="HTTP",
                        CorsConfiguration=self.cors)
        if op == "get-integration":
            return dict(IntegrationType="AWS_PROXY", IntegrationUri=ARN, PayloadFormatVersion="2.0",
                        IntegrationMethod="POST", TimeoutInMillis=30000)
        if op == "get-routes":
            return {"Items":[dict(RouteKey=k,Target="integrations/proxy",AuthorizationType="NONE") for k in self.routes]}
        if op == "get-stage":
            return dict(StageName="$default",DeploymentId=self.active,DefaultRouteSettings=api.THROTTLE)
        if op == "get-deployment":
            return {"DeploymentStatus":"DEPLOYED"}
        if op == "create-route":
            self.routes.append(get("route-key"))
            return {"RouteId":str(len(self.routes)),"RouteKey":self.routes[-1]}
        if op == "update-api":
            self.cors=json.loads(get("cors-configuration"))
            return {}
        if op == "create-deployment":
            return {"DeploymentId":"new"}
        if op == "update-stage":
            self.active=get("deployment-id")
            return {"DeploymentId":self.active}
        raise AssertionError(op)


@pytest.fixture
def control(tmp_path, monkeypatch, runtime):
    model = Control()
    monkeypatch.setattr(api,"RECEIPT",tmp_path/"old.json")
    api.RECEIPT.write_text(json.dumps(dict(apiId="example123",integrationId="proxy",deploymentId="original",
                               endpoint=ENDPOINT,name=api.NAME,region=aws.REGION,stage=api.STAGE,
                               routes=list(api.ROUTES),status="verified")))
    monkeypatch.setattr(release,"RECORD",tmp_path/"progress.json")
    monkeypatch.setattr(release,"BUILD",tmp_path)
    monkeypatch.setattr(check.pkg,"CODE",api.RECEIPT)
    monkeypatch.setattr(check,"artifacts",lambda:None)
    monkeypatch.setattr(aws,"verify_identity",lambda cli,account:None)
    monkeypatch.setattr(aws,"request",model.request)
    monkeypatch.setattr(api.http_smoke,"verify",lambda *args:None)
    return model


def run(stage="Plan", apply=False):
    release.Release("mock",ACCOUNT,stage,apply).run()


def test_preserving_release(control):
    run()
    assert not release.RECORD.exists() and all(op.startswith(("list-","get-")) for op in control.calls)
    for stage in ("Table","Table","Function","Gateway","Gateway"):
        run(stage,True)
    assert len(control.routes)==18 and control.routes[:16]==list(api.ROUTES)
    assert "POST /api/sessions" not in control.routes and "authorization" in control.cors["AllowHeaders"]
    assert control.calls.count("create-table")==control.calls.count("create-deployment")==1
    state = json.loads(release.RECORD.read_bytes())
    assert state["previous"]=="manual" and state["active"]=="new" and "invites" not in state


@pytest.mark.parametrize("fault",["collision","policy","cors","routes","runtime"])
def test_drift_stops(control,fault):
    control.fault=fault
    if fault=="cors":
        control.cors["AllowOrigins"].pop()
    if fault=="routes":
        control.routes.append("$default")
    if fault=="runtime":
        control.config["AI"]="on"
    with pytest.raises(VerificationError):
        run("Table",True)
    assert not release.RECORD.exists()


@pytest.mark.parametrize("stage", ["Function", "Gateway"])
def test_failed_recheck_blocks_publication(control, monkeypatch, stage):
    from infrastructure import package_shared_frontend as frontend
    monkeypatch.setattr(frontend, "RECORD", release.RECORD)
    monkeypatch.setattr(smoke, "verify", lambda *_: None)
    for step in ("Table", "Function", "Gateway", "Smoke"):
        run(step, True)
    assert frontend.target() == ENDPOINT

    def failed(*args):
        raise VerificationError("Probe failed")

    monkeypatch.setattr(aws, "smoke", failed)
    monkeypatch.setattr(api.http_smoke, "verify", failed)
    with pytest.raises(VerificationError, match="Probe failed"):
        run(stage, True)
    with pytest.raises(VerificationError, match="Verify Gateway"):
        run("Invite", True)
    with pytest.raises(VerificationError, match="Missing matching"):
        frontend.target()


def test_uncertain_response(control):
    control.fault="create-table"
    with pytest.raises(ConnectionError):
        run("Table",True)
    control.fault=""
    with pytest.raises(VerificationError,match="Uncertain"):
        run("Table",True)
    assert control.calls.count("create-table")==1


def test_revision_or_stage_drift(control):
    run("Table", True)
    control.active="drift"
    with pytest.raises(VerificationError, match="deployment"):
        run("Function", True)
    control.active="manual"
    control.config["RevisionId"]="unexpected"
    with pytest.raises(VerificationError, match="revision"):
        run("Function", True)
    assert "publish-layer-version" not in control.calls


def interrupt_stage_d(control, monkeypatch, after_code=False):
    request = control.request
    interrupted = "update-function-code" if after_code else "update-function-configuration"

    def async_update(cli, service, operation, *args):
        response = request(cli, service, operation, *args)
        if operation == interrupted:
            # The service returned one revision, then the completed read exposed another.
            control.config["RevisionId"] = "settled"
        return response

    run("Table", True)
    with monkeypatch.context() as patch:
        patch.setattr(aws, "request", async_update)
        with pytest.raises(VerificationError, match="revisions differ"):
            run("Function", True)
    receipt = json.loads(release.RECORD.read_bytes())
    assert receipt["configured"] and receipt["pending"] is None
    assert receipt["revision"] == ("3" if after_code else "2")
    assert ("updated" in receipt) == after_code
    control.calls.clear()


def review(capsys):
    before = release.RECORD.read_bytes()
    release.Release("mock", ACCOUNT, "Reconcile", False, expected="settled").run()
    assert release.RECORD.read_bytes() == before
    return capsys.readouterr().out.split("ReconcileProof: ")[1].splitlines()[0]


@pytest.mark.parametrize("after_code", [False, True])
def test_verified_resume_skips_completed_updates(control, monkeypatch, capsys, after_code):
    interrupt_stage_d(control, monkeypatch, after_code)
    with pytest.raises(VerificationError, match="revision drift"):
        run("Function", True)
    proof = review(capsys)
    assert all(op.startswith(("get-", "list-", "describe-")) for op in control.calls)
    release.Release("mock", ACCOUNT, "Function", True, proof=proof).run()
    assert "publish-layer-version" not in control.calls
    assert "update-function-configuration" not in control.calls
    # Control.request asserts that --revision-id equals the current live revision.
    assert control.calls.count("update-function-code") == (0 if after_code else 1)
    receipt = json.loads(release.RECORD.read_bytes())
    assert receipt["functionReady"] and receipt["updated"]
    assert receipt["revisionHistory"][0]["verified"] == "settled"
    assert receipt["revisionHistory"][0]["previous"] == ("3" if after_code else "2")


@pytest.mark.parametrize("fault", ["sha", "environment", "extra-variable", "attachment", "layer-hash",
                                  "version", "arn", "pending", "status", "owner", "unstable", "stage"])
def test_reconciliation_fails_closed(control, monkeypatch, fault):
    interrupt_stage_d(control, monkeypatch)
    if fault == "pending":
        state = json.loads(release.RECORD.read_bytes())
        state["pending"] = "update-function-code"
        release.RECORD.write_text(json.dumps(state))
    if fault == "stage":
        control.active = "other"
    control.config.update({"sha":{"CodeSha256":"wrong"}, "environment":{"Table":"other"},
                           "extra-variable":{"VariableCount":4}, "attachment":{"Layers":[LAYER+"0"]},
                           "status":{"LastUpdateStatus":"InProgress"}, "owner":{"RevisionId":"other"}}.get(fault, {}))

    def changed(cli, service, operation, *args):
        result = control.request(cli, service, operation, *args)
        if operation == "get-layer-version":
            result.update({"layer-hash":{"Hash":"wrong"}, "version":{"Version":2},
                           "arn":{"Arn":LAYER+"0"}}.get(fault, {}))
        if fault == "unstable" and operation == "get-function-configuration":
            control.config["RevisionId"] = "changed-again"
        return result

    monkeypatch.setattr(aws, "request", changed)
    before = release.RECORD.read_bytes()
    with pytest.raises(VerificationError):
        release.Release("mock", ACCOUNT, "Reconcile", False, expected="settled").run()
    assert release.RECORD.read_bytes() == before
    assert all(op.startswith(("get-", "list-", "describe-")) for op in control.calls)


def test_proof_cannot_follow_drift(control, monkeypatch, capsys):
    interrupt_stage_d(control, monkeypatch)
    proof = review(capsys)
    control.config["RevisionId"] = "newer"
    before = release.RECORD.read_bytes()
    with pytest.raises(VerificationError, match="Reviewed state changed"):
        release.Release("mock", ACCOUNT, "Function", True, proof=proof).run()
    assert release.RECORD.read_bytes() == before
    assert "update-function-code" not in control.calls
    with pytest.raises(VerificationError, match="read-only"):
        release.Release("mock", ACCOUNT, "Reconcile", True, expected="newer")
