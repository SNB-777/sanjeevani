#Requires -Version 5.1
<#
.SYNOPSIS
Plan one public simulation HTTP API. Only -Apply permits creation and HTTPS checks.
.DESCRIPTION
The operator supplies the expected account privately. The Python helper runs the
AWS CLI v2 with fixed arguments, checks the deployed function and reuses the adapter fixtures.
Apply grants limited API Gateway invocation access. No Lambda code or IAM role changes.
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory = $true)]
    [Security.SecureString] $ExpectedAccountId,
    [switch] $Apply
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
$helper = Join-Path $PSScriptRoot 'deploy_api.py'
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'Project Python 3.13 environment missing.'
}
$cli = Get-Command -Name 'aws.exe' -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
if (-not $cli) { throw 'AWS CLI v2 executable missing from PATH.' }
if ($ExpectedAccountId.Length -ne 12) { throw 'Expected a twelve-digit account number.' }

$arguments = @('-I', '-S', '-B', $helper, '--cli', $cli.Source)
if ($Apply.IsPresent) { $arguments += '--apply' }
# Pass only digits over stdin. Keep the account out of command history and helper arguments.
[Net.NetworkCredential]::new('', $ExpectedAccountId).Password | & $python @arguments
if ($LASTEXITCODE -ne 0) {
    throw 'Verification stopped. Review the last safe status before taking any further action.'
}
