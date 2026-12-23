param(
    [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StateRoot = Join-Path $ParentRoot "runtime\state"
$LogRoot = Join-Path $ParentRoot "runtime\logs"
$DemoStateFile = Join-Path $StateRoot "demo-started.json"
New-Item -ItemType Directory -Force -Path $StateRoot, $LogRoot | Out-Null
Set-Location $ParentRoot

function Load-EnvFile {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return }
    Get-Content $Path | ForEach-Object {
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

$DemoEnv = Join-Path $ParentRoot "config\demo.env"
if (Test-Path $DemoEnv) {
    Load-EnvFile $DemoEnv
} else {
    Load-EnvFile (Join-Path $ParentRoot "config\demo.env.example")
}

$LlmEnv = Join-Path $ParentRoot "config\llm.env"
if (Test-Path $LlmEnv) {
    Load-EnvFile $LlmEnv
}
$geminiKeyStatus = if ([string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) { "missing" } else { "set" }
$backupModelStatus = if ([string]::IsNullOrWhiteSpace($env:COPILOT_GEMINI_BACKUP_MODEL)) { "unset" } else { $env:COPILOT_GEMINI_BACKUP_MODEL }
Write-Host "[demo] Copilot keys: GEMINI_API_KEY=$geminiKeyStatus COPILOT_GEMINI_BACKUP_MODEL=$backupModelStatus" -ForegroundColor DarkGray

if (-not $env:PORT) { $env:PORT = if ($env:UI_PORT) { $env:UI_PORT } else { "3001" } }
if (-not $env:AUTOSRE_NATS_URL) { $env:AUTOSRE_NATS_URL = "nats://127.0.0.1:4222" }
if (-not $env:DEBATE_ORCHESTRATOR_MODEL) { $env:DEBATE_ORCHESTRATOR_MODEL = "qwen2.5:3b" }
if (-not $env:PYTHONUNBUFFERED) { $env:PYTHONUNBUFFERED = "1" }

Write-Host "[demo] Checking prerequisites (Docker, Ollama, Python, UI build)..." -ForegroundColor Cyan
$dockerVer = & docker info --format "{{.ServerVersion}}" 2>$null
if ($LASTEXITCODE -ne 0 -or -not $dockerVer) {
    throw "Docker daemon is not running. Start Docker Desktop and retry."
}
Write-Host "[demo] Docker OK ($dockerVer)" -ForegroundColor DarkGray

$ollamaTagsJson = & curl.exe --noproxy "*" -sf --max-time 4 "http://127.0.0.1:11434/api/tags"
if ($LASTEXITCODE -ne 0 -or -not $ollamaTagsJson) {
    # Fallback: run ollama list to a temp file so spawned ollama app.exe never holds PowerShell's stdout pipe
    $tmpOllama = Join-Path $StateRoot "ollama-list.txt"
    Start-Process -FilePath "ollama" -ArgumentList @("list") -NoNewWindow -Wait -RedirectStandardOutput $tmpOllama -RedirectStandardError (Join-Path $StateRoot "ollama-list.err")
    $ollamaTagsJson = if (Test-Path $tmpOllama) { Get-Content $tmpOllama -Raw } else { "" }
}
if ($ollamaTagsJson -notmatch "qwen2\.5:3b") {
    throw "Ollama model qwen2.5:3b not found (or Ollama not running). Run 'ollama pull qwen2.5:3b' and retry."
}
Write-Host "[demo] Ollama OK (qwen2.5:3b)" -ForegroundColor DarkGray

$PyExe = Join-Path $ParentRoot "laptop1\.venv-phase1\Scripts\python.exe"
if (-not (Test-Path $PyExe)) {
    $PyExe = Join-Path $ParentRoot "laptop1-codex-validation\.venv-phase1\Scripts\python.exe"
}
if (-not (Test-Path $PyExe)) {
    throw "Laptop 1 Python venv not found."
}

$UiEntry = Join-Path $ParentRoot "ui\dist\index.js"
if (-not (Test-Path $UiEntry)) {
    throw "UI build missing ($UiEntry). Run 'pnpm -C ui build' first."
}

$Started = [ordered]@{
    nats_container = $null
    engine_api_pid = $null
    laptop2_worker_pid = $null
    ui_pid = $null
}

function Test-TcpPort {
    param([string]$TargetHost, [int]$TargetPort)
    $tcp = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $tcp.BeginConnect($TargetHost, $TargetPort, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(800, $false) -and $tcp.Connected) {
            $tcp.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $tcp.Dispose()
    }
}

$natsUri = [Uri]$env:AUTOSRE_NATS_URL
$natsHost = $natsUri.Host
$natsPort = if ($natsUri.Port -gt 0) { $natsUri.Port } else { 4222 }

if (-not (Test-TcpPort $natsHost $natsPort)) {
    if ($natsHost -notin @("127.0.0.1", "localhost")) {
        throw "Remote NATS at $($env:AUTOSRE_NATS_URL) is unreachable."
    }
    Write-Host "[demo] Starting local NATS JetStream container (autosre-nats)..." -ForegroundColor Yellow
    $ErrorActionPreference = "Continue"
    & docker rm -f autosre-nats *> $null
    $ErrorActionPreference = "Stop"
    & docker run -d --name autosre-nats -p 127.0.0.1:4222:4222 -p 127.0.0.1:8222:8222 nats:latest -js | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to start autosre-nats container." }
    $Started.nats_container = "autosre-nats"
}

Write-Host "[demo] Starting Laptop 1 stack (start-auto-sre.ps1 -SkipPhase1Run)..." -ForegroundColor Cyan
& powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-auto-sre.ps1") -SkipPhase1Run
if ($LASTEXITCODE -ne 0) {
    throw "start-auto-sre.ps1 failed with exit code $LASTEXITCODE"
}

if (-not (Test-TcpPort "127.0.0.1" 8100)) {
    Write-Host "[demo] Starting Central Control Engine API (server/app.py on 127.0.0.1:8100)..." -ForegroundColor Yellow
    $engProc = Start-Process -FilePath $PyExe `
        -ArgumentList @("server/app.py") `
        -WorkingDirectory $ParentRoot -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $LogRoot "engine-api.log") `
        -RedirectStandardError (Join-Path $LogRoot "engine-api.err")
    Start-Sleep -Milliseconds 800
    if ($engProc.HasExited) {
        throw "server/app.py exited during startup; inspect runtime/logs/engine-api.err"
    }
    $Started.engine_api_pid = $engProc.Id
}

$DemoTopology = if ($env:DEMO_TOPOLOGY) { $env:DEMO_TOPOLOGY.Trim().ToLower() } else { "single-laptop" }
$L2Repo = if ($env:LAPTOP2_REPO) { $env:LAPTOP2_REPO } else { "C:\Users\sujay\Downloads\Debate-and-Sandbox" }
$L2Py = Join-Path $L2Repo ".venv\Scripts\python.exe"
$L2Supervisor = Join-Path $L2Repo "scripts\laptop2_engine_service.py"
if ($DemoTopology -eq "two-laptop") {
    Write-Host "[demo] DEMO_TOPOLOGY=two-laptop: expecting remote Laptop 2 (branch demo/live-streaming) at $($env:AUTOSRE_NATS_URL)" -ForegroundColor Cyan
} elseif (($natsHost -in @("127.0.0.1", "localhost")) -and (Test-Path $L2Py) -and (Test-Path $L2Supervisor)) {
    $ErrorActionPreference = "Continue"
    & docker network inspect shadow-net *> $null
    if ($LASTEXITCODE -ne 0) {
        & docker network create shadow-net | Out-Null
    }
    $ShadowCompose = Join-Path $L2Repo "Arse_shadow\shadow_sandbox\clone\docker-compose.shadow.yml"
    $ShadowEnv = Join-Path $L2Repo "Arse_shadow\shadow_sandbox\clone\.env"
    if (Test-Path $ShadowCompose) {
        if (Test-Path $ShadowEnv) {
            & docker compose -f $ShadowCompose --env-file $ShadowEnv up -d *> $null
        } else {
            & docker compose -f $ShadowCompose up -d *> $null
        }
    }
    $ErrorActionPreference = "Stop"
    $existingL2 = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match "laptop2_engine_service\.py" }
    if (-not $existingL2) {
        Write-Host "[demo] Starting Laptop 2 supervisor (orchestrator=$($env:DEBATE_ORCHESTRATOR_MODEL))..." -ForegroundColor Yellow
        $l2Proc = Start-Process -FilePath $L2Py `
            -ArgumentList @("scripts/laptop2_engine_service.py", "--nats-url", $env:AUTOSRE_NATS_URL) `
            -WorkingDirectory $L2Repo -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $LogRoot "laptop2-supervisor.log") `
            -RedirectStandardError (Join-Path $LogRoot "laptop2-supervisor.err")
        Start-Sleep -Milliseconds 1200
        if ($l2Proc.HasExited) {
            throw "laptop2_engine_service.py exited during startup; inspect runtime/logs/laptop2-supervisor.err"
        }
        $Started.laptop2_worker_pid = $l2Proc.Id
    }
}

$UiPortInt = [int]$env:PORT
if (-not (Test-TcpPort "127.0.0.1" $UiPortInt)) {
    Write-Host "[demo] Starting UI gateway on http://localhost:$UiPortInt ..." -ForegroundColor Yellow
    $env:NODE_ENV = "production"
    $uiProc = Start-Process -FilePath "node" `
        -ArgumentList @("dist/index.js") `
        -WorkingDirectory (Join-Path $ParentRoot "ui") -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $LogRoot "ui-gateway.log") `
        -RedirectStandardError (Join-Path $LogRoot "ui-gateway.err")
    Start-Sleep -Milliseconds 800
    if ($uiProc.HasExited) {
        throw "UI gateway exited during startup; inspect runtime/logs/ui-gateway.err"
    }
    $Started.ui_pid = $uiProc.Id
}

$Started | ConvertTo-Json | Set-Content $DemoStateFile -Encoding UTF8

Write-Host "[demo] Waiting for UI health at http://localhost:$UiPortInt/api/engine/status ..." -ForegroundColor Cyan
$deadline = (Get-Date).AddSeconds(45)
$healthy = $false
while ((Get-Date) -lt $deadline) {
    try {
        $st = Invoke-RestMethod -Uri "http://localhost:$UiPortInt/api/engine/status" -TimeoutSec 3
        if ($st.nats_status -eq "CONNECTED") {
            $healthy = $true
            break
        }
    } catch { }
    Start-Sleep -Seconds 1
}

$elapsed = [math]::Round($sw.Elapsed.TotalSeconds, 2)
if (-not $healthy) {
    throw "UI at http://localhost:$UiPortInt did not become healthy within 45s."
}

Write-Host "[+] AutoSRE Demo ready at http://localhost:$UiPortInt in ${elapsed}s (orchestrator=$($env:DEBATE_ORCHESTRATOR_MODEL))" -ForegroundColor Green
if ($OpenBrowser) {
    Start-Process "http://localhost:$UiPortInt"
}
exit 0
