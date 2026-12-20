"""P06.4B operator stages. Each mutation is journaled before dispatch."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from infrastructure import deploy_api as api, deploy_lambda as aws, session_checks as check, session_smoke
from infrastructure.lambda_smoke import VerificationError, require, event
from infrastructure.package_candidate import BUILD, CODE, LAYER

RECORD = BUILD / "progress.json"
STAGES = ("Plan", "Reconcile", "Table", "Function", "Gateway", "Smoke", "Invite")


def wait(read, key, waiting, ready):
    for _ in range(30):
        value = read()
        if value.get(key) == ready:
            return value
        require(value.get(key) == waiting, "Unexpected resource status. Inspect privately.")
        time.sleep(2)
    raise VerificationError("Still pending. Wait and retry this stage after checking status.")


class Release:
    def __init__(self, cli, account, stage, apply, *, expected=None, proof=None):
        require(stage in STAGES and (not apply or stage not in ("Plan", "Reconcile")),
                "Plan and Reconcile are read-only.")
        require((bool(expected) and stage == "Reconcile") or (expected is None and stage != "Reconcile"),
                "Supply the independently observed revision only for Reconcile.")
        require(proof is None or (stage == "Function" and apply and len(proof) == 64),
                "Reconciliation proof is only valid for Function with Apply.")
        self.expected, self.proof = expected, proof
        self.cli, self.account, self.stage, self.apply = cli, account, stage, apply
        self.arn = f"arn:aws:lambda:{aws.REGION}:{account}:function:{aws.NAME}"
        self.role = f"arn:aws:iam::{account}:role/{aws.ROLE}"
        self.original = aws.cli_object(api.RECEIPT.read_bytes(), "HTTP receipt")
        self.id = api.identifier(self.original, "apiId")
        self.state = aws.cli_object(RECORD.read_bytes(), "Progress") if RECORD.exists() else {}
        self.table_args = ("--table-name", check.TABLE)

    def call(self, service, operation, *args):
        return aws.request(self.cli, service, operation, *args)

    def gw(self, operation, *args):
        return self.call("apigatewayv2", operation, "--api-id", self.id, *args)

    def save(self, **values):
        require(self.apply, "Planning cannot write.")
        self.state.update(values)
        temp = RECORD.with_suffix(".tmp")
        temp.write_text(json.dumps(self.state, indent=2), encoding="utf8")
        temp.replace(RECORD)

    def change(self, operation, run, fields):
        require(self.apply and not self.state.get("pending"), "Reconcile pending request before mutation.")
        self.save(pending=operation)
        print("Applying", operation, flush=True)
        result = run()
        self.save(pending=None, **fields(result))

    def config(self):
        return self.call("lambda", "get-function-configuration", "--function-name", self.arn, "--query", check.QUERY)

    def gateway(self):
        return check.gateway(self.gw, self.original, self.arn, self.state.get("routes", []),
                             self.state.get("corsUpdated", False))

    def describe(self):
        return self.call("dynamodb", "describe-table", *self.table_args)["Table"]

    def ttl(self):
        ttl = self.call("dynamodb", "describe-time-to-live", *self.table_args)["TimeToLiveDescription"]
        require(ttl["TimeToLiveStatus"] == "DISABLED" or ttl.get("AttributeName") == "expiresAt",
                "Unexpected TTL field.")
        return ttl

    def reconcile(self, config):
        # A different revision is never evidence of success on its own. Do not
        # infer the outcome of a missing response or adopt any other checkpoint.
        state = self.state
        require(state.get("tableReady") is True and state.get("tableId") and state.get("layer")
                and state.get("configured") is True and state.get("updated", False) in (True, False)
                and state.get("functionReady") is False and state.get("gatewayReady") is False
                and state.get("smokePassed") is False and state.get("pending", True) is None
                and not any(k in state for k in ("routes", "corsUpdated", "candidate", "active"))
                and state.get("revision") and state["revision"] != config["RevisionId"],
                "Expected an interrupted Stage D with a known update response and a different revision.")
        require(self.config() == config, "Lambda changed during verification. Stop and inspect.")
        require(aws.cli_object(RECORD.read_bytes(), "Progress") == state, "Progress changed during verification.")
        # Bind the operator's read-only review to the exact receipt and live configuration.
        reviewed = json.dumps([state, config], sort_keys=True, separators=(",", ":")).encode()
        fingerprint = hashlib.sha256(reviewed).hexdigest()
        revision = config["RevisionId"]
        if not self.apply:
            require(revision == self.expected, "Live revision differs from the owner diagnostic.")
            print("Verified exact SDK layer version and hash, environment and stable Lambda configuration.")
            print("Candidate code verified. Next: private smoke only." if state.get("updated") else
                  "Original code SHA-256 verified. Next: update code only, then private smoke.")
            print("ReconcileProof:", fingerprint)
            return
        require(self.proof == fingerprint, "Reviewed state changed. Repeat read-only reconciliation.")
        history = state.get("revisionHistory", [])
        self.save(revision=revision, revisionHistory=[*history, {
            "previous": state["revision"], "verified": revision, "review": fingerprint,
            "after": "code" if state.get("updated") else "configuration"}])

    def preflight(self):
        check.artifacts()
        aws.verify_identity(self.cli, self.account)
        state = self.state
        if state:
            require(state["api"] == self.id and state["code"] == check.CODE_HASH
                    and state["layerHash"] == check.LAYER_HASH, "Candidate receipt mismatch.")
        recovering = self.stage == "Reconcile" or self.proof is not None
        if recovering:
            require(state and state.get("pending", True) is None and state.get("layer"),
                    "Reconciliation requires a known layer and no pending operation.")
        config = self.config()
        layer = state.get("layer")
        if layer:
            check.layer_arn(layer, self.account)
            result = self.call("lambda", "get-layer-version", "--layer-name", check.LAYER,
                               "--version-number", layer.split(":")[-1],
                               "--query", "{Hash:Content.CodeSha256,Arn:LayerVersionArn,Version:Version}")
            require(result == {"Hash":check.b64(check.LAYER_HASH), "Arn":layer,
                               "Version":int(layer.split(":")[-1])}, "Layer ARN, version or digest mismatch.")
        else:
            layers = self.call("lambda", "list-layers", "--query",
                               "{Names:Layers[].LayerName,Next:NextMarker}")
            require(isinstance(layers["Names"], list) and not layers.get("Next")
                    and check.LAYER not in layers["Names"], "Layer name conflict.")
        if not state.get("pending"):
            check.function(config, self.arn, self.role, layer if state.get("configured") else None,
                           state.get("updated", False))
            if state and not recovering:
                require(config["RevisionId"] == state.get("revision"), "Lambda revision drift.")
        policy = self.call("lambda", "get-policy", "--function-name", self.arn)
        check.grants(policy, self.account, self.id, self.arn)
        if state.get("pending"):
            raise VerificationError("Uncertain write in progress receipt. Reconcile manually before proceeding.")
        deployment, cors = self.gateway()
        if state:
            require(deployment == state.get("active", state["previous"]), "Stage deployment changed.")
            expected = dict(state["cors"])
            if state.get("corsUpdated"):
                expected["AllowHeaders"] = ["content-type", "authorization"]
            require({**cors, "AllowHeaders": sorted(h.lower() for h in cors["AllowHeaders"])}
                    == {**expected, "AllowHeaders": sorted(h.lower() for h in expected["AllowHeaders"])},
                    "CORS changed outside the rollout.")
        tables = self.call("dynamodb", "list-tables", "--query", "{Names:TableNames,Next:LastEvaluatedTableName}")
        require(isinstance(tables["Names"], list) and not tables.get("Next"), "Incomplete table listing.")
        if state.get("tableId"):
            row = self.describe()
            check.table(row, self.account, state["tableId"])
            if self.stage != "Table":
                require(row["TableStatus"] == "ACTIVE" and self.ttl()["TimeToLiveStatus"] == "ENABLED",
                        "Wait for ACTIVE and enabled TTL.")
        else:
            require(check.TABLE not in tables["Names"], "Existing unowned table. Stop.")
        if recovering:
            self.reconcile(config)
        print("Verified caller, Mumbai, rollback, Lambda, grants, current stage, CORS, routes and table inventory.")
        if self.apply and not state:
            require(self.stage == "Table", "Run Table first.")
            with RECORD.open("x", encoding="utf8") as stream:
                json.dump(dict(api=self.id, code=check.CODE_HASH, layerHash=check.LAYER_HASH,
                               revision=config["RevisionId"], previous=deployment, cors=cors), stream)
            self.state = json.loads(RECORD.read_bytes())

    def table(self):
        state = self.state
        if not state.get("tableId"):
            self.change("create-table", lambda: self.call(
                "dynamodb", "create-table", *self.table_args,
                "--attribute-definitions", "AttributeName=sessionId,AttributeType=S",
                "--key-schema", "AttributeName=sessionId,KeyType=HASH",
                "--billing-mode", "PAY_PER_REQUEST", "--on-demand-throughput", json.dumps(check.LIMITS)),
                lambda r: {"tableId": r["TableDescription"]["TableId"]})
        row = wait(self.describe, "TableStatus", "CREATING", "ACTIVE")
        check.table(row, self.account, state["tableId"])
        if self.ttl()["TimeToLiveStatus"] == "DISABLED" and not state.get("ttlRequested"):
            self.change("enable-ttl", lambda: self.call("dynamodb", "update-time-to-live", *self.table_args,
                        "--time-to-live-specification", "Enabled=true,AttributeName=expiresAt"),
                        lambda r: {"ttlRequested": r["TimeToLiveSpecification"]["Enabled"]})
        require(self.ttl()["TimeToLiveStatus"] == "ENABLED", "TTL pending. Wait and repeat Table.")
        self.save(tableReady=True)
        print("Table ACTIVE. TTL enabled. Owner must attach the table-only policy.")

    def update(self, operation, key, *args):
        def fields(result):
            require(result["Arn"] == self.arn and result["RevisionId"], "Invalid update response.")
            return {key: True, "revision": result["RevisionId"]}
        self.change(operation, lambda: self.call("lambda", operation, "--function-name", self.arn,
                    "--revision-id", self.state["revision"], *args, "--query",
                    "{Arn:FunctionArn,RevisionId:RevisionId}"), fields)
        config = wait(self.config, "LastUpdateStatus", "InProgress", "Successful")
        check.function(config, self.arn, self.role, self.state["layer"], self.state.get("updated", False))
        require(config["RevisionId"] == self.state["revision"],
                "Update response and successful read revisions differ. Inspect and run read-only Reconcile.")

    def invoke(self, payload, work, status):
        source, reply = work / "input.json", work / "output.json"
        source.write_bytes(json.dumps(payload).encode())
        try:
            result = self.call("lambda", "invoke", "--function-name", self.arn, "--invocation-type",
                               "RequestResponse", "--payload", f"fileb://{source}", str(reply))
            require(result["StatusCode"] == 200 and "FunctionError" not in result, "Direct invocation failed.")
            response = aws.cli_object(reply.read_bytes(), "Direct response")
            require(response["statusCode"] == status, "Session invocation failed. Check IAM and SDK privately.")
            return aws.cli_object(response["body"], "Session response")
        finally:
            source.unlink(missing_ok=True)
            reply.unlink(missing_ok=True)

    def function(self, work):
        state = self.state
        require(state.get("tableReady"), "Complete Table and manual IAM first.")
        self.save(functionReady=False, gatewayReady=False, smokePassed=False)
        if not state.get("layer"):
            def published(result):
                require(result["Content"]["CodeSha256"] == check.b64(check.LAYER_HASH), "Published layer mismatch.")
                return {"layer": check.layer_arn(result["LayerVersionArn"], self.account)}
            self.change("publish-layer-version", lambda: self.call("lambda", "publish-layer-version",
                        "--layer-name", check.LAYER, "--zip-file", f"fileb://{LAYER}",
                        "--compatible-runtimes", "python3.13", "--compatible-architectures", "x86_64"), published)
        if not state.get("configured"):
            self.update("update-function-configuration", "configured", "--layers", state["layer"],
                        "--environment", "Variables={SANJEEVANI_AI=off,OPENBLAS_NUM_THREADS=1,SANJEEVANI_TABLE="
                        + check.TABLE + "}")
        if not state.get("updated"):
            self.update("update-function-code", "updated", "--zip-file", f"fileb://{CODE}")
        aws.smoke(self.cli, self.arn, work)
        grants = self.invoke({"ownerPreset": "expiry-probe"}, work, 201)["invites"]
        read = event("sessions/read", {})
        read["headers"]["authorization"] = "Bearer " + grants["Citizen"]
        require(self.invoke(read, work, 200)["role"] == "Citizen", "Private read failed.")
        self.save(functionReady=True)
        print("Function and private table round trip verified.")

    def publish(self):
        state = self.state
        require(state.get("functionReady") and state.get("configured") and state.get("updated")
                and state.get("layer"), "Verify Function first.")
        self.save(gatewayReady=False, smokePassed=False)
        for key in session_smoke.ROUTES:
            if key not in state.get("routes", []):
                def created(result):
                    require(result["RouteKey"] == key, "Route creation mismatch.")
                    return {"routes": [*state.get("routes", []), key],
                            "routeIds": [*state.get("routeIds", []), api.identifier(result, "RouteId")]}
                self.change("create-route", lambda: self.gw("create-route", "--route-key", key,
                            "--target", "integrations/" + self.original["integrationId"],
                            "--authorization-type", "NONE"), created)
        if not state.get("corsUpdated"):
            cors = dict(state["cors"], AllowHeaders=["content-type", "authorization"])
            self.change("update-api", lambda: self.gw("update-api", "--cors-configuration", json.dumps(cors)),
                        lambda _: {"corsUpdated":True})
        if not state.get("candidate"):
            require(self.gateway()[0] == state["previous"], "Stage moved before snapshot.")
            self.change("create-deployment", lambda: self.gw("create-deployment"),
                        lambda r: {"candidate": api.identifier(r, "DeploymentId")})
        wait(lambda: self.gw("get-deployment", "--deployment-id", state["candidate"]),
             "DeploymentStatus", "PENDING", "DEPLOYED")
        if not state.get("active"):
            require(self.gateway()[0] == state["previous"], "Stage drift before publication.")
            self.change("update-stage", lambda: self.gw("update-stage", "--stage-name", api.STAGE,
                        "--deployment-id", state["candidate"]), lambda r: {"active": r["DeploymentId"]})
        require(self.gateway()[0] == state["active"] == state["candidate"], "Published stage mismatch.")
        api.http_smoke.verify(self.host, check.ORIGINS)
        self.save(gatewayReady=True)
        print("18 routes verified. Standalone checks passed.")

    @property
    def host(self):
        return self.original["endpoint"].removeprefix("https://")

    def run(self):
        self.preflight()
        if self.stage == "Reconcile":
            print("Read-only reconciliation complete. No changes or invocations.")
            return
        if not self.apply:
            print("Read-only plan complete. Table, SDK layer, revision-checked Lambda and two routes. No probes.")
            return
        if self.stage == "Table":
            return self.table()
        with tempfile.TemporaryDirectory(dir=BUILD, prefix="private-") as temp:
            work = Path(temp)
            if self.stage == "Function":
                return self.function(work)
            if self.stage == "Gateway":
                return self.publish()
            require(self.state.get("gatewayReady") and self.state.get("active") == self.state.get("candidate")
                    and self.state.get("active") and self.state.get("routes") == list(session_smoke.ROUTES)
                    and self.state.get("corsUpdated"), "Verify Gateway first.")

            def create(name):
                return self.invoke({"ownerPreset": name}, work, 201)["invites"]

            if self.stage == "Smoke":
                self.save(smokePassed=False)
                session_smoke.verify(self.host, create)
                self.save(smokePassed=True)
            elif self.stage == "Invite":
                require(self.state.get("smokePassed"), "Complete Smoke first.")
                show_invites(create(session_smoke.PRESET))


def show_invites(grants):
    # Keep secrets off stdout, command lines, receipts and URLs.
    import tkinter as tk
    window = tk.Tk()
    window.title("Private simulation invitations - close after copying")
    tk.Label(window, text='Copy and paste privately before closing. Disable clipboard history.').pack()
    for role, value in grants.items():
        tk.Label(window, text=role).pack()
        def copy(token=value):
            window.clipboard_clear()
            window.clipboard_append(token)
        tk.Button(window, text="Copy private invitation", command=copy).pack()
    tk.Button(window, text="Clear clipboard", command=window.clipboard_clear).pack()
    window.mainloop()


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--cli", required=True)
    parser.add_argument("--stage", choices=STAGES, default="Plan")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--expected-revision")
    parser.add_argument("--reconcile-proof")
    args = parser.parse_args()
    os.environ.update(AWS_MAX_ATTEMPTS="1", AWS_RETRY_MODE="standard",
                      AWS_IGNORE_CONFIGURED_ENDPOINT_URLS="true", AWS_CLI_AUTO_PROMPT="off")
    try:
        require(sys.version_info[:2] == (3, 13), "Use Python 3.13.")
        account = input()
        if args.apply:
            # Windows releases this advisory lock even if the operator interrupts Python.
            import msvcrt
            with (BUILD / "operator.lock").open("a+b") as lock:
                lock.seek(0)
                try:
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                except OSError:
                    raise VerificationError("Another release is running in this checkout.") from None
                Release(args.cli, account, args.stage, True, expected=args.expected_revision,
                        proof=args.reconcile_proof).run()
        else:
            Release(args.cli, account, args.stage, False, expected=args.expected_revision,
                    proof=args.reconcile_proof).run()
    except VerificationError as exc:
        print("Stopped.", exc, file=sys.stderr)
        return 1
    except Exception:
        print("Stopped. Check local artifacts, receipt and response shape privately.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
