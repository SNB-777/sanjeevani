"""Build the function and complete SDK layer without touching deployed artifacts."""
import argparse
import json
import shutil
import sys
from zipfile import ZipFile

from . import package_lambda as base
from .deploy_lambda import SHA256

BUILD = base.ROOT / "deployment-artifacts/p064b"
CACHE = BUILD / "wheels"
SDK = base.LOCK.with_name("requirements-sdk.txt")
CODE = BUILD / "function.zip"
LAYER = BUILD / "sdk.zip"
APP = base.APP + ["backend/" + n + ".py" for n in ("shared", "shared_actions", "session_store", "cloud_sessions")]


def build(offline):
    if sys.version_info[:2] != (3, 13) or base.digest(base.ARCHIVE) != SHA256:
        raise ValueError("Require Python 3.13 and the verified original rollback ZIP")
    CACHE.mkdir(parents=True, exist_ok=True)
    if base.WHEELS.exists():
        for wheel in base.WHEELS.glob("*.whl"):
            if not (CACHE / wheel.name).exists():
                shutil.copyfile(wheel, CACHE / wheel.name)
    base.download(dest=CACHE, locks=[base.LOCK, SDK], offline=offline)
    code, layer = CODE.with_suffix(".partial"), LAYER.with_suffix(".partial")
    with ZipFile(code, "w") as function, ZipFile(layer, "w") as sdk:
        for name in APP:
            base.write(function, name, (base.ROOT / name).read_bytes().replace(b"\r\n", b"\n"))
        for lock, archive in ((base.LOCK, function), (SDK, sdk)):
            for wheel in base.locked_wheels(lock, CACHE):
                with ZipFile(wheel) as source:
                    for name in sorted(source.namelist()):
                        if name.endswith("/"):
                            continue
                        include = base.include(name)  # validates all member paths
                        if lock == SDK:
                            # Keep entire distributions including certificates and all service models.
                            base.write(archive, "python/" + name, source.read(name))
                        elif include:
                            base.write(archive, name, source.read(name))
    report = base.inspect(code)
    with ZipFile(layer) as archive:
        size = sum(entry.file_size for entry in archive.infolist())
        for name in archive.namelist():
            data = archive.read(name)
            if name.endswith(".py"):
                compile(data, name, "exec")
        if not any("botocore/data/dynamodb/" in name for name in archive.namelist()):
            raise ValueError("Missing DynamoDB models")
    if max(code.stat().st_size, layer.stat().st_size) >= 50 * 1024**2 or size + report["extracted_bytes"] >= 250 * 1024**2:
        raise ValueError("Lambda quota exceeded")
    report.update(layer_bytes=layer.stat().st_size, layer_extracted=size, layer_sha256=base.digest(layer))
    code.replace(CODE)
    layer.replace(LAYER)
    (BUILD / "inspection.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print({k: v for k, v in report.items() if k != "native"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true")
    build(parser.parse_args().offline)
