param(
    [switch]$SkipDockerBuild,
    [switch]$SkipPhase1Run,
    [ValidateRange(0, 120)]
    [int]$CollectionWarmupSeconds = 5
)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Laptop1Root = Join-Path $ParentRoot "laptop1"
$RuntimeRoot = Join-Path $ParentRoot "runtime"
$StateRoot = Join-Path $RuntimeRoot "state"
$LogRoot = Join-Path $RuntimeRoot "logs"
$StatusRoot = Join-Path $RuntimeRoot "status_bar"
$StatusScript = Join-Path $PSScriptRoot "status-sync.ps1"
$Phase1ProcessFile = Join-Path $StateRoot "phase1-processes.json"
$ResultConsumerPidFile = Join-Path $StateRoot "result-consumer.pid"
$StatusPidFile = Join-Path $StateRoot "status-sync.pid"
$StartedPhase1Processes = @()
$StatusProcess = $null
$ResultConsumerProcess = $null
$CollectorScripts = @("continuous_telemetry.py", "frontend_data_sync.py", "monitor_ram.py")

New-Item -ItemType Directory -Force -Path $StateRoot, $LogRoot | Out-Null
Set-Location $ParentRoot

$DemoEnvPath = Join-Path $ParentRoot "config\demo.env"
if (Test-Path $DemoEnvPath) {
    Get-Content $DemoEnvPath | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#")) { return }
        $idx = $line.IndexOf("=")
        if ($idx -gt 0) {
            $k = $line.Substring(0, $idx).Trim()
            $v = $line.Substring($idx + 1).Trim()
            if (-not [Environment]::GetEnvironmentVariable($k, "Process")) {
                [Environment]::SetEnvironmentVariable($k, $v, "Process")
            }
        }
    }
}
if (-not $env:PORT) { $env:PORT = if ($env:UI_PORT) { $env:UI_PORT } else { "3001" } }
if (-not $env:AUTOSRE_NATS_URL) { $env:AUTOSRE_NATS_URL = "nats://127.0.0.1:4222" }
if (-not $env:DEBATE_ORCHESTRATOR_MODEL) { $env:DEBATE_ORCHESTRATOR_MODEL = "qwen2.5:3b" }

foreach ($cpuVar in @("CUDA_VISIBLE_DEVICES", "OLLAMA_NUM_GPU", "OLLAMA_LLM_LIBRARY")) {
    $cpuVal = [Environment]::GetEnvironmentVariable($cpuVar)
    if ($cpuVal) {
        Write-Warning "[gpu-check] $cpuVar='$cpuVal' is set in environment and may force Ollama onto CPU!"
    }
}

Write-Host "[config] AUTOSRE_NATS_URL=$($env:AUTOSRE_NATS_URL)" -ForegroundColor Cyan
try {
    $natsUri = [Uri]$env:AUTOSRE_NATS_URL
    $natsHost = $natsUri.Host
    $natsPort = if ($natsUri.Port -gt 0) { $natsUri.Port } else { 4222 }
} catch {
    throw "Invalid AUTOSRE_NATS_URL '$($env:AUTOSRE_NATS_URL)'. Expected nats://<host>:4222"
}
$natsDeadline = (Get-Date).AddSeconds(10)
$natsConnected = $false
while ((Get-Date) -lt $natsDeadline) {
    $tcp = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $tcp.BeginConnect($natsHost, $natsPort, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(1000, $false) -and $tcp.Connected) {
            $natsConnected = $true
            $tcp.EndConnect($iar)
            break
        }
    } catch {
    } finally {
        $tcp.Dispose()
    }
    Start-Sleep -Milliseconds 500
}
if (-not $natsConnected) {
    throw "Cannot connect to NATS at $($env:AUTOSRE_NATS_URL) ($($natsHost):$($natsPort)) within 10s. Start NATS or update AUTOSRE_NATS_URL in config/demo.env."
}

function Assert-LastExitCode {
    param([string]$Operation)
    if ($LASTEXITCODE -ne 0) { throw "$Operation failed with exit code $LASTEXITCODE" }
}

function Test-PidIdentity {
    param([int]$ProcessId, [string]$ExpectedCommand)
    if ($ProcessId -le 0) { return $false }
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
    return [bool]($Process -and $Process.CommandLine -match [regex]::Escape($ExpectedCommand))
}

