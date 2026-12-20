"""Build a deterministic ZIP from application allowlists and locked PyPI wheels."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import struct
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "deployment-artifacts/lambda"
WHEELS = BUILD / "wheels"
LOCK = ROOT / "infrastructure/requirements-lambda.txt"
ARCHIVE = BUILD / "sanjeevani.zip"
MODULES = ("__init__", "allocation", "api", "extraction", "lambda_handler", "matching",
           "report_api", "reports", "scenario", "simulation", "stays")
APP = [f"backend/{name}.py" for name in MODULES] + [
    "backend/duplicate-v1.json", "data/delhi.json", "data/reports.json"]
SYSTEM = {"libc.so.6", "libdl.so.2", "libgcc_s.so.1", "libm.so.6", "libpthread.so.0",
          "librt.so.1", "libstdc++.so.6", "ld-linux-x86-64.so.2"}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def download(*, dest=None, locks=None, offline=False):
    subprocess.run([
        sys.executable, "-m", "pip", "--isolated", "--disable-pip-version-check",
        "--no-cache-dir", "--no-input", "--timeout", "60",
        "download", "--index-url", "https://pypi.org/simple",
        "--only-binary=:all:", "--platform", "manylinux_2_28_x86_64",
        "--platform", "manylinux2014_x86_64", "--python-version", "3.13",
        "--implementation", "cp", "--abi", "cp313", "--require-hashes",
        *(["--no-index", "--find-links", str(dest)] if offline else []),
        *(arg for lock in (locks or [LOCK]) for arg in ("-r", str(lock))),
        "--dest", str(dest or WHEELS),
    ], check=True, env={**os.environ, "TMP": str(dest or BUILD), "TEMP": str(dest or BUILD),
                        "PIP_CONFIG_FILE": os.devnull})


def locked_wheels(lock=None, folder=None):
    for line in (lock or LOCK).read_text(encoding="ascii").splitlines():
        pin, expected = line.split(" --hash=sha256:")
        prefix = pin.replace("-", "_").replace("==", "-") + "-"
        candidates = list((folder or WHEELS).glob(prefix + "*.whl"))
        if len(candidates) != 1 or digest(candidates[0]) != expected:
            raise ValueError(f"Expected one verified wheel for {pin}")
        wheel = candidates[0]
        if not re.fullmatch(r"(?:py(?:2\.py)?3-none-any|cp313-cp313-manylinux_2_2[47]_x86_64"
                            r"\.manylinux_2_28_x86_64|cp39-abi3-manylinux2014_x86_64)\.whl",
                            wheel.name[len(prefix):]):
            raise ValueError(f"Unsupported platform or ABI for {pin}")
        yield wheel


def include(name):
    path = PurePosixPath(name)
    if (path.is_absolute() or "\\" in name or ":" in name or ".." in path.parts
            or str(path) != name or path.suffix.lower() in {".dll", ".pyd", ".exe", ".dylib"}):
        raise ValueError(f"Unsafe wheel member {name}")
    root = path.parts[0]
    if root.endswith(".dist-info"):
        return path.name in ("METADATA", "WHEEL") or path.name.upper().startswith(("LICENSE", "NOTICE", "COPYING"))
    if (name.startswith(("absl/testing/", "ortools/sat/colab/"))
            or name in {"numpy/testing/print_coercion_tables.py", "numpy/ma/testutils.py",
                        "google/protobuf/internal/testing_refleaks.py"}
            or "_tests.cpython-" in path.name or path.name.endswith("_test.py")
            or set(path.parts) & {"tests", "test", "__pycache__", "doc", "docs", "examples"}
            or path.name.startswith(("test_", "conftest.", "_test_", "_test."))):
        return False
    if root == "ortools" and not name.startswith(("ortools/__init__.py", "ortools/.libs/",
                                                  "ortools/sat/", "ortools/util/")):
        return False
    return (path.suffix == ".py" or ".so" in path.name or name.startswith("tzdata/zoneinfo/")
            or name.endswith(("tzdata/zones", "dateutil-zoneinfo.tar.gz")))


def native_info(data):
    """Read ELF64 dynamic entries from the section table without running library code."""
    if data[:6] != b"\x7fELF\x02\x01" or struct.unpack_from("<HH", data, 16) != (3, 62):
        raise ValueError("Expected Linux x86-64 ELF shared object")
    offset, = struct.unpack_from("<Q", data, 40)
    size, count = struct.unpack_from("<HH", data, 58)
    sections = [struct.unpack_from("<IIQQQQIIQQ", data, offset + i * size) for i in range(count)]
    dynamic = next(row for row in sections if row[1] == 6)  # SHT_DYNAMIC
    strings = sections[dynamic[6]]
    table = data[strings[4]:strings[4]+strings[5]]
    needed, paths = [], []
    for pos in range(dynamic[4], dynamic[4]+dynamic[5], dynamic[9]):
        tag, value = struct.unpack_from("<qQ", data, pos)
        if tag in (1, 15, 29):  # DT_NEEDED, DT_RPATH, DT_RUNPATH
            (needed if tag == 1 else paths).append(table[value:table.index(0, value)].decode())
    versions = re.findall(rb"\bGLIBC_(\d+)\.(\d+)", table)
    glibc = max(((int(a), int(b)) for a, b in versions), default=(0, 0))
    if glibc > (2, 34):
        raise ValueError("Newer glibc required")
    return {"needed": needed, "paths": paths, "glibc": glibc}


def write(archive, name, data):
    if name in archive.NameToInfo:
        raise ValueError(f"Duplicate member {name}")
    entry = ZipInfo(name)  # Fixed timestamp and POSIX permissions, even on Windows.
    entry.create_system = 3
    entry.external_attr = (0o100755 if ".so" in name else 0o100644) << 16
    archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def inspect(path):
    native = {}
    with ZipFile(path) as archive:
        names = set(archive.namelist())
        if set(APP) - names or not any("/cp_model_helper." in n for n in names):
            raise ValueError("Missing application or CP-SAT files")
        total = sum(entry.file_size for entry in archive.infolist())
        if total >= 250 * 1024**2:
            raise ValueError(f"Lambda extracted size exceeds quota: {total}")
        for name in sorted(names):
            data = archive.read(name)  # CRC check
            if ".so" in PurePosixPath(name).name or data.startswith(b"\x7fELF"):
                native[name] = native_info(data)
            elif data.startswith(b"MZ"):
                raise ValueError(f"Windows binary {name}")
            elif name.endswith(".py"):
                compile(data, name, "exec")
            elif name in APP:
                json.loads(data)
    external = set()
    for name, info in native.items():
        origin = posixpath.dirname(name)
        directories = [part.replace("$ORIGIN", origin)
                       for path in info["paths"] for part in path.split(":") if part]
        for lib in info["needed"]:
            if lib in SYSTEM:
                external.add(lib)
            elif not any(posixpath.normpath(posixpath.join(d, lib)) in native for d in directories):
                raise ValueError(f"{name} cannot locate {lib} in its loader paths")
    return {"sha256": digest(path), "zip_bytes": path.stat().st_size, "extracted_bytes": total,
            "entries": len(names), "elf_x86_64": len(native), "system_libraries": sorted(external),
            "max_glibc": max(row["glibc"] for row in native.values()), "native": native}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use already downloaded, verified wheels")
    args = parser.parse_args()
    if sys.version_info[:2] != (3, 13):
        parser.error("Use the project Python 3.13 environment")
    if (ROOT / "backend/cloud_sessions.py").exists():
        parser.error("Use python -m infrastructure.package_candidate. Preserve the original rollback ZIP.")
    WHEELS.mkdir(parents=True, exist_ok=True)
    if not args.offline:
        download()
    wheels = list(locked_wheels())
    temporary = ARCHIVE.with_suffix(".partial")
    with ZipFile(temporary, "w") as archive:
        for name in APP:
            write(archive, name, (ROOT / name).read_bytes().replace(b"\r\n", b"\n"))
        for wheel in wheels:
            with ZipFile(wheel) as source:
                for entry in sorted(source.infolist(), key=lambda item: item.filename):
                    if not entry.is_dir() and include(entry.filename):
                        write(archive, entry.filename, source.read(entry))
    report = inspect(temporary)
    report["wheels"] = [w.name for w in wheels]
    temporary.replace(ARCHIVE)
    ARCHIVE.with_suffix(".json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(ARCHIVE)
    print(json.dumps({k: v for k, v in report.items() if k != "native"}, indent=2))


if __name__ == "__main__":
    main()
