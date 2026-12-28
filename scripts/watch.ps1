$ErrorActionPreference = 'Stop'
$profileDir = Join-Path $HOME '.tracker-profile'
$env:TRACKER_API = (Get-Content -LiteralPath (Join-Path $profileDir 'api-origin') -Raw).Trim()
$env:TRACKER_TOKEN = (Get-Content -LiteralPath (Join-Path $profileDir 'TRACKER_TOKEN') -Raw).Trim()
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    python -m companion watch
} finally {
    Remove-Item -LiteralPath Env:TRACKER_TOKEN -ErrorAction SilentlyContinue
}
