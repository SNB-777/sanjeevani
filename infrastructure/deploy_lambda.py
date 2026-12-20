"""Private, create-only Lambda rollout. Run through deploy_lambda.ps1."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from zipfile import ZipFile

if __name__ == "__main__":
    # The PowerShell entry point starts isolated Python without site packages.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from infrastructure.lambda_smoke import VerificationError, exercise, require
from infrastructure.package_lambda import APP, ARCHIVE, ROOT

REGION = "ap-south-1"
NAME = "sanjeevani-backend"
ROLE = "winter-hacks-lambda-execution-role"
HANDLER = "backend.lambda_handler.handler"
SIZE = 49_915_739
SHA256 = "fd95c61d4b5653c0b27f1005c4e48fb26ba8b030e476dcb22a0bfeedb0b5b34b"
LIMIT = 15
CONFIG = ("{Arn:FunctionArn,State:State,LastUpdateStatus:LastUpdateStatus,Role:Role,Runtime:Runtime,Handler:Handler,"
          "Architectures:Architectures,MemorySize:MemorySize,Timeout:Timeout,"
          "CodeSha256:CodeSha256,CodeSize:CodeSize,PackageType:PackageType,"
          "AI:Environment.Variables.SANJEEVANI_AI,Threads:Environment.Variables.OPENBLAS_NUM_THREADS,"
          "VariableCount:length(keys(Environment.Variables || `{}`))}")


def artifact(path):
    require(path.is_file(), "Missing deployment ZIP. Build the reviewed P06.1 package.")
    require(path.stat().st_size == SIZE and SIZE <= 50 * 1024**2, "Unexpected ZIP size.")
    data = path.read_bytes()
    digest = hashlib.sha256(data)
    require(digest.hexdigest() == SHA256, "ZIP hash differs from the reviewed build.")
    with ZipFile(path) as archive:
        require(sum(f.file_size for f in archive.infolist()) == 147_294_239
                and archive.testzip() is None, "ZIP integrity check failed.")
        for name in APP:
            require(archive.read(name) == (ROOT / name).read_bytes().replace(b"\r\n", b"\n"),
                    "Application files differ from the reviewed ZIP.")
    print(f"Reviewed ZIP verified ({SIZE:,} bytes). SHA-256 {digest.hexdigest()}")
    return data, base64.b64encode(digest.digest()).decode("ascii")


def cli(executable, *args):
    # Capture all native output, including error text and base64 log tails.
    try:
        return subprocess.run([executable, *args], stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=120, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise VerificationError("CLI unavailable or timed out. Resource state unknown.") from None


def cli_object(data, source):
    """Reject mixed output and duplicate fields instead of accepting the last value."""
    def unique_fields(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), f"{source} contains duplicate JSON fields.")
        return obj

    require(data.strip(), f"{source} is empty.")
    try:
        value = json.loads(data, object_pairs_hook=unique_fields)
    except (ValueError, RecursionError):
        raise VerificationError(f"{source} is not a single valid JSON document.") from None
    require(isinstance(value, dict), f"{source} must be a JSON object.")
    return value


def request(executable, service, operation, *args, preflight_arn=None):
    lookup = (service, operation) == ("lambda", "get-function-configuration")
    if preflight_arn is not None:
        require(lookup and args[:2] == ("--function-name", preflight_arn),
                "Preflight operation or function target mismatch.")
    result = cli(executable, service, operation, *args, "--region", REGION,
                 "--output", "json", "--cli-error-format", "json",
                 "--no-cli-pager", "--no-cli-auto-prompt", "--color", "off")
    if result.returncode == 0:
        require(not result.stderr.strip(), f"{operation} returned unexpected stderr on success.")
        return cli_object(result.stdout, f"{operation} stdout")

    # Never echo CLI output, identifiers, or untrusted exception text.
    require(result.returncode == 254,
            f"{operation} failed with CLI exit {result.returncode}. No confirmed service response.")
    require(not result.stdout.strip(), f"{operation} returned conflicting stdout on failure.")
    error = cli_object(result.stderr, f"{operation} stderr")
    code = error.get("Code")
    require(isinstance(code, str) and code, f"{operation} stderr lacks a valid top-level Code.")
    if code in ("AccessDenied", "AccessDeniedException", "UnauthorizedOperation"):
        raise VerificationError(f"Permission denied during {operation}.")
    if code in ("ExpiredToken", "ExpiredTokenException", "InvalidClientTokenId", "UnrecognizedClientException"):
        raise VerificationError(f"Expired or invalid session during {operation}.")
    if code == "ResourceConflictException":
        raise VerificationError("Function conflict. No overwrite attempted.")
    require(code == "ResourceNotFoundException", f"{operation} returned an unexpected service error code.")
    require(preflight_arn is not None, f"Resource missing outside initial preflight during {operation}.")
    require(set(error) == {"Code", "Message", "Type"}, "Preflight error fields missing or unexpected.")
    require(error["Type"] == "User", "Unexpected preflight error Type.")
    require(error["Message"] == f"Function not found: {preflight_arn}",
            "Preflight error Message does not match the expected function ARN.")
    return None


def metrics(log_result):
    if not log_result:
        return "REPORT unavailable"
    log = base64.b64decode(log_result, validate=True).decode("utf-8", errors="replace")
    line = next((s for s in reversed(log.splitlines()) if s.startswith("REPORT RequestId:")), "")
    fields = []
    for label, unit in (("Duration", "ms"), ("Init Duration", "ms"), ("Max Memory Used", "MB")):
        prefix = r"(?<!Billed )(?<!Init )(?<!Restore )\b"
        match = re.search(prefix + label + r":\s*([0-9]+(?:\.[0-9]+)?)\s*" + unit, line)
        if match:
            fields.append(f"{label} {match[1]} {unit}")
    return ", ".join(fields) or "REPORT unavailable"


def smoke(executable, arn, work):
    count = 0

    def call(label, event, status=200):
        nonlocal count
        require(count < LIMIT, "Invocation limit reached.")
        count += 1
        source = work / f"event-{count}.json"
        response = work / f"response-{count}.json"
        source.write_bytes(json.dumps(event, separators=(",", ":")).encode())
        print(f"[{count}/{LIMIT}] {label}", flush=True)
        result = request(executable, "lambda", "invoke", "--function-name", arn,
                         "--invocation-type", "RequestResponse", "--log-type", "Tail",
                         "--payload", f"fileb://{source}", str(response))
        require(result.get("StatusCode") == 200, "Lambda invocation failed.")
        print(metrics(result.get("LogResult")))
        if "FunctionError" in result:
            # Report only known categories. Provider messages may include sensitive data.
            categories = {"Runtime.ImportModuleError": "module or native library import",
                          "Runtime.HandlerNotFound": "handler resolution",
                          "Sandbox.Timedout": "execution timeout",
                          "FileNotFoundError": "missing runtime file"}
            try:
                category = categories.get(json.loads(response.read_bytes())["errorType"])
            except (OSError, ValueError, KeyError, TypeError):
                category = None
            raise VerificationError("Lambda FunctionError. Check " + (category or "runtime diagnostics privately") + ".")
        envelope = json.loads(response.read_bytes())
        require(envelope["statusCode"] == status and envelope["isBase64Encoded"] is False
                and envelope["headers"]["content-type"] == "application/json",
                f"Unexpected application response for {label}.")
        body = json.loads(envelope["body"])
        require(isinstance(body, dict), "Expected an application JSON object.")
        return body

    exercise(call)
    require(count == LIMIT, "Incomplete smoke checks.")
    print("15 checks passed. Greedy 7, optimum 9 at 9097 person-metres, forced 7, extra bed 9 at A or B.")


def create(executable, arn, role, package, code_hash):
    with tempfile.TemporaryDirectory(dir=ARCHIVE.parent, prefix="private-") as folder:
        work = Path(folder)
        upload = work / "reviewed.zip"
        upload.write_bytes(package)
        print("Creating one private function. If interrupted, check its state before any further action.",
              flush=True)
        created = request(executable, "lambda", "create-function", "--function-name", NAME,
                          "--role", role, "--runtime", "python3.13", "--architectures", "x86_64",
                          "--memory-size", "1024", "--timeout", "30", "--handler", HANDLER,
                          "--package-type", "Zip", "--zip-file", f"fileb://{upload}",
                          "--environment", "Variables={SANJEEVANI_AI=off,OPENBLAS_NUM_THREADS=1}",
                          "--query", "{Arn:FunctionArn,CodeSha256:CodeSha256}")
        require(created.get("Arn") == arn and created.get("CodeSha256") == code_hash,
                "Create response ARN or code hash mismatch.")
        for attempt in range(30):
            if attempt:
                time.sleep(2)
            config = request(executable, "lambda", "get-function-configuration",
                             "--function-name", arn, "--query", CONFIG)
            if config.get("State") == "Active":
                break
            require(config.get("State") == "Pending", "Function failed or entered an unexpected state.")
        else:
            raise VerificationError("Function did not become Active within 30 polls.")
        verify_active(config, arn, role, code_hash)
        print("Active. Runtime, role, disabled AI and code hash verified.")
        smoke(executable, arn, work)


def verify_active(config, arn, role, code_hash):
    require(config.get("State") == "Active", "Lambda must be Active.")
    require(config.get("CodeSha256") == code_hash, "Remote code hash mismatch.")
    expected = {"Arn": arn, "Role": role, "Runtime": "python3.13", "Handler": HANDLER,
                "Architectures": ["x86_64"], "MemorySize": 1024, "Timeout": 30,
                "PackageType": "Zip", "CodeSize": SIZE, "AI": "off", "Threads": "1",
                "VariableCount": 2}
    require(all(config.get(k) == v for k, v in expected.items()), "Runtime configuration mismatch.")


def verify_identity(executable, account):
    require(re.fullmatch(r"[0-9]{12}", account), "Expected a twelve-digit account number.")
    version = cli(executable, "--version")
    require(version.returncode == 0 and version.stdout.startswith(b"aws-cli/2."), "AWS CLI v2 required.")
    identity = request(executable, "sts", "get-caller-identity", "--query", "{Account:Account,Arn:Arn}")
    require(identity.get("Account") == account, "Wrong AWS account.")
    require(identity.get("Arn") == f"arn:aws:iam::{account}:user/winter-hacks-dev", "Wrong caller identity.")


def deploy(executable, account, apply=False):
    require(re.fullmatch(r"[0-9]{12}", account), "Expected a twelve-digit account number.")
    package, code_hash = artifact(ARCHIVE)
    verify_identity(executable, account)
    arn = f"arn:aws:lambda:{REGION}:{account}:function:{NAME}"
    role = f"arn:aws:iam::{account}:role/{ROLE}"
    existing = request(executable, "lambda", "get-function-configuration", "--function-name", arn,
                       "--query", "{Name:FunctionName}", preflight_arn=arn)
    require(existing is None or existing.get("Name") == NAME, "Unexpected function lookup result.")
    require(existing is None, "Function already exists. Stopping without changes or invocations.")
    print(f"Account and caller verified. {NAME} absent in {REGION}.")
    print(f"Scope: one private Python 3.13 x86_64 function, 1024 MB, 30 seconds, role {ROLE}.")
    print("Direct ZIP, AI off, up to 15 sequential invocations. Lambda and CloudWatch charges may apply.")
    if apply:
        create(executable, arn, role, package, code_hash)
    else:
        print("Read-only plan complete. No function created or invoked.")


def main(task=deploy):
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--cli", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    os.environ.update(AWS_MAX_ATTEMPTS="1", AWS_RETRY_MODE="standard",
                      AWS_IGNORE_CONFIGURED_ENDPOINT_URLS="true", AWS_CLI_AUTO_PROMPT="off")
    try:
        require(sys.version_info[:2] == (3, 13), "Use project Python 3.13.")
        task(args.cli, input(), args.apply)
    except VerificationError as error:
        print(f"Stopped. {error}", file=sys.stderr)
        return 1
    except Exception:
        print("Stopped. Unexpected local file, CLI or response format. No automatic recovery.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
