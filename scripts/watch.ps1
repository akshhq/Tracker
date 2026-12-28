$ErrorActionPreference = 'Stop'
$profileDir = Join-Path $HOME '.tracker-profile'
$originFile = Join-Path $profileDir 'api-origin'
$tokenFile = Join-Path $profileDir 'TRACKER_TOKEN'
# The logon task may be enabled before the production companion is provisioned.
if (!(Test-Path -LiteralPath $originFile -PathType Leaf) -or
    !(Test-Path -LiteralPath $tokenFile -PathType Leaf)) {
    return
}
$origin = ([string](Get-Content -LiteralPath $originFile -Raw)).Trim()
if ($origin -notmatch '^https://[a-zA-Z0-9.-]+$' -or $origin.EndsWith('.invalid')) {
    throw 'Configure the production HTTPS API origin before starting sync.'
}
$env:TRACKER_API = $origin
$env:TRACKER_TOKEN = ([string](Get-Content -LiteralPath $tokenFile -Raw)).Trim()
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    if ($env:TRACKER_TOKEN.Length -lt 32) { throw 'Incomplete companion credential.' }
    python -m companion watch
    if ($LASTEXITCODE -ne 0) { throw 'Tracker companion stopped unexpectedly.' }
} finally {
    Remove-Item -LiteralPath Env:TRACKER_TOKEN -ErrorAction SilentlyContinue
}
