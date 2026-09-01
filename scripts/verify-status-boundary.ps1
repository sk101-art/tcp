param([switch]$ContractsOnly)

$ErrorActionPreference = "Stop"
$ParentRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ContractRoot = Join-Path $ParentRoot "shared\contracts"
$StatusRoot = Join-Path $ParentRoot "runtime\status_bar"
$ExpectedComponents = @("phase1", "phase2", "phase3", "phase4", "rl", "business_impact", "hermes")
$AllowedStates = @("NOT_CONNECTED", "PENDING", "STARTING", "RUNNING", "SUCCEEDED", "FAILED", "WAITING_FOR_INPUT", "INPUT_READY", "SKIPPED", "STOPPED")

foreach ($Contract in @("ui_phase_status_v1.schema.json", "ui_pipeline_status_v1.schema.json")) {
    $Path = Join-Path $ContractRoot $Contract
    if (-not (Test-Path $Path -PathType Leaf)) { throw "Missing contract: $Path" }
    $Parsed = Get-Content $Path -Raw | ConvertFrom-Json
    if (-not $Parsed.'$schema' -or -not $Parsed.title) { throw "Invalid JSON Schema document: $Path" }
}

if (-not $ContractsOnly) {
    foreach ($Component in $ExpectedComponents) {
        $Path = Join-Path $StatusRoot "$Component\current.json"
        if (-not (Test-Path $Path -PathType Leaf)) { throw "Missing status projection: $Path" }
        $Status = Get-Content $Path -Raw | ConvertFrom-Json
        foreach ($Field in @("schema_version", "revision", "component", "state", "progress_percent", "observed_at", "connection", "counts", "artifacts")) {
            if ($null -eq $Status.$Field) { throw "$Path is missing required field '$Field'" }
        }
        if ($Status.schema_version -ne "ui.phase-status.v1") { throw "$Path has the wrong schema_version" }
        if ($Status.component -ne $Component) { throw "$Path identifies component '$($Status.component)'" }
        if ($Status.state -notin $AllowedStates) { throw "$Path has invalid state '$($Status.state)'" }
        if ([int]$Status.progress_percent -lt 0 -or [int]$Status.progress_percent -gt 100) { throw "$Path has invalid progress" }
    }
    $PipelinePath = Join-Path $StatusRoot "pipeline\current.json"
    $Pipeline = Get-Content $PipelinePath -Raw | ConvertFrom-Json
    if ($Pipeline.schema_version -ne "ui.pipeline-status.v1") { throw "$PipelinePath has the wrong schema_version" }
    if (@($Pipeline.components).Count -ne $ExpectedComponents.Count) { throw "$PipelinePath does not reference every component" }
}

Write-Host "[+] UI status boundary verification passed." -ForegroundColor Green
exit 0
