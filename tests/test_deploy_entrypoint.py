"""PowerShell 5.1 entry point with an isolated fake helper and no AWS executable."""
from pathlib import Path
import shutil
import subprocess
import sys

import pytest


@pytest.mark.skipif(sys.platform != "win32", reason="Windows PowerShell 5.1")
@pytest.mark.parametrize("script", ["deploy_lambda", "deploy_api"])
def test_entrypoint(tmp_path, script):
    root = Path(__file__).resolve().parents[1]
    # Use a disposable copy. Only the interpreter location differs from the real wrapper.
    source = (root / "infrastructure" / f"{script}.ps1").read_text(encoding="ascii")
    original = r"Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'"
    assert source.count(original) == 1
    wrapper = tmp_path / "wrapper.ps1"
    wrapper.write_text(source.replace(original, "$env:TEST_PYTHON"), encoding="ascii")
    (tmp_path / f"{script}.py").write_text("""
import sys
assert sys.flags.isolated and sys.flags.no_site
assert input() == "0"*12
assert sys.argv[1:3] == ["--cli", "fake-cli"]
assert sys.argv[3:] in ([], ["--apply"])
print("apply-switch" if sys.argv[3:] else "default-plan")
""", encoding="ascii")
    harness = r"""
$ErrorActionPreference = 'Stop'
$env:PATH = ''
function Get-Command {
    param($Name, $CommandType, $ErrorAction)
    if ($Name -ne 'aws.exe' -or $CommandType -ne 'Application') {throw 'Unexpected lookup'}
    if ($available) { [PSCustomObject]@{ Source = 'fake-cli' } }
}
$available = $true
$privateNumber = ConvertTo-SecureString ('0' * 12) -AsPlainText -Force
& .\wrapper.ps1 -ExpectedAccountId $privateNumber
& .\wrapper.ps1 -ExpectedAccountId $privateNumber -Apply
$available = $false
try { & .\wrapper.ps1 -ExpectedAccountId $privateNumber; throw 'Missing CLI accepted' }
catch { if ($_.Exception.Message -notlike 'AWS CLI v2 executable missing*') {throw} }
exit 0
"""
    shell = shutil.which("powershell.exe")
    assert shell
    completed = subprocess.run([shell, "-NoProfile", "-NonInteractive", "-Command",
                                "$env:TEST_PYTHON = '" + sys.executable.replace("'", "''") + "'\n" + harness],
                               cwd=tmp_path, capture_output=True, text=True, timeout=30)
    assert completed.returncode == 0, completed.stderr
    assert completed.stdout.splitlines() == ["default-plan", "apply-switch"]
