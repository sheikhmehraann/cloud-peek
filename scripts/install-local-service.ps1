# Registers Cloud Peek as a Windows scheduled task that starts at sign-in and
# restarts automatically. Run once:
#
#   powershell -ExecutionPolicy Bypass -File scripts/install-local-service.ps1
#
# Remove it later with:
#
#   Unregister-ScheduledTask -TaskName "CloudPeek" -Confirm:$false

$ErrorActionPreference = "Stop"
$taskName = "CloudPeek"
$serviceScript = Join-Path $PSScriptRoot "local-service.ps1"

if (-not (Test-Path $serviceScript)) {
  throw "Missing $serviceScript"
}

$action = New-ScheduledTaskAction `
  -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$serviceScript`""

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Cloud Peek local streaming server on http://localhost:3000" `
  -Force | Out-Null

Write-Host "Registered scheduled task '$taskName'."
Write-Host "Starting it now..."
Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 3
$info = Get-ScheduledTask -TaskName $taskName
Write-Host "State: $($info.State)"
Write-Host "Site:  http://localhost:3000"
