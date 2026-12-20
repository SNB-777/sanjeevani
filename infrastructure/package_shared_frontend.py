"""Local candidate only. Use the verified owner receipt or an explicit test origin."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from . import deploy_api as api
from .deploy_sessions import RECORD
from .lambda_smoke import require
from .package_candidate import BUILD
from .package_frontend import package
from .session_checks import CODE_HASH, LAYER_HASH
from .session_smoke import ROUTES


def target():
    original = api.aws.cli_object(api.RECEIPT.read_bytes(), "API receipt")
    progress = api.aws.cli_object(RECORD.read_bytes(), "Release receipt")
    api_id = api.identifier(original, "apiId")
    endpoint = f"https://{api_id}.execute-api.{api.aws.REGION}.amazonaws.com"
    require(original["status"] == "verified" and original["endpoint"] == endpoint
            and progress["api"] == api_id and progress.get("smokePassed") is True
            and progress.get("gatewayReady") is True and progress.get("functionReady") is True
            and progress.get("active") and progress["active"] == progress["candidate"] and not progress.get("pending")
            and progress["routes"] == list(ROUTES) and progress["code"] == CODE_HASH
            and progress["layerHash"] == LAYER_HASH, "Missing matching release verification.")
    return endpoint


def build(test):
    url = "https://example123.execute-api.ap-south-1.amazonaws.com" if test else target()
    BUILD.mkdir(exist_ok=True, parents=True)
    output = BUILD / ("test-frontend.zip" if test else "amplify.zip")
    with tempfile.TemporaryDirectory(dir=BUILD, prefix="vite-") as folder:
        dist = Path(folder) / "dist"
        subprocess.run([shutil.which("npm.cmd") or "npm", "run", "build", "--", "--outDir",
                        os.path.relpath(dist, api.aws.ROOT / "frontend")], check=True,
                       cwd=api.aws.ROOT / "frontend", env={**os.environ, "VITE_API_BASE_URL": url})
        require(any(url.encode() in f.read_bytes() for f in (dist/"assets").glob("index-*.js")),
                "Expected public origin missing from bundle.")
        count = package(dist, output)
    print(output.name, count, "verified files,", output.stat().st_size, "bytes")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--test", action="store_true")
    build(args.parse_args().test)
