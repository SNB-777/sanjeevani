"""Offline control-plane and HTTP fixtures. No AWS CLI, SDK or real sockets."""
import base64
import json
import subprocess

import pytest

from backend import lambda_handler
from infrastructure import deploy_api as api, deploy_lambda as aws, http_smoke
from infrastructure.lambda_smoke import VerificationError, event

ACCOUNT = "0" * 12
ARN = f"arn:aws:lambda:ap-south-1:{ACCOUNT}:function:sanjeevani-backend"
HOST = "example123.execute-api.ap-south-1.amazonaws.com"


class Gateway:
    def __init__(self):
        self.calls = []
        self.routes = []
        self.fault = ""
        self.created = False
        self.traffic = []
        self.checked = False

    def run(self, args, **kwargs):
        def result(data, code=0):
            out = json.dumps(data).encode()
            return subprocess.CompletedProcess(args, code, b"" if code else out, out if code else b"")

        def flag(key):
            return args[args.index(key) + 1]

        assert args[0] == "fake" and kwargs["capture_output"]
        if args[1:] == ["--version"]:
            return subprocess.CompletedProcess(args, 0, b"aws-cli/2.44.0", b"")
        assert flag("--region") == "ap-south-1" and flag("--cli-error-format") == "json"
        service, op = args[1:3]
        self.calls.append(op)
        if op == self.fault:
            return result({"Code": "AccessDeniedException", "Message": "private diagnostic"}, 254)
        if service == "sts":
            assert op == "get-caller-identity"
            return result({"Account": ACCOUNT, "Arn": f"arn:aws:iam::{ACCOUNT}:user/winter-hacks-dev"})
        if service == "lambda":
            assert flag("--function-name") == ARN
            if op == "get-function-configuration":
                assert "LastUpdateStatus" in flag("--query")
                return result({"Arn": ARN, "Role": f"arn:aws:iam::{ACCOUNT}:role/{aws.ROLE}",
                               "State": "Pending" if self.fault == "inactive" else "Active",
                               "LastUpdateStatus": "Successful", "CodeSize": aws.SIZE,
                               "CodeSha256": base64.b64encode(bytes.fromhex(aws.SHA256)).decode(),
                               "PackageType": "Zip", "Handler": aws.HANDLER, "Timeout": 30,
                               "MemorySize": 1024, "Architectures": ["x86_64"], "Runtime": "python3.13",
                               "AI": "on" if self.fault == "ai" else "off", "Threads": "1", "VariableCount": 2})
            assert op == "add-permission" and self.checked
            assert flag("--principal") == "apigateway.amazonaws.com" and flag("--source-account") == ACCOUNT
            method = ("GET", "POST")[self.calls.count(op)-1]
            expected = f"arn:aws:execute-api:ap-south-1:{ACCOUNT}:example123/$default/{method}/api/*"
            assert flag("--source-arn") == expected
            statement = {"Resource": ARN, "Sid": flag("--statement-id"), "Effect": "Allow",
                         "Principal": {"Service": flag("--principal")}, "Action": flag("--action"),
                         "Condition": {"ArnLike": {"aws:SourceArn": "*" if self.fault == "broad" else expected},
                                       "StringEquals": {"aws:SourceAccount": ACCOUNT}}}
            return result({"Statement": json.dumps(statement)})

        assert service == "apigatewayv2"
        if op == "get-apis":
            rows = [{"Name": "unrelated", "ApiId": "other"}]
            if self.created:
                rows.append({"Name": api.NAME, "ApiId": "example123"})
            if self.fault == "exists" or (self.fault == "race" and self.created):
                rows.append({"Name": api.NAME, "ApiId": "second"})
            return result({"Items": rows, "NextToken": "more" if self.fault == "partial-list" else None})
        if op == "create-api":
            assert not self.created and "--target" not in args and flag("--protocol-type") == "HTTP"
            assert flag("--name") == api.NAME
            self.created = True
            self.cors = json.loads(flag("--cors-configuration"))
            assert self.cors["AllowOrigins"] == list(api.origins())
            return result({"ApiId": "example123", "ApiEndpoint": "https://" + HOST})
        assert self.created and flag("--api-id") == "example123"
        if op == "create-integration":
            assert flag("--integration-method") == "POST" and flag("--integration-uri") == ARN
            return result({"IntegrationId": "proxy", "IntegrationUri": ARN,
                           "IntegrationType": flag("--integration-type"),
                           "PayloadFormatVersion": flag("--payload-format-version")})
        if op == "create-route":
            self.routes.append({"RouteKey": flag("--route-key"), "Target": flag("--target"),
                                "AuthorizationType": flag("--authorization-type")})
            return result({})
        if op == "get-api":
            return result({"Name": api.NAME, "ProtocolType": "HTTP", "CorsConfiguration": self.cors})
        if op == "get-routes":
            if self.fault == "unexpected-route":
                self.routes.append({"RouteKey": "$default"})
            return result({"Items": self.routes})
        if op == "create-deployment":
            return result({"DeploymentId": "revision", "DeploymentStatus": "PENDING"})
        if op == "get-deployment":
            return result({"DeploymentStatus": "DEPLOYED"})
        if op == "create-stage":
            assert "--no-auto-deploy" in args and flag("--deployment-id") == "revision"
            assert flag("--stage-name") == "$default"
            self.defaults = json.loads(flag("--default-route-settings"))
            assert self.defaults == {"ThrottlingRateLimit": 5, "ThrottlingBurstLimit": 10}
            return result({})
        assert op == "get-stage"
        self.checked = True
        return result({"StageName": "$default", "DeploymentId": "revision", "AutoDeploy": False,
                       "DefaultRouteSettings": {} if self.fault == "throttle" else self.defaults})

    def send(self, host, method, path, body, headers):
        assert host == HOST and self.calls.count("add-permission") == 2
        self.traffic.append((method, path))
        origin = headers["Origin"]
        cors = {}
        if origin in api.origins() or self.fault == "cors":
            cors = {"access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,OPTIONS",
                    "access-control-allow-headers": "Content-Type"}
        if method == "OPTIONS":
            return 204, cors, b""
        if method + " " + path not in {row["RouteKey"] for row in self.routes}:
            return (200 if self.fault == "exposed" else 404), {}, b"{}"
        payload = event(path[5:], {} if method == "POST" else None)
        if body is not None:
            payload["body"] = body.decode()
        response = lambda_handler.handler(payload, None)
        data = response["body"]
        if self.fault == "math" and path == "/api/optimize":
            data = data.replace("9097", "1000")
        return response["statusCode"], {**response["headers"], **cors}, data.encode()


