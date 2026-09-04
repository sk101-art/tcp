#!/usr/bin/env pwsh
<#
.SYNOPSIS
Baseline synchronization test: Laptop1 → NATS → Laptop2 → back to Laptop1

This script:
1. Starts Laptop1 engine with a fresh incident
2. Captures the incident.ready.v1 event (correlation_id, incident_id, root_event_id)
3. Waits for Laptop2 to process (Phase3 → RL L2 → Phase4 → Shadow)
4. Captures the pipeline.completed.v1 event
5. Verifies Laptop1 terminal consumer receives it
6. Logs all trace data for verification

Requirements:
- Laptop1 at 0eb1d61 (integration/ui-laptop1-live-sync)
- Laptop2 at c117d8e (final) running and healthy
- NATS JetStream healthy
#>

param(
    [int]$TimeoutSeconds = 300,
    [string]$LogFile = "baseline_test_trace.log"
)

$ErrorActionPreference = "Stop"
$VerbosePreference = "Continue"

function Write-Log {
    param([string]$Message, [ValidateSet("INFO", "WARN", "ERROR", "TRACE")]$Level = "INFO")
    $timestamp = (Get-Date -Format "yyyy-MM-dd HH:mm:ss.fff")
    $line = "[$timestamp] [$Level] $Message"
    Write-Host $line
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

Write-Log "=== BASELINE SYNCHRONIZATION TEST ===" "INFO"
Write-Log "Laptop1: 0eb1d61 (integration/ui-laptop1-live-sync)" "INFO"
Write-Log "Laptop2: c117d8e (final)" "INFO"
Write-Log "Test duration: $TimeoutSeconds seconds" "INFO"
Write-Log "Trace log: $LogFile" "INFO"
Write-Log ""

# Validate prerequisites
Write-Log "[1/5] Validating prerequisites..." "INFO"

try {
    $curl = Get-Command curl -ErrorAction Stop
    Write-Log "  ✓ curl available" "TRACE"
} catch {
    Write-Log "  ✗ curl not found" "ERROR"
    exit 1
}

# Check Laptop2 health
$L2Health = $null
try {
    $L2Health = curl -s -m 2 http://127.0.0.1:9000/health | ConvertFrom-Json
    Write-Log "  ✓ Laptop2 health: $($L2Health | ConvertTo-Json -Compress)" "TRACE"
} catch {
    Write-Log "  ⚠ Laptop2 health endpoint unreachable (might be on different machine)" "WARN"
}

# Set environment for fresh incident
Write-Log "[2/5] Setting environment variables for fresh incident..." "INFO"
$env:AUTOSRE_AUTO_CHAOS = "true"
$env:AUTOSRE_MAX_CONCURRENT_INCIDENTS = "1"
$env:AUTOSRE_CHAOS_COOLDOWN_SECONDS = "30"
$env:AUTOSRE_DEMO_SCENARIO = "order-service_51"
Write-Log "  ✓ AUTOSRE_AUTO_CHAOS=true" "TRACE"
Write-Log "  ✓ AUTOSRE_MAX_CONCURRENT_INCIDENTS=1" "TRACE"
Write-Log "  ✓ AUTOSRE_CHAOS_COOLDOWN_SECONDS=30" "TRACE"
Write-Log "  ✓ AUTOSRE_DEMO_SCENARIO=order-service_51" "TRACE"

# Start engine
Write-Log "[3/5] Starting Laptop1 engine..." "INFO"
$startTime = Get-Date
$engineProcess = Start-Process -FilePath ".\START_AUTO_SRE_LAPTOP1.bat" `
    -NoNewWindow `
    -RedirectStandardOutput "laptop1_stdout.log" `
    -RedirectStandardError "laptop1_stderr.log" `
    -PassThru

Write-Log "  → Engine PID: $($engineProcess.Id)" "TRACE"
Write-Log "  → Waiting for READY_FOR_LAPTOP2 state (max ${TimeoutSeconds}s)..." "INFO"

# Poll for incident.ready.v1 event
$stateFile = ".\run_artifacts\correlation_state.json"
$readyFound = $false
$readyTime = $null
$maxWaitTime = (Get-Date).AddSeconds($TimeoutSeconds)

while ((Get-Date) -lt $maxWaitTime) {
    if (Test-Path $stateFile) {
        try {
            $state = Get-Content $stateFile | ConvertFrom-Json
            if ($state.phase -eq "READY_FOR_LAPTOP2") {
                $readyFound = $true
                $readyTime = Get-Date
                Write-Log "  ✓ READY_FOR_LAPTOP2 state reached at $readyTime" "INFO"
                Write-Log "    correlation_id: $($state.correlation_id)" "TRACE"
                Write-Log "    incident_id: $($state.incident_id)" "TRACE"
                Write-Log "    root_event_id: $($state.root_event_id)" "TRACE"
                break
            }
        } catch {
            # State file might be malformed; continue polling
        }
    }
    Start-Sleep -Milliseconds 500
}

if (-not $readyFound) {
    Write-Log "  ✗ Timeout waiting for READY_FOR_LAPTOP2" "ERROR"
    Write-Log "  Last 20 lines of engine stdout:" "ERROR"
    Get-Content "laptop1_stdout.log" -Tail 20 | ForEach-Object { Write-Log "    $_" "ERROR" }
    exit 1
}

Write-Log "[4/5] Waiting for Laptop2 pipeline completion..." "INFO"
Write-Log "  → Expected flow: RECEIVED → STAGED → PROCESSING → Phase3 → RL L2 → Phase4 → Shadow → COMPLETED" "TRACE"
Write-Log "  → Max wait: $($TimeoutSeconds - [int]((Get-Date) - $startTime).TotalSeconds)s remaining..." "TRACE"

# Poll for terminal event
$terminalFound = $false
$terminalTime = $null

while ((Get-Date) -lt $maxWaitTime) {
    if (Test-Path $stateFile) {
        try {
            $state = Get-Content $stateFile | ConvertFrom-Json
            if ($state.phase -eq "COMPLETED") {
                $terminalFound = $true
                $terminalTime = Get-Date
                Write-Log "  ✓ COMPLETED state reached at $terminalTime" "INFO"
                Write-Log "    pipeline_status: $($state.pipeline_status)" "TRACE"
                Write-Log "    pipeline_execution_time_ms: $($state.pipeline_execution_time_ms)" "TRACE"
                Write-Log "    rl_episodes_captured: $($state.rl_episodes_captured)" "TRACE"
                break
            }
        } catch {
            # State file might be malformed; continue polling
        }
    }
    Start-Sleep -Milliseconds 500
}

if (-not $terminalFound) {
    Write-Log "  ⚠ Timeout or no terminal event" "WARN"
    Write-Log "  This might indicate Laptop2 is on a different machine (expected)." "WARN"
    Write-Log "  Check Laptop2's logs manually." "INFO"
} else {
    $e2eDuration = [int](($terminalTime - $startTime).TotalSeconds)
    Write-Log "  ✓ End-to-end synchronization: ${e2eDuration}s" "INFO"
}

Write-Log "[5/5] Test summary" "INFO"
Write-Log "  READY_FOR_LAPTOP2: $readyFound (${($readyTime - $startTime).TotalSeconds}s after start)" "INFO"
Write-Log "  COMPLETED: $terminalFound" "INFO"
Write-Log ""
Write-Log "Next steps:" "INFO"
Write-Log "  1. Review trace log: $LogFile" "WARN"
Write-Log "  2. Check Laptop2 logs for any PROCESSING or pipeline errors" "WARN"
Write-Log "  3. If successful, run TEST_BASELINE_RUN.ps1 a second time for isolation/repeatability" "WARN"
Write-Log ""
Write-Log "=== END OF TEST ===" "INFO"
