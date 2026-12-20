#Requires -Version 5.1
# Read-only by default. Apply permits only the selected release stage.
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory = $true)]
    [Security.SecureString] $ExpectedAccountId,
    [ValidateSet('Plan', 'Reconcile', 'Table', 'Function', 'Gateway', 'Smoke', 'Invite')]
    [string] $Stage = 'Plan',
    [ValidatePattern('^[a-zA-Z0-9-]+$')]
    [string] $ExpectedRevision,
    [ValidatePattern('^[a-f0-9]{64}$')]
    [string] $ReconcileProof,
    [switch] $Apply
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
$helper = Join-Path $PSScriptRoot 'deploy_sessions.py'
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'Project Python 3.13 environment missing.'
}
$cli = Get-Command -Name 'aws.exe' -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
if (-not $cli) { throw 'AWS CLI v2 executable missing from PATH.' }
if ($ExpectedAccountId.Length -ne 12) { throw 'Expected a twelve-digit account number.' }

$arguments = @('-I', '-S', '-B', $helper, '--cli', $cli.Source, '--stage', $Stage)
if ($ExpectedRevision) { $arguments += @('--expected-revision', $ExpectedRevision) }
if ($ReconcileProof) { $arguments += @('--reconcile-proof', $ReconcileProof) }
if ($Apply.IsPresent) {
    if ($Stage -in @('Plan', 'Reconcile')) { throw 'Choose an explicit stage.' }
    $arguments += '--apply'
}
# Pass only digits over stdin. Keep the account out of command history and helper arguments.
[Net.NetworkCredential]::new('', $ExpectedAccountId).Password | & $python @arguments
if ($LASTEXITCODE -ne 0) {
    throw 'Verification stopped. Review the last safe status before taking any further action.'
}