function Read-CollectorManifest {
    param([string]$Path)
    $Document = Get-Content $Path -Raw | ConvertFrom-Json
    if ($null -eq $Document) { throw "Collector PID manifest is empty: $Path" }

    $Properties = @($Document.PSObject.Properties.Name)
    if ($Properties -contains "schema_version") {
        if ($Document.schema_version -ne "auto-sre.process-manifest.v1" -or
            $Document.owner -ne "tcp_aum" -or $null -eq $Document.processes) {
            throw "Collector PID manifest has an unsupported schema or owner"
        }
        $Entries = @($Document.processes)
    } else {
        # Backward compatibility for the pre-v1 manifest written by the first RC.
        $Entries = @($Document)
    }

    if ($Entries.Count -ne $CollectorScripts.Count) {
        throw "Collector PID manifest must contain exactly $($CollectorScripts.Count) processes"
    }

    $SeenPids = @{}
    $SeenScripts = @{}
    foreach ($Entry in $Entries) {
        $CollectorPid = 0
        if (-not [int]::TryParse([string]$Entry.pid, [ref]$CollectorPid) -or $CollectorPid -le 0) {
            throw "Collector PID manifest contains an invalid PID"
        }
        $ScriptName = [string]$Entry.script
        if ($ScriptName -notin $CollectorScripts) {
            throw "Collector PID manifest contains an unapproved script: $ScriptName"
        }
        if ($SeenPids.ContainsKey($CollectorPid) -or $SeenScripts.ContainsKey($ScriptName)) {
            throw "Collector PID manifest contains duplicate PIDs or scripts"
        }
        $SeenPids[$CollectorPid] = $true
        $SeenScripts[$ScriptName] = $true
    }
    return $Entries
}

function Write-CollectorManifest {
    param([array]$Entries)
    $Manifest = [ordered]@{
        schema_version = "auto-sre.process-manifest.v1"
        owner = "tcp_aum"
        created_at = [DateTime]::UtcNow.ToString("o")
        working_directory = $Laptop1Root
        processes = @($Entries)
    }
    $TemporaryPath = "$Phase1ProcessFile.$([Guid]::NewGuid().ToString('N')).tmp"
    try {
        $Manifest | ConvertTo-Json -Depth 5 | Set-Content $TemporaryPath -Encoding utf8
        Move-Item $TemporaryPath $Phase1ProcessFile -Force
    } finally {
        Remove-Item $TemporaryPath -Force -ErrorAction SilentlyContinue
    }
}

function Assert-NoUntrackedCollectors {
    $Untracked = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $Command = [string]$_.CommandLine
        $CollectorScripts | Where-Object { $Command -match [regex]::Escape($_) }
    })
    if ($Untracked.Count -gt 0) {
        $Ids = ($Untracked | ForEach-Object { $_.ProcessId }) -join ", "
        throw "Untracked Phase 1 collectors are already running (PID(s): $Ids). Stop or inspect them before startup"
    }
}

function Start-TrackedPython {
    param([string]$Python, [string]$ScriptName)
    $Stem = [IO.Path]::GetFileNameWithoutExtension($ScriptName)
    $Process = Start-Process -FilePath $Python -ArgumentList @($ScriptName) `
        -WorkingDirectory $Laptop1Root -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $LogRoot "$Stem.log") `
        -RedirectStandardError (Join-Path $LogRoot "$Stem.err")
    Start-Sleep -Milliseconds 500
    if ($Process.HasExited) { throw "$ScriptName exited during startup; inspect runtime/logs/$Stem.err" }
    $script:StartedPhase1Processes += [ordered]@{ pid = $Process.Id; script = $ScriptName }
}

function New-IsolatedEnvironment {
    param([string]$EnvironmentPath, [string]$RequirementsFile, [string]$Label)
    $EnvironmentPython = Join-Path $EnvironmentPath "Scripts\python.exe"
    if (Test-Path $EnvironmentPython -PathType Leaf) { return $EnvironmentPython }
    Write-Host "      Creating $Label environment..." -ForegroundColor Yellow
    if (Get-Command py.exe -ErrorAction SilentlyContinue) {
        & py.exe -3 -m venv $EnvironmentPath
    } elseif (Get-Command python.exe -ErrorAction SilentlyContinue) {
        & python.exe -m venv $EnvironmentPath
    } else {
        throw "Python 3 is required to create $Label"
    }
    Assert-LastExitCode "$Label virtual environment creation"
    & $EnvironmentPython -m pip install -r $RequirementsFile
    Assert-LastExitCode "$Label dependency installation"
    & $EnvironmentPython -m pip check
    Assert-LastExitCode "$Label dependency check"
    return $EnvironmentPython
}

