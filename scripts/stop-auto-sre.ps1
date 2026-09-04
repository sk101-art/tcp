param([switch]$KeepDocker)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Laptop1Root = Join-Path $ParentRoot "laptop1"
$StateRoot = Join-Path $ParentRoot "runtime\state"
$StatusPidFile = Join-Path $StateRoot "status-sync.pid"
$StatusStopFile = Join-Path $StateRoot "status-sync.stop"
$Phase1ProcessFile = Join-Path $StateRoot "phase1-processes.json"
$ResultConsumerPidFile = Join-Path $StateRoot "result-consumer.pid"
$CollectorScripts = @("continuous_telemetry.py", "frontend_data_sync.py", "monitor_ram.py")
$HadErrors = $false

function Read-CollectorManifest {
    param([string]$Path)
    $Document = Get-Content $Path -Raw | ConvertFrom-Json
    if ($null -eq $Document) { throw "manifest is empty" }

    $Properties = @($Document.PSObject.Properties.Name)
    if ($Properties -contains "schema_version") {
        if ($Document.schema_version -ne "auto-sre.process-manifest.v1" -or
            $Document.owner -ne "tcp_aum" -or $null -eq $Document.processes) {
            throw "unsupported schema or owner"
        }
        $Entries = @($Document.processes)
    } else {
        # Accept the original RC's bare-array manifest for safe upgrades.
        $Entries = @($Document)
    }

    if ($Entries.Count -ne $CollectorScripts.Count) {
        throw "expected exactly $($CollectorScripts.Count) collector entries; found $($Entries.Count)"
    }
    $SeenPids = @{}
    $SeenScripts = @{}
    foreach ($Entry in $Entries) {
        $CollectorPid = 0
        if (-not [int]::TryParse([string]$Entry.pid, [ref]$CollectorPid) -or $CollectorPid -le 0) {
            throw "invalid collector PID"
        }
        $ScriptName = [string]$Entry.script
        if ($ScriptName -notin $CollectorScripts) { throw "unapproved collector script: $ScriptName" }
        if ($SeenPids.ContainsKey($CollectorPid) -or $SeenScripts.ContainsKey($ScriptName)) {
            throw "duplicate collector PID or script"
        }
        $SeenPids[$CollectorPid] = $true
        $SeenScripts[$ScriptName] = $true
    }
    return $Entries
}

function Stop-TrackedProcess {
    param([int]$ProcessId, [string]$ExpectedCommand, [string]$Label)
    if ($ProcessId -le 0) {
        Write-Host "[-] $Label has an invalid PID." -ForegroundColor Red
        return $false
    }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
    if (-not $Process) {
        Write-Host "[+] $Label PID $ProcessId was already stopped." -ForegroundColor DarkGray
        return $true
    }
    if ($Process.CommandLine -notmatch [regex]::Escape($ExpectedCommand)) {
        Write-Host "[-] PID $ProcessId is not $Label; refusing to stop it." -ForegroundColor Red
        return $false
    }
    try {
        Stop-Process -Id $ProcessId -ErrorAction Stop
    } catch {
        if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
            Write-Host "[-] Could not request shutdown for $Label PID $ProcessId`: $($_.Exception.Message)" -ForegroundColor Red
            return $false
        }
    }
    $Deadline = (Get-Date).AddSeconds(5)
    while ((Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $Deadline) {
        Start-Sleep -Milliseconds 200
    }
    if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
        try {
            Stop-Process -Id $ProcessId -Force -ErrorAction Stop
            Wait-Process -Id $ProcessId -Timeout 3 -ErrorAction SilentlyContinue
        } catch {
            Write-Host "[-] Could not force-stop $Label PID $ProcessId`: $($_.Exception.Message)" -ForegroundColor Red
            return $false
        }
    }
    if (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue) {
        Write-Host "[-] $Label PID $ProcessId is still running after the shutdown deadline." -ForegroundColor Red
        return $false
    }
    Write-Host "[+] Stopped $Label PID $ProcessId." -ForegroundColor Green
    return $true
}

Write-Host "=== Auto-SRE safe shutdown ===" -ForegroundColor Cyan

