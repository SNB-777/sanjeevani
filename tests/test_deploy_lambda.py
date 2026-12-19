"""Offline only. All CLI calls stop at a fake subprocess boundary."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace

import pytest

from backend import extraction, lambda_handler
from infrastructure import deploy_lambda as deploy
from infrastructure.lambda_smoke import VerificationError

ACCOUNT = "0" * 12
ARN = f"arn:aws:lambda:ap-south-1:{ACCOUNT}:function:sanjeevani-backend"
DATA = b"mock deployment"
HASH = base64.b64encode(hashlib.sha256(DATA).digest()).decode()
MISSING = json.dumps({"Message": f"Function not found: {ARN}",
                      "Code": "ResourceNotFoundException", "Type": "User"}, indent=4).encode()
SECRET = "fake-private-diagnostic"


class FakeCLI:
    def __init__(self, fault):
        self.fault = fault
        self.lookup_error = MISSING
        self.lookup_stdout = b""
        self.operations = []
        self.created = False
        self.polls = 0

    def __call__(self, args, **kwargs):
        def response(value, code=0, stderr=b""):
            output = value if isinstance(value, bytes) else json.dumps(value).encode()
            return subprocess.CompletedProcess(args, code, output, stderr)

        def flag(key):
            return args[args.index(key) + 1]

        assert args[0] == "stub" and kwargs["capture_output"]
        if args[1:] == ["--version"]:
            return response(b"aws-cli/1.0" if self.fault == "version" else b"aws-cli/2.44.0")
        assert flag("--region") == "ap-south-1"
        assert flag("--output") == "json"
        assert args.count("--cli-error-format") == 1 and flag("--cli-error-format") == "json"
        op = args[2]
        self.operations.append(op)
        if op == "get-caller-identity":
            assert args[1] == "sts"
            identity = "root" if self.fault == "identity" else "user/winter-hacks-dev"
            return response({"Account": "1"*12 if self.fault == "account" else ACCOUNT,
                             "Arn": f"arn:aws:iam::{ACCOUNT}:{identity}"})
        assert args[1] == "lambda"
        if op == "create-function":
            assert not self.created and flag("--function-name") == "sanjeevani-backend"
            assert flag("--role") == f"arn:aws:iam::{ACCOUNT}:role/winter-hacks-lambda-execution-role"
            assert flag("--zip-file").startswith("fileb://")
            assert Path(flag("--zip-file")[8:]).read_bytes() == DATA
            assert flag("--architectures") == "x86_64" and flag("--runtime") == "python3.13"
            assert flag("--memory-size") == "1024" and flag("--timeout") == "30"
            assert flag("--handler") == "backend.lambda_handler.handler"
            assert flag("--environment") == "Variables={SANJEEVANI_AI=off,OPENBLAS_NUM_THREADS=1}"
            if self.fault == "conflict":
                return response(b"", 254, b'{"Code":"ResourceConflictException"}')
            self.created = True
            return response({"Arn": ARN, "CodeSha256": HASH})
        assert flag("--function-name") == ARN
        if op == "get-function-configuration":
            if not self.created:
                if self.fault == "exists":
                    return response({"Name": "sanjeevani-backend"})
                if self.fault == "denied":
                    return response(b"", 254, json.dumps({"Code": "AccessDeniedException",
                                                         "Message": SECRET}).encode())
                if self.fault == "unknown":
                    return response(b"", 255, MISSING)
                if self.fault == "ambiguous":
                    return response(b"", 254, b"Network failure\n" + MISSING)
                return response(self.lookup_stdout, 254, self.lookup_error)
            self.polls += 1
            if self.fault == "missing-after-create":
                return response(b"", 254, MISSING)
            if self.fault == "failed":
                return response({"State": "Failed"})
            if self.polls == 1 or self.fault == "pending":
                return response({"State": "Pending"})
            return response({"Arn": ARN, "State": "Active", "Role":
                             f"arn:aws:iam::{ACCOUNT}:role/winter-hacks-lambda-execution-role",
                             "AI": "off", "Threads": "1", "VariableCount": 2, "CodeSize": deploy.SIZE,
                             "Runtime": "python3.13", "Architectures": ["x86_64"], "PackageType": "Zip",
                             "Handler": deploy.HANDLER, "MemorySize": 1024,
                             "Timeout": 20 if self.fault == "config" else 30,
                             "CodeSha256": "different" if self.fault == "hash" else HASH})
        assert op == "invoke" and self.created
        assert flag("--invocation-type") == "RequestResponse" and flag("--log-type") == "Tail"
        payload = Path(flag("--payload")[8:])
        event = json.loads(payload.read_bytes())
        assert event["version"] == "2.0" and self.operations.count(op) <= 15
        envelope = lambda_handler.handler(event, None)
        if self.fault == "application":
            envelope["statusCode"] = 500
        if self.fault == "malformed":
            envelope["body"] = SECRET
        if self.fault == "math":
            body = json.loads(envelope["body"])
            body["plan"]["person_metres"] += 1
            envelope["body"] = json.dumps(body)
        if self.fault == "import":
            envelope = {"errorType": "Runtime.ImportModuleError", "errorMessage": SECRET}
        response_path = Path(args[args.index("--payload") + 2])
        assert response_path.parent == payload.parent
        response_path.write_text(json.dumps(envelope))
        log = (SECRET + "\nREPORT RequestId: private\tDuration: 22.71 ms\tBilled Duration: 23 ms"
               "\tMemory Size: 1024 MB\tMax Memory Used: 191 MB\tInit Duration: 412.31 ms\n")
        metadata = {"StatusCode": 200, "LogResult": base64.b64encode(log.encode()).decode()}
        if self.fault in ("function", "import"):
            metadata["FunctionError"] = "Unhandled"
        return response(metadata)


def setup_cli(monkeypatch, tmp_path, fault=None):
    fake = FakeCLI(fault)
    monkeypatch.setattr(subprocess, "run", fake)
    monkeypatch.setattr(deploy, "ARCHIVE", tmp_path / "package.zip")
    monkeypatch.setattr(deploy, "artifact", lambda path: (DATA, HASH))
    monkeypatch.setattr(deploy.time, "sleep", lambda _: None)
    monkeypatch.setattr(extraction, "send", lambda *_: pytest.fail("Live AI forbidden"))
    monkeypatch.setattr(extraction, "config", lambda: pytest.fail("Local file lookup forbidden"))
    return fake


@pytest.mark.parametrize("stderr", [MISSING.replace(b"\n", b"\r\n") + b"\r\n", MISSING],
                         ids=["cli-2.44-windows", "cli-2.44-lf"])
def test_plan_only(monkeypatch, tmp_path, stderr, capsys):
    fake = setup_cli(monkeypatch, tmp_path)
    fake.lookup_error = stderr
    monkeypatch.setattr(sys, "argv", ["helper", "--cli", "stub"])
    monkeypatch.setattr("builtins.input", lambda: ACCOUNT)
    monkeypatch.setattr(deploy, "os", SimpleNamespace(environ={}))
    assert deploy.main() == 0
    assert deploy.os.environ.get("AWS_CLI_ERROR_FORMAT") != "legacy"
    assert fake.operations == ["get-caller-identity", "get-function-configuration"]
    output = capsys.readouterr().out
    assert "Read-only plan complete" in output and ACCOUNT not in output
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("stderr,reason", [
    (MISSING.replace(b"ResourceNotFoundException", b"AccessDeniedException"), "Permission denied"),
    (MISSING.replace(b"ResourceNotFoundException", b"ExpiredTokenException"), "Expired or invalid"),
    (MISSING.replace(b"ResourceNotFoundException", b"OtherError"), "unexpected service error code"),
    (MISSING.replace(b"sanjeevani-backend", b"sanjeevani-backend-other"), "function ARN"),
    (MISSING.replace(b"ap-south-1", b"us-east-1"), "function ARN"),
    (MISSING.replace(ACCOUNT.encode(), b"1" * 12), "function ARN"),
    (MISSING.replace(b'"User"', b'"Unknown"'), "error Type"),
    (MISSING.replace(b'"Type"', b'"Other"'), "fields missing"),
    (MISSING.replace(b'"Message"', b'"Message": "different", "Message"'), "duplicate"),
    (b'{"Error":' + MISSING + b'}', "top-level Code"),
    (b'{"Code":"AccessDenied",'+ MISSING[1:], "duplicate"),
    (b'{"Other":"ambiguous",'+ MISSING[1:], "unexpected"),
    (b"Connection timed out\n" + MISSING, "single valid JSON"),
    (MISSING + MISSING, "single valid JSON"),
    (MISSING[:-1], "single valid JSON"),
    (b'[]', "JSON object"),
    (b'', "empty"),
    (b"An error occurred (ResourceNotFoundException) when calling the GetFunctionConfiguration "
     b"operation: Function not found: " + ARN.encode(), "single valid JSON"),
])
def test_unconfirmed_absence_blocks_creation(monkeypatch, tmp_path, stderr, reason):
    fake = setup_cli(monkeypatch, tmp_path)
    fake.lookup_error = stderr
    with pytest.raises(VerificationError, match=reason) as caught:
        deploy.deploy("stub", ACCOUNT, True)
    assert ACCOUNT not in str(caught.value)
    assert fake.operations == ["get-caller-identity", "get-function-configuration"]


def test_conflicting_output_blocks_creation(monkeypatch, tmp_path):
    fake = setup_cli(monkeypatch, tmp_path)
    fake.lookup_stdout = b'{"Name":"sanjeevani-backend"}'
    with pytest.raises(VerificationError, match="conflicting stdout"):
        deploy.deploy("stub", ACCOUNT, True)
    assert not fake.created


def test_preflight_is_limited_to_target_lookup(monkeypatch, tmp_path):
    fake = setup_cli(monkeypatch, tmp_path)
    for service, operation, target in [("lambda", "get-function", ARN),
                                       ("sts", "get-function-configuration", ARN),
                                       ("lambda", "get-function-configuration", ARN + "-other")]:
        with pytest.raises(VerificationError, match="operation or function target"):
            deploy.request("stub", service, operation, "--function-name", target, preflight_arn=ARN)
    assert not fake.operations


def test_apply_with_local_handler(monkeypatch, tmp_path, capsys):
    fake = setup_cli(monkeypatch, tmp_path)
    deploy.deploy("stub", ACCOUNT, True)
    assert fake.operations == ["get-caller-identity", "get-function-configuration", "create-function",
                               "get-function-configuration", "get-function-configuration"] + ["invoke"]*15
    out = capsys.readouterr().out
    assert "Duration 22.71 ms" in out and "Init Duration 412.31 ms" in out and "191 MB" in out
    assert ACCOUNT not in out and SECRET not in out and not list(tmp_path.iterdir())
    assert deploy.metrics(None) == "REPORT unavailable"
    short = b"REPORT RequestId: test Billed Duration: 1 ms Max Memory Used: 2 MB Init Duration: 3 ms"
    assert deploy.metrics(base64.b64encode(short)) == "Init Duration 3 ms, Max Memory Used 2 MB"


@pytest.mark.parametrize("fault,reason,created,invocations", [
    ("version", "CLI v2", False, 0), ("identity", "Wrong caller", False, 0),
    ("account", "Wrong AWS account", False, 0), ("exists", "already exists", False, 0),
    ("denied", "Permission denied", False, 0), ("unknown", "CLI exit 255", False, 0),
    ("ambiguous", "single valid JSON", False, 0), ("conflict", "conflict", False, 0),
    ("missing-after-create", "outside initial preflight", True, 0),
    ("hash", "hash mismatch", True, 0), ("config", "configuration mismatch", True, 0),
    ("failed", "unexpected state", True, 0), ("pending", "30 polls", True, 0),
    ("function", "FunctionError", True, 1), ("application", "application response", True, 1),
    ("import", "module or native library import", True, 1),
    ("math", "reference plan", True, 1),
])
def test_stop(monkeypatch, tmp_path, capsys, fault, reason, created, invocations):
    fake = setup_cli(monkeypatch, tmp_path, fault)
    with pytest.raises(VerificationError, match=reason):
        deploy.deploy("stub", ACCOUNT, True)
    assert fake.created == created and fake.operations.count("invoke") == invocations
    assert fake.operations.count("create-function") == int(created or fault == "conflict")
    assert SECRET not in capsys.readouterr().out and not list(tmp_path.iterdir())


def test_malformed_response_redacted(monkeypatch, tmp_path, capsys):
    fake = setup_cli(monkeypatch, tmp_path, "malformed")
    monkeypatch.setattr(sys, "argv", ["helper", "--cli", "stub", "--apply"])
    monkeypatch.setattr("builtins.input", lambda: ACCOUNT)
    monkeypatch.setattr(deploy, "os", SimpleNamespace(environ={"AWS_MAX_ATTEMPTS": "5"}))
    assert deploy.main() == 1 and fake.operations.count("invoke") == 1
    assert deploy.os.environ["AWS_MAX_ATTEMPTS"] == "1"
    out, error = capsys.readouterr()
    assert "Stopped" in error and SECRET not in error + out and ACCOUNT not in error + out


def test_artifact_stops_before_cli(monkeypatch, tmp_path):
    monkeypatch.setattr(subprocess, "run", lambda *_args, **_kw: pytest.fail("No CLI allowed"))
    path = tmp_path / "missing.zip"
    monkeypatch.setattr(deploy, "ARCHIVE", path)
    with pytest.raises(VerificationError, match="Missing"):
        deploy.deploy("stub", ACCOUNT, True)
    path.write_bytes(DATA)
    with pytest.raises(VerificationError, match="size"):
        deploy.deploy("stub", ACCOUNT, True)
    monkeypatch.setattr(deploy, "SIZE", len(DATA))
    with pytest.raises(VerificationError, match="hash"):
        deploy.deploy("stub", ACCOUNT, True)