try {
    Write-Host "=== Auto-SRE one-click startup ===" -ForegroundColor Cyan

    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "git is not installed or not on PATH" }
    if (-not (Test-Path (Join-Path $ParentRoot ".gitmodules"))) { throw "Run this from the tcp_aum repository" }

    Write-Host "[1/8] Initializing the pinned Laptop 1 submodule..." -ForegroundColor Yellow
    & git submodule update --init --recursive laptop1
    Assert-LastExitCode "git submodule update"
    $Laptop1Commit = (& git -C $Laptop1Root rev-parse HEAD).Trim()
    Assert-LastExitCode "Laptop 1 revision check"
    # The pin is whatever commit tcp_aum records for the laptop1 submodule (git ls-tree),
    # so bumping the submodule never requires editing this script.
    $ExpectedLaptop1Commit = ((& git -C $ParentRoot ls-tree HEAD laptop1) -split '\s+')[2]
    Assert-LastExitCode "Laptop 1 pin lookup"
    if ($Laptop1Commit -ne $ExpectedLaptop1Commit) {
        throw "Laptop 1 is $Laptop1Commit; expected pinned commit $ExpectedLaptop1Commit"
    }

    $Phase1Requirements = if (Test-Path (Join-Path $Laptop1Root "requirements-phase1.txt")) {
        Join-Path $Laptop1Root "requirements-phase1.txt"
    } else {
        Join-Path $Laptop1Root "requirements.txt"
    }

    foreach ($Required in @($StatusScript,
            (Join-Path $Laptop1Root "phase1_processor.py"),
            (Join-Path $Laptop1Root "package_ml_dataset.py"),
            $Phase1Requirements,
            (Join-Path $Laptop1Root "requirements-phase2.txt"))) {
        if (-not (Test-Path $Required -PathType Leaf)) { throw "Required file is missing: $Required" }
    }
    $Phase1Python = New-IsolatedEnvironment (Join-Path $Laptop1Root ".venv-phase1") $Phase1Requirements "Phase 1"
    $Phase2Python = New-IsolatedEnvironment (Join-Path $Laptop1Root ".venv-phase2") (Join-Path $Laptop1Root "requirements-phase2.txt") "Phase 2"
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Docker is not installed or not on PATH" }
    & docker info *> $null
    Assert-LastExitCode "Docker engine check"
    & (Join-Path $PSScriptRoot "verify-status-boundary.ps1") -ContractsOnly
    Assert-LastExitCode "UI status contract verification"

    Write-Host "[2/8] Starting the atomic UI status projector..." -ForegroundColor Yellow
    $ExistingStatusPid = 0
    if (Test-Path $StatusPidFile) {
        [void][int]::TryParse((Get-Content $StatusPidFile -Raw).Trim(), [ref]$ExistingStatusPid)
    }
    if (-not (Test-PidIdentity $ExistingStatusPid "status-sync.ps1")) {
        Remove-Item $StatusPidFile -Force -ErrorAction SilentlyContinue
        Remove-Item (Join-Path $StateRoot "status-sync.stop") -Force -ErrorAction SilentlyContinue
        $StatusProcess = Start-Process -FilePath "powershell.exe" -ArgumentList @(
            "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $StatusScript
        ) -WorkingDirectory $ParentRoot -WindowStyle Hidden -PassThru `
          -RedirectStandardOutput (Join-Path $LogRoot "status-sync.log") `
          -RedirectStandardError (Join-Path $LogRoot "status-sync.err")
        Start-Sleep -Seconds 1
        if ($StatusProcess.HasExited) { throw "Status projector failed; inspect runtime/logs/status-sync.err" }
    } else {
        Write-Host "      Status projector is already running as PID $ExistingStatusPid." -ForegroundColor DarkGray
    }

    Write-Host "[3/8] Starting and warming the Laptop 1 integration service..." -ForegroundColor Yellow
    $AlreadyReady = $false
    try {
        $Ready = Invoke-RestMethod -Uri "http://127.0.0.1:8102/readyz" -TimeoutSec 3
        $AlreadyReady = $Ready.status -eq "ready"
    } catch { }
    if (-not $AlreadyReady) {
        & (Join-Path $Laptop1Root "run-laptop1-integration.ps1")
        Assert-LastExitCode "Laptop 1 integration startup"
    }

    Write-Host "[4/8] Starting the Phase 1 Docker stack without deleting volumes..." -ForegroundColor Yellow
    Push-Location $Laptop1Root
    try {
        if (-not (Test-Path ".env")) {
            if (-not (Test-Path ".env.example")) { throw "Laptop 1 .env and .env.example are both missing" }
            Copy-Item ".env.example" ".env"
            Write-Host "      Created laptop1/.env from .env.example; review secrets before enabling chaos." -ForegroundColor Yellow
        }
        if ($SkipDockerBuild) {
            & docker compose up -d
        } else {
            & docker compose up -d --build
        }
        Assert-LastExitCode "docker compose up"
    } finally {
        Pop-Location
    }

    Write-Host "[5/8] Waiting for container initialization..." -ForegroundColor Yellow
    Push-Location $Laptop1Root
    try {
        $ExpectedServices = @(& docker compose config --services).Count
        Assert-LastExitCode "docker compose service inventory"
        $ContainerDeadline = (Get-Date).AddSeconds(180)
        $ContainersReady = $false
        do {
            $RunningServices = @(& docker compose ps --status running --services)
            $Rows = @(& docker compose ps --format json | ConvertFrom-Json)
            $UnreadyHealth = @($Rows | Where-Object { $_.Health -and $_.Health -ne "healthy" })
            if ($ExpectedServices -gt 0 -and $RunningServices.Count -ge $ExpectedServices -and $UnreadyHealth.Count -eq 0) {
                $ContainersReady = $true
                break
            }
            Start-Sleep -Seconds 3
        } while ((Get-Date) -lt $ContainerDeadline)
        if (-not $ContainersReady) { throw "Docker services did not become healthy within 180 seconds" }
    } finally {
        Pop-Location
    }

    Write-Host "[6/8] Starting continuous Phase 1 collectors..." -ForegroundColor Yellow
    $ExistingCollectorsHealthy = $false
    if (Test-Path $Phase1ProcessFile) {
        $ExistingCollectors = @(Read-CollectorManifest $Phase1ProcessFile)
        $LiveCollectorCount = 0
        foreach ($Entry in $ExistingCollectors) {
            $ExistingProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$Entry.pid)" -ErrorAction SilentlyContinue
            if ($ExistingProcess) {
                if ($ExistingProcess.CommandLine -notmatch [regex]::Escape([string]$Entry.script)) {
                    throw "Collector manifest PID $($Entry.pid) now belongs to another process; refusing unsafe startup"
                }
                $LiveCollectorCount += 1
            }
        }
        if ($LiveCollectorCount -eq $CollectorScripts.Count) {
            $ExistingCollectorsHealthy = $true
        } elseif ($LiveCollectorCount -eq 0) {
            Remove-Item $Phase1ProcessFile -Force
        } else {
            throw "Only $LiveCollectorCount/$($CollectorScripts.Count) tracked collectors are running; run STOP_AUTO_SRE.bat before restart"
        }
    }
    if (-not $ExistingCollectorsHealthy) {
        Assert-NoUntrackedCollectors
        Start-TrackedPython $Phase1Python "continuous_telemetry.py"
        Start-TrackedPython $Phase1Python "frontend_data_sync.py"
        Start-TrackedPython $Phase1Python "monitor_ram.py"
        foreach ($Entry in $StartedPhase1Processes) {
            if (-not (Test-PidIdentity ([int]$Entry.pid) ([string]$Entry.script))) {
                throw "Collector $($Entry.script) failed identity verification after startup"
            }
        }
        Write-CollectorManifest $StartedPhase1Processes
        if ($CollectionWarmupSeconds -gt 0) {
            Write-Host "      Allowing collectors to warm for $CollectionWarmupSeconds seconds..." -ForegroundColor DarkGray
            Start-Sleep -Seconds $CollectionWarmupSeconds
        }
    } else {
        Write-Host "      Existing tracked collectors are healthy; duplicates were not started." -ForegroundColor DarkGray
    }

    Write-Host "[6.5/8] Starting Laptop1 Phase34 Result Consumer (awaits Laptop2 pipeline completion)..." -ForegroundColor Yellow
    $ExistingResultConsumerHealthy = $false
    if (Test-Path $ResultConsumerPidFile) {
        [int]$ExistingResultConsumerPid = 0
        if ([int]::TryParse((Get-Content $ResultConsumerPidFile -Raw).Trim(), [ref]$ExistingResultConsumerPid)) {
            $ExistingResultProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$ExistingResultConsumerPid" -ErrorAction SilentlyContinue
            if ($ExistingResultProcess -and $ExistingResultProcess.CommandLine -match "laptop1_result_consumer\.py") {
                $ExistingResultConsumerHealthy = $true
                Write-Host "      Existing result consumer (PID $ExistingResultConsumerPid) is healthy; reusing." -ForegroundColor DarkGray
            }
        }
    }
    if (-not $ExistingResultConsumerHealthy) {
        $ResultConsumerProcess = Start-Process -FilePath (Join-Path $Laptop1Root ".venv-phase1\Scripts\python.exe") `
            -ArgumentList @("scripts/laptop1_result_consumer.py") `
            -WorkingDirectory $ParentRoot -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $LogRoot "result-consumer.log") `
            -RedirectStandardError (Join-Path $LogRoot "result-consumer.err")
        Start-Sleep -Milliseconds 500
        if ($ResultConsumerProcess.HasExited) {
            throw "laptop1_result_consumer.py exited during startup; inspect runtime/logs/result-consumer.err"
        }
        $ResultConsumerProcess.Id | Set-Content $ResultConsumerPidFile -Encoding UTF8
        Write-Host "      Result consumer started (PID $($ResultConsumerProcess.Id))" -ForegroundColor Green
    }

    if (-not $SkipPhase1Run) {
        Write-Host "[7/8] Running Phase 1 once; its notifier will trigger frozen Phase 2..." -ForegroundColor Yellow
        Push-Location $Laptop1Root
        try {
            & $Phase1Python "phase1_processor.py"
            Assert-LastExitCode "phase1_processor.py"
            & $Phase1Python "package_ml_dataset.py"
            Assert-LastExitCode "package_ml_dataset.py"
        } finally {
            Pop-Location
        }

        Write-Host "[8/8] Waiting for Phase 3-ready boundary files..." -ForegroundColor Yellow
        $PipelineDeadline = (Get-Date).AddSeconds(300)
        $FinalJob = $null
        do {
            try {
                $ServiceStatus = Invoke-RestMethod -Uri "http://127.0.0.1:8102/status" -TimeoutSec 3
                if ($ServiceStatus.last_run_id) {
                    $FinalJob = Invoke-RestMethod -Uri ("http://127.0.0.1:8102/internal/v1/jobs/{0}" -f $ServiceStatus.last_run_id) -TimeoutSec 3
                    if ($FinalJob.status -in @("PHASE3_INPUTS_READY", "FAILED")) { break }
                }
            } catch { }
            Start-Sleep -Seconds 1
        } while ((Get-Date) -lt $PipelineDeadline)
        if (-not $FinalJob -or $FinalJob.status -ne "PHASE3_INPUTS_READY") {
            $Reason = if ($FinalJob) { "$($FinalJob.status): $($FinalJob.error)" } else { "no terminal job received" }
            throw "Laptop 1 pipeline did not reach PHASE3_INPUTS_READY: $Reason"
        }
        Write-Host "      Run $($FinalJob.run_id) reached PHASE3_INPUTS_READY." -ForegroundColor Green
    } else {
        Write-Host "[7/8] Phase 1 one-shot processing was skipped by request." -ForegroundColor DarkGray
        Write-Host "[8/8] Startup complete; waiting for a future Phase 1 dataset." -ForegroundColor DarkGray
    }

    Write-Host "`n[+] Auto-SRE Laptop 1 is operational." -ForegroundColor Green
    Write-Host "    UI status root: $StatusRoot" -ForegroundColor White
    Write-Host "    Readiness:      http://127.0.0.1:8102/readyz" -ForegroundColor White
    Write-Host "    Stop safely:    STOP_AUTO_SRE.bat" -ForegroundColor White
    exit 0
} catch {
    Write-Host "`n[-] Startup failed: $($_.Exception.Message)" -ForegroundColor Red
    foreach ($Entry in $StartedPhase1Processes) {
        if (Test-PidIdentity ([int]$Entry.pid) ([string]$Entry.script)) {
            Stop-Process -Id ([int]$Entry.pid) -Force -ErrorAction SilentlyContinue
        }
    }
    if ($ResultConsumerProcess -and -not $ResultConsumerProcess.HasExited) {
        Stop-Process -Id $ResultConsumerProcess.Id -Force -ErrorAction SilentlyContinue
    }
    if ($StartedPhase1Processes.Count -gt 0) { Remove-Item $Phase1ProcessFile -Force -ErrorAction SilentlyContinue }
    if ($StatusProcess -and -not $StatusProcess.HasExited) {
        Set-Content (Join-Path $StateRoot "status-sync.stop") "stop" -Encoding ascii
    }
    exit 1
}