if (Test-Path $Phase1ProcessFile) {
    try {
        $Collectors = @(Read-CollectorManifest $Phase1ProcessFile)
    } catch {
        $Collectors = @()
        $HadErrors = $true
        Write-Host "[-] Collector PID manifest is invalid ($($_.Exception.Message)); no unverified process was stopped." -ForegroundColor Red
    }
    if ($Collectors.Count -gt 0) {
        $CollectorsStopped = $true
        foreach ($Entry in $Collectors) {
            if (-not (Stop-TrackedProcess ([int]$Entry.pid) ([string]$Entry.script) ([string]$Entry.script))) {
                $CollectorsStopped = $false
                $HadErrors = $true
            }
        }
        if ($CollectorsStopped) {
            Remove-Item $Phase1ProcessFile -Force
        } else {
            Write-Host "[-] Collector manifest was preserved because at least one tracked process was not stopped." -ForegroundColor Red
        }
    }
} else {
    $UntrackedCollectors = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $Command = [string]$_.CommandLine
        $CollectorScripts | Where-Object { $Command -match [regex]::Escape($_) }
    })
    if ($UntrackedCollectors.Count -gt 0) {
        $HadErrors = $true
        $Ids = ($UntrackedCollectors | ForEach-Object { $_.ProcessId }) -join ", "
        Write-Host "[-] No collector manifest exists, but collector process PID(s) $Ids are running; refusing unverified termination." -ForegroundColor Red
    }
}

if (Test-Path (Join-Path $Laptop1Root "stop-laptop1-integration.ps1")) {
    & (Join-Path $Laptop1Root "stop-laptop1-integration.ps1")
    if ($LASTEXITCODE -ne 0) {
        $HadErrors = $true
        Write-Host "[-] Laptop 1 integration stop reported exit $LASTEXITCODE." -ForegroundColor Red
    }
}

if (Test-Path $ResultConsumerPidFile) {
    [int]$ResultConsumerPid = 0
    if ([int]::TryParse((Get-Content $ResultConsumerPidFile -Raw).Trim(), [ref]$ResultConsumerPid)) {
        if (-not (Stop-TrackedProcess $ResultConsumerPid "laptop1_result_consumer.py" "Result Consumer")) {
            $HadErrors = $true
        }
    }
}

if (Test-Path $StatusPidFile) {
    $StatusProcessId = 0
    $StatusPidValid = [int]::TryParse((Get-Content $StatusPidFile -Raw).Trim(), [ref]$StatusProcessId) -and
        $StatusProcessId -gt 0
    if (-not $StatusPidValid) {
        $HadErrors = $true
        Write-Host "[-] Status projector PID file is invalid; it was preserved for inspection." -ForegroundColor Red
    } else {
        Set-Content $StatusStopFile "stop" -Encoding ascii
        $Deadline = (Get-Date).AddSeconds(7)
        while ((Get-Process -Id $StatusProcessId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $Deadline) {
            Start-Sleep -Milliseconds 200
        }
        if (-not (Stop-TrackedProcess $StatusProcessId "status-sync.ps1" "status projector")) {
            $HadErrors = $true
        }
        if (-not (Get-Process -Id $StatusProcessId -ErrorAction SilentlyContinue)) {
            Remove-Item $StatusPidFile, $StatusStopFile -Force -ErrorAction SilentlyContinue
        }
    }
}

if (-not $KeepDocker -and (Test-Path (Join-Path $Laptop1Root "docker-compose.yml"))) {
    Push-Location $Laptop1Root
    try {
        & docker compose stop
        if ($LASTEXITCODE -ne 0) {
            $HadErrors = $true
            Write-Host "[-] docker compose stop reported exit $LASTEXITCODE." -ForegroundColor Red
        }
    } finally {
        Pop-Location
    }
}

$RemainingCollectors = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $Command = [string]$_.CommandLine
    $CollectorScripts | Where-Object { $Command -match [regex]::Escape($_) }
})
if ($RemainingCollectors.Count -gt 0) {
    $HadErrors = $true
    $Ids = ($RemainingCollectors | ForEach-Object { $_.ProcessId }) -join ", "
    Write-Host "[-] Shutdown postcondition failed: Phase 1 collector PID(s) $Ids remain running." -ForegroundColor Red
}

$RemainingProjectors = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ([string]$_.CommandLine) -match [regex]::Escape("status-sync.ps1")
})
if ($RemainingProjectors.Count -gt 0) {
    $HadErrors = $true
    $Ids = ($RemainingProjectors | ForEach-Object { $_.ProcessId }) -join ", "
    Write-Host "[-] Shutdown postcondition failed: status projector PID(s) $Ids remain running." -ForegroundColor Red
}

if ($HadErrors) {
    Write-Host "[-] Shutdown completed with errors. Review messages above; volumes and run artifacts were preserved." -ForegroundColor Red
    exit 1
}

Write-Host "[+] Shutdown complete. All tracked processes stopped; Docker volumes and run artifacts were preserved." -ForegroundColor Green
exit 0
