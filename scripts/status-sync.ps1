param(
    [ValidateRange(250, 60000)]
    [int]$PollMilliseconds = 500,
    [ValidateRange(1, 300)]
    [int]$HeartbeatSeconds = 5
)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Laptop1Root = Join-Path $ParentRoot "laptop1"
$StatusRoot = Join-Path $ParentRoot "runtime\status_bar"
$StateRoot = Join-Path $ParentRoot "runtime\state"
$PidFile = Join-Path $StateRoot "status-sync.pid"
$StopFile = Join-Path $StateRoot "status-sync.stop"
$PhaseNames = @("phase1", "phase2", "phase3", "phase4", "rl", "business_impact", "hermes")
$Revision = 0
$LastFingerprint = ""
$LastWrite = [DateTime]::MinValue
$HashCache = @{}

New-Item -ItemType Directory -Force -Path $StateRoot, $StatusRoot | Out-Null
foreach ($Name in $PhaseNames) {
    New-Item -ItemType Directory -Force -Path (Join-Path $StatusRoot $Name) | Out-Null
}
Remove-Item $StopFile -Force -ErrorAction SilentlyContinue
Set-Content -Path $PidFile -Value $PID -Encoding ascii

function Get-UtcIso {
    return [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
}

function Write-AtomicJson {
    param([Parameter(Mandatory = $true)][string]$Path,
          [Parameter(Mandatory = $true)]$Value)

    $Directory = Split-Path -Parent $Path
    New-Item -ItemType Directory -Force -Path $Directory | Out-Null
    $Temporary = Join-Path $Directory (".{0}.{1}.tmp" -f [IO.Path]::GetFileName($Path), [guid]::NewGuid().ToString("N"))
    $Json = $Value | ConvertTo-Json -Depth 20
    Set-Content -LiteralPath $Temporary -Value $Json -Encoding utf8
    if (Test-Path -LiteralPath $Path) {
        [IO.File]::Replace($Temporary, $Path, $null, $true)
    } else {
        [IO.File]::Move($Temporary, $Path)
    }
}

function Get-RelativePath {
    param([string]$Path)
    if (-not $Path) { return $null }
    $Resolved = [IO.Path]::GetFullPath($Path)
    $RootWithSlash = $ParentRoot.TrimEnd('\') + '\'
    if ($Resolved.StartsWith($RootWithSlash, [StringComparison]::OrdinalIgnoreCase)) {
        return $Resolved.Substring($RootWithSlash.Length).Replace('\', '/')
    }
    return $Resolved.Replace('\', '/')
}

function Get-CachedSha256 {
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $Item = Get-Item -LiteralPath $Path
    $Key = "$($Item.FullName)|$($Item.Length)|$($Item.LastWriteTimeUtc.Ticks)"
    if (-not $HashCache.ContainsKey($Key)) {
        $HashCache.Clear()
        $HashCache[$Key] = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    return $HashCache[$Key]
}

function New-Artifact {
    param([string]$Kind, [string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    return [ordered]@{
        kind = $Kind
        path = Get-RelativePath $Path
        sha256 = Get-CachedSha256 $Path
    }
}

function New-PhaseStatus {
    param(
        [string]$Component,
        [string]$DisplayName,
        [int]$Sequence,
        [string]$State,
        [int]$Progress,
        [string]$Message,
        [AllowNull()][string]$RunId,
        [string]$Source,
        [bool]$Connected,
        [string]$Mode,
        [AllowNull()][string]$Endpoint,
        [hashtable]$Counts,
        [array]$Artifacts,
        [AllowNull()][string]$NextEvent,
        [AllowNull()][string]$ErrorMessage = $null
    )
    return [ordered]@{
        schema_version = "ui.phase-status.v1"
        revision = $Revision
        component = $Component
        display_name = $DisplayName
        sequence = $Sequence
        state = $State
        progress_percent = $Progress
        message = $Message
        run_id = $RunId
        observed_at = Get-UtcIso
        started_at = $null
        finished_at = $null
        source = $Source
        connection = [ordered]@{ connected = $Connected; mode = $Mode; endpoint = $Endpoint }
        counts = $Counts
        artifacts = @($Artifacts | Where-Object { $null -ne $_ })
        next_expected_event = $NextEvent
        error = $ErrorMessage
    }
}

function Read-JsonSafe {
    param([string]$Path)
    try {
        if (Test-Path -LiteralPath $Path -PathType Leaf) {
            return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
        }
    } catch { }
    return $null
}

try {
    while (-not (Test-Path -LiteralPath $StopFile)) {
        $Revision++
        $ServiceReady = $false
        $ServiceStatus = $null
        $Job = $null
        try {
            $Ready = Invoke-RestMethod -Uri "http://127.0.0.1:8102/readyz" -TimeoutSec 2
            $ServiceReady = $Ready.status -eq "ready"
            $ServiceStatus = Invoke-RestMethod -Uri "http://127.0.0.1:8102/status" -TimeoutSec 2
            if ($ServiceStatus.last_run_id) {
                $Job = Invoke-RestMethod -Uri ("http://127.0.0.1:8102/internal/v1/jobs/{0}" -f $ServiceStatus.last_run_id) -TimeoutSec 2
            }
        } catch { }

        $RunId = if ($Job -and $Job.run_id) { [string]$Job.run_id } elseif ($ServiceStatus) { [string]$ServiceStatus.last_run_id } else { $null }
        $RunRoot = if ($RunId) { Join-Path $Laptop1Root ("runtime\artifacts\runs\{0}" -f $RunId) } else { $null }
        if (-not $RunRoot -or -not (Test-Path $RunRoot -PathType Container)) {
            $RunsRoot = Join-Path $Laptop1Root "runtime\artifacts\runs"
            $Latest = if (Test-Path $RunsRoot) { Get-ChildItem $RunsRoot -Directory -Filter "run_*" | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1 } else { $null }
            if ($Latest) { $RunRoot = $Latest.FullName; if (-not $RunId) { $RunId = $Latest.Name } }
        }

        $P1File = if ($RunRoot) { Join-Path $RunRoot "phase1\dataset.json" } else { $null }
        $P2File = if ($RunRoot) { Join-Path $RunRoot "phase2\phase2_enriched.json" } else { $null }
        $P2Manifest = if ($RunRoot) { Join-Path $RunRoot "phase2\manifest.json" } else { $null }
        $P3Manifest = if ($RunRoot) { Join-Path $RunRoot "phase3_ready\manifest.json" } else { $null }
        $P1Data = Read-JsonSafe $P1File
        $P2Data = Read-JsonSafe $P2File
        $P3Data = Read-JsonSafe $P3Manifest
        $JobState = if ($Job) { [string]$Job.status } elseif ($ServiceStatus) { [string]$ServiceStatus.last_run_status } else { $null }
        $JobError = if ($Job) { [string]$Job.error } else { $null }

        $P1Count = if ($P1Data -and $P1Data.incidents) { @($P1Data.incidents).Count } else { 0 }
        $P2Incidents = if ($P2Data -and $P2Data.incidents) { @($P2Data.incidents) } else { @() }
        $Actionable = @($P2Incidents | Where-Object { $_.actionability.decision -in @("ACTIONABLE", "PROVISIONAL") }).Count
        $NonActionable = @($P2Incidents | Where-Object { $_.actionability.decision -in @("NON_ACTIONABLE", "BENIGN") }).Count
        $Quarantined = @($P2Incidents | Where-Object { $_.actionability.decision -eq "QUARANTINED" }).Count
        $Phase3Count = if ($P3Data -and $null -ne $P3Data.payload_count) { [int]$P3Data.payload_count } else { 0 }
        $Failed = $JobState -eq "FAILED"

        if ($P1Data) {
            $Phase1 = New-PhaseStatus "phase1" "Phase 1 - Ingestion" 1 "SUCCEEDED" 100 "Canonical Phase 1 dataset is ready." $RunId "laptop1/artifacts" $true "local_artifact" $null @{ incidents = $P1Count } @((New-Artifact "phase1_dataset" $P1File)) "phase2.processing.started"
        } elseif ($JobState -eq "RUNNING") {
            $Phase1 = New-PhaseStatus "phase1" "Phase 1 - Ingestion" 1 "RUNNING" 60 "Phase 1 dataset was accepted and is being snapshotted." $RunId "laptop1/job-api" $true "loopback_http" "http://127.0.0.1:8102" @{} @() "phase1.dataset.ready"
        } else {
            $Phase1 = New-PhaseStatus "phase1" "Phase 1 - Ingestion" 1 "WAITING_FOR_INPUT" 0 "Waiting for Phase 1 telemetry processing." $RunId "laptop1/status-monitor" $ServiceReady "loopback_http" "http://127.0.0.1:8102" @{} @() "phase1.dataset.ready"
        }

        if ($Failed) {
            $Phase2 = New-PhaseStatus "phase2" "Phase 2 - Memory and Filtering" 2 "FAILED" 100 "Phase 2 processing failed." $RunId "laptop1/job-api" $true "loopback_http" "http://127.0.0.1:8102" @{} @() $null $JobError
        } elseif ($P2Data) {
            $Phase2 = New-PhaseStatus "phase2" "Phase 2 - Memory and Filtering" 2 "SUCCEEDED" 100 "Phase 2 results and actionability decisions are ready." $RunId "laptop1/artifacts" $true "local_artifact" $null @{ total = $P2Incidents.Count; actionable = $Actionable; non_actionable = $NonActionable; quarantined = $Quarantined } @((New-Artifact "phase2_output" $P2File), (New-Artifact "phase2_manifest" $P2Manifest)) "phase3.input.ready"
        } elseif ($JobState -eq "RUNNING" -and $P1Data) {
            $Phase2 = New-PhaseStatus "phase2" "Phase 2 - Memory and Filtering" 2 "RUNNING" 50 "Frozen Phase 2 is processing the dataset." $RunId "laptop1/job-api" $true "loopback_http" "http://127.0.0.1:8102" @{} @() "phase2.completed"
        } else {
            $Phase2 = New-PhaseStatus "phase2" "Phase 2 - Memory and Filtering" 2 "PENDING" 0 "Waiting for the Phase 1 contract." $RunId "laptop1/status-monitor" $ServiceReady "loopback_http" "http://127.0.0.1:8102" @{} @() "phase1.dataset.ready"
        }

        if ($P3Data) {
            $Phase3 = New-PhaseStatus "phase3" "Phase 3 - Debate Handoff" 3 "INPUT_READY" 100 "Validated Phase 3 input files are ready; the Phase 3 engine has not run yet." $RunId "laptop1/artifacts" $false "future_laptop2_adapter" $null @{ payloads = $Phase3Count } @((New-Artifact "phase3_manifest" $P3Manifest)) "phase3.processing.started"
        } else {
            $Phase3 = New-PhaseStatus "phase3" "Phase 3 - Debate Handoff" 3 "PENDING" 0 "Waiting for actionable Phase 2 output." $RunId "laptop1/status-monitor" $false "future_laptop2_adapter" $null @{} @() "phase3.input.ready"
        }

        $Phase4 = New-PhaseStatus "phase4" "Phase 4 - Shadow Sandbox" 4 "NOT_CONNECTED" 0 "Reserved for the Laptop 2 shadow-sandbox adapter." $RunId "tcp_aum/reservation" $false "future_adapter" $null @{} @() "phase4.connection.ready"
        $Rl = New-PhaseStatus "rl" "RL Engine" 5 "NOT_CONNECTED" 0 "Reserved for the RL matcher and learning-loop adapter." $RunId "tcp_aum/reservation" $false "future_adapter" $null @{} @() "rl.connection.ready"
        $BiArtifacts = @()
        if ($P2Data) { $BiArtifacts += New-Artifact "candidate_phase2_input" $P2File }
        $Bi = New-PhaseStatus "business_impact" "Business Impact Engine" 6 "NOT_CONNECTED" 0 "Mark 1 is independent; this slot exposes existing Phase 2 data for the future Mark 2 adapter." $RunId "tcp_aum/reservation" $false "future_adapter" $null @{ candidate_incidents = $P2Incidents.Count } $BiArtifacts "business_impact.connection.ready"
        $Hermes = New-PhaseStatus "hermes" "Hermes" 7 "NOT_CONNECTED" 0 "Hermes is intentionally outside the Laptop 1 critical path." $RunId "tcp_aum/reservation" $false "future_adapter" $null @{} @() "hermes.connection.ready"
        $Components = @($Phase1, $Phase2, $Phase3, $Phase4, $Rl, $Bi, $Hermes)

        $PipelineState = if ($Failed) { "FAILED" } elseif ($P3Data) { "LAPTOP1_READY" } elseif ($RunId) { "RUNNING" } else { "STARTING" }
        $PipelineProgress = if ($P3Data) { 100 } elseif ($P2Data) { 90 } elseif ($P1Data) { 50 } elseif ($ServiceReady) { 10 } else { 0 }
        $Pipeline = [ordered]@{
            schema_version = "ui.pipeline-status.v1"
            revision = $Revision
            scope = "auto-sre"
            state = $PipelineState
            progress_percent = $PipelineProgress
            run_id = $RunId
            observed_at = Get-UtcIso
            service_ready = $ServiceReady
            components = @($Components | ForEach-Object {
                [ordered]@{ component = $_.component; state = $_.state; path = "runtime/status_bar/$($_.component)/current.json" }
            })
        }

        $Comparable = [ordered]@{
            pipeline_state = $PipelineState; progress = $PipelineProgress; run_id = $RunId; ready = $ServiceReady
            component_states = @($Components | ForEach-Object { "$($_.component):$($_.state):$($_.progress_percent)" })
            counts = "$P1Count|$($P2Incidents.Count)|$Actionable|$NonActionable|$Quarantined|$Phase3Count"
            error = $JobError
        } | ConvertTo-Json -Compress -Depth 10
        $HeartbeatDue = ((Get-Date) - $LastWrite).TotalSeconds -ge $HeartbeatSeconds
        if ($Comparable -ne $LastFingerprint -or $HeartbeatDue) {
            foreach ($Component in $Components) {
                Write-AtomicJson (Join-Path $StatusRoot "$($Component.component)\current.json") $Component
            }
            Write-AtomicJson (Join-Path $StatusRoot "pipeline\current.json") $Pipeline
            $LastFingerprint = $Comparable
            $LastWrite = Get-Date
        }
        Start-Sleep -Milliseconds $PollMilliseconds
    }
    if ($Pipeline) {
        $Revision++
        $Pipeline.revision = $Revision
        $Pipeline.state = "STOPPED"
        $Pipeline.service_ready = $false
        $Pipeline.observed_at = Get-UtcIso
        Write-AtomicJson (Join-Path $StatusRoot "pipeline\current.json") $Pipeline
    }
} finally {
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Remove-Item $StopFile -Force -ErrorAction SilentlyContinue
}
