$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DemoStateFile = Join-Path $ParentRoot "runtime\state\demo-started.json"

if (Test-Path $DemoStateFile) {
    try {
        $state = Get-Content $DemoStateFile -Raw | ConvertFrom-Json
        foreach ($prop in @("ui_pid", "laptop2_worker_pid", "engine_api_pid")) {
            $pidVal = $state.$prop
            if ($pidVal -and ([int]$pidVal -gt 0)) {
                $proc = Get-Process -Id ([int]$pidVal) -ErrorAction SilentlyContinue
                if ($proc) {
                    Stop-Process -Id ([int]$pidVal) -Force -ErrorAction SilentlyContinue
                    Write-Host "[stop-demo] Stopped $prop (PID $pidVal)" -ForegroundColor Yellow
                }
                if ($prop -eq "laptop2_worker_pid") {
                    Get-CimInstance Win32_Process -Filter "ParentProcessId=$([int]$pidVal)" -ErrorAction SilentlyContinue | ForEach-Object {
                        Stop-Process -Id ([int]$_.ProcessId) -Force -ErrorAction SilentlyContinue
                        Write-Host "[stop-demo] Stopped Laptop 2 child PID $($_.ProcessId)" -ForegroundColor Yellow
                    }
                }
            }
        }
        if ($state.nats_container) {
            & docker rm -f $state.nats_container *> $null
            Write-Host "[stop-demo] Stopped NATS container $($state.nats_container)" -ForegroundColor Yellow
        }
    } catch {
        Write-Warning "Could not parse $DemoStateFile cleanly: $($_.Exception.Message)"
    }
    Remove-Item $DemoStateFile -Force -ErrorAction SilentlyContinue
}

& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "stop-auto-sre.ps1") -KeepDocker
exit $LASTEXITCODE
