"""Offline build safeguards. These tests need no wheel downloads."""
import hashlib
from zipfile import ZipFile

import pytest

from infrastructure import package_lambda as package


def test_application_boundary():
    assert set(package.APP) >= {"backend/lambda_handler.py", "data/delhi.json", "data/reports.json",
                                "backend/duplicate-v1.json"}
    for name in package.APP:
        assert name.startswith(("backend/", "data/")) and name.endswith((".py", ".json"))
        assert name != "backend/server.py"
        assert (package.ROOT / name).is_file()


def test_wheel_filter():
    for name in ("numpy/tests/test_demo.py", "pandas/conftest.py", "numpy/README.md",
                 "absl/testing/absltest.py", "ortools/graph/python/max_flow.so", "demo/.env",
                 "numpy/_core/_umath_tests.cpython-313-x86_64-linux-gnu.so",
                 "numpy/__pycache__/example.pyc"):
        assert not package.include(name)
    for name in ("ortools/sat/python/cp_model.py", "ortools/.libs/libortools.so.9",
                 "ortools/util/python/sorted_interval_list.cpython-313-x86_64-linux-gnu.so",
                 "numpy.libs/libblas.so.1", "pandas/testing.py", "tzdata/zoneinfo/Asia/Kolkata"):
        assert package.include(name)
    for name in ("lib.pyd", "lib.DLL", "tool.exe", "../backend/api.py", "/tmp/path", "C:/bad"):
        with pytest.raises(ValueError):
            package.include(name)
    with pytest.raises(ValueError):
        package.native_info(b"MZ")


def test_wrong_platform_and_tampered_wheels(tmp_path, monkeypatch):
    monkeypatch.setattr(package, "WHEELS", tmp_path)
    lock = tmp_path / "lock.txt"
    monkeypatch.setattr(package, "LOCK", lock)
    content = b"test"
    lock.write_text("demo==1 --hash=sha256:" + hashlib.sha256(content).hexdigest())
    wheel = tmp_path / "demo-1-cp313-cp313-win_amd64.whl"
    wheel.write_bytes(content)
    with pytest.raises(ValueError, match="platform"):
        list(package.locked_wheels())
    moved = wheel.rename(tmp_path / "demo-1-py3-none-any.whl")
    assert list(package.locked_wheels()) == [moved]
    moved.write_bytes(b"changed")
    with pytest.raises(ValueError, match="verified wheel"):
        list(package.locked_wheels())


def test_fixed_zip_metadata_and_duplicate_rejection(tmp_path):
    with ZipFile(tmp_path / "fixture.zip", "w") as archive:
        package.write(archive, "backend/api.py", b"")
        entry = archive.getinfo("backend/api.py")
        assert entry.date_time == (1980, 1, 1, 0, 0, 0)
        assert entry.external_attr >> 16 == 0o100644
        with pytest.raises(ValueError, match="Duplicate"):
            package.write(archive, "backend/api.py", b"")
