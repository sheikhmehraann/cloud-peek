# Runs Cloud Peek as a long-lived local service.
#
# Started by the "CloudPeek" scheduled task (scripts/install-local-service.ps1).
# Builds the production bundle when missing, then keeps the standalone server
# alive: if Node exits for any reason it is restarted after five seconds.
# Logs live in .data/logs.

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root ".data\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$serverLog = Join-Path $logDir "server.log"
$buildLog = Join-Path $logDir "build.log"

if (-not $env:PORT) { $env:PORT = "3000" }
if (-not $env:HOSTNAME) { $env:HOSTNAME = "0.0.0.0" }

function Write-Log([string]$message) {
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $message" | Out-File -FilePath $serverLog -Append -Encoding utf8
}

function Test-Healthy {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$env:PORT/api/health" -TimeoutSec 2
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

Write-Log "Cloud Peek service starting (port $env:PORT)"
$env:OPEN_BROWSER = "0"

while ($true) {
  if (Test-Healthy) {
    Write-Log "Another Cloud Peek instance is already serving on port $env:PORT; waiting"
    Start-Sleep -Seconds 30
    continue
  }

  # start-local creates .env when missing, keeps SESSION_SECRET stable, builds
  # the production bundle when needed and spawns the standalone server.
  Write-Log "Starting Cloud Peek"
  node scripts/start-local.mjs --port $env:PORT *>> $serverLog
  Write-Log "Cloud Peek exited with code $LASTEXITCODE; restarting in 5 seconds"
  Start-Sleep -Seconds 5
}
