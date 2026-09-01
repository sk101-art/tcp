param([switch]$KeepDocker)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Laptop1Root = Join-Path $ParentRoot "laptop1"
$StateRoot = Join-Path $ParentRoot "runtime\state"
$StatusPidFile = Join-Path $StateRoot "status-sync.pid"
$StatusStopFile = Join-Path $StateRoot "status-sync.stop"
$Phase1ProcessFile = Join-Path $StateRoot "phase1-processes.json"

function Stop-TrackedProcess {
    param([int]$ProcessId, [string]$ExpectedCommand, [string]$Label)
    if ($ProcessId -le 0) { return }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
    if (-not $Process) { return }
    if ($Process.CommandLine -notmatch [regex]::Escape($ExpectedCommand)) {
        Write-Host "[-] PID $ProcessId is not $Label; refusing to stop it." -ForegroundColor Red
        return
    }
    Stop-Process -Id $ProcessId -ErrorAction SilentlyContinue
    $Deadline = (Get-Date).AddSeconds(5)
    while ((Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $Deadline) {
        Start-Sleep -Milliseconds 200
    }
    if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
        Stop-Process -Id $ProcessId -Force -ErrorAction Stop
    }
    Write-Host "[+] Stopped $Label PID $ProcessId." -ForegroundColor Green
}

Write-Host "=== Auto-SRE safe shutdown ===" -ForegroundColor Cyan

if (Test-Path $Phase1ProcessFile) {
    try {
        $Collectors = @(Get-Content $Phase1ProcessFile -Raw | ConvertFrom-Json)
        foreach ($Entry in $Collectors) {
            Stop-TrackedProcess ([int]$Entry.pid) ([string]$Entry.script) ([string]$Entry.script)
        }
        Remove-Item $Phase1ProcessFile -Force
    } catch {
        Write-Host "[-] Collector PID manifest is invalid; no unverified process was stopped." -ForegroundColor Red
    }
}

if (Test-Path (Join-Path $Laptop1Root "stop-laptop1-integration.ps1")) {
    & (Join-Path $Laptop1Root "stop-laptop1-integration.ps1")
    if ($LASTEXITCODE -ne 0) { Write-Host "[-] Laptop 1 integration stop reported exit $LASTEXITCODE." -ForegroundColor Red }
}

if (Test-Path $StatusPidFile) {
    $StatusProcessId = 0
    [void][int]::TryParse((Get-Content $StatusPidFile -Raw).Trim(), [ref]$StatusProcessId)
    Set-Content $StatusStopFile "stop" -Encoding ascii
    if ($StatusProcessId -gt 0) {
        $Deadline = (Get-Date).AddSeconds(7)
        while ((Get-Process -Id $StatusProcessId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $Deadline) {
            Start-Sleep -Milliseconds 200
        }
        Stop-TrackedProcess $StatusProcessId "status-sync.ps1" "status projector"
    }
    Remove-Item $StatusPidFile, $StatusStopFile -Force -ErrorAction SilentlyContinue
}

if (-not $KeepDocker -and (Test-Path (Join-Path $Laptop1Root "docker-compose.yml"))) {
    Push-Location $Laptop1Root
    try {
        & docker compose stop
        if ($LASTEXITCODE -ne 0) { Write-Host "[-] docker compose stop reported exit $LASTEXITCODE." -ForegroundColor Red }
    } finally {
        Pop-Location
    }
}

Write-Host "[+] Shutdown complete. Docker volumes and run artifacts were preserved." -ForegroundColor Green