@pytest.fixture
def gateway(monkeypatch, tmp_path):
    fake = Gateway()
    monkeypatch.setattr(api, "RECEIPT", tmp_path / "receipt.json")
    monkeypatch.setattr(subprocess, "run", fake.run)
    monkeypatch.setattr(http_smoke, "send", fake.send)
    monkeypatch.setattr(api.time, "sleep", lambda _: None)
    return fake


def test_read_only(gateway):
    api.deploy("fake", ACCOUNT)
    assert gateway.calls == ["get-caller-identity", "get-function-configuration", "get-apis"]
    assert not api.RECEIPT.exists() and not gateway.traffic


def test_cloud_reference(gateway, capsys):
    api.deploy("fake", ACCOUNT, True)
    assert len(gateway.traffic) == 21 <= http_smoke.LIMIT
    assert len(gateway.routes) == 16
    assert all(r["RouteKey"].startswith(("GET /api/", "POST /api/")) and "{" not in r["RouteKey"]
               and "extract" not in r["RouteKey"] for r in gateway.routes)
    raw = api.RECEIPT.read_text()
    assert json.loads(raw)["status"] == "verified"
    assert ACCOUNT not in raw + capsys.readouterr().out


@pytest.mark.parametrize("fault", ["exists", "get-apis", "partial-list", "inactive", "ai"])
def test_refuse_before_creation(gateway, fault):
    gateway.fault = fault
    with pytest.raises(VerificationError):
        api.deploy("fake", ACCOUNT, True)
    assert not gateway.created and not api.RECEIPT.exists()


@pytest.mark.parametrize("fault", ["create-api", "race", "create-route", "unexpected-route",
                                   "throttle", "add-permission", "math", "cors", "exposed", "broad"])
def test_stop_and_block_duplicate_after_failure(gateway, fault, capsys):
    gateway.fault = fault
    with pytest.raises(VerificationError) as error:
        api.deploy("fake", ACCOUNT, True)
    assert "private diagnostic" not in str(error) + capsys.readouterr().out
    assert json.loads(api.RECEIPT.read_text())["status"] != "verified"
    if fault == "broad":
        assert gateway.calls.count("add-permission") == 1 and not gateway.traffic
    if fault not in ("math", "cors", "exposed", "add-permission", "broad"):
        assert "add-permission" not in gateway.calls
    gateway.fault = ""
    gateway.created = False  # Even a temporarily empty listing cannot authorize a retry.
    with pytest.raises(VerificationError, match="receipt"):
        api.deploy("fake", ACCOUNT, True)
    assert gateway.calls.count("create-api") == 1


@pytest.mark.parametrize("origin", ["*", "https://*.example.org", "http://preview.example", "https://test.org/"])
def test_no_loose_origin(gateway, monkeypatch, origin):
    monkeypatch.setattr(api, "PRODUCTION_ORIGIN", origin)
    with pytest.raises(VerificationError):
        api.deploy("fake", ACCOUNT, True)
    assert not gateway.calls
