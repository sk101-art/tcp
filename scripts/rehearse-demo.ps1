param(
    [int]$Iterations = 1,
    [string]$BaseUrl = "http://127.0.0.1:3001",
    [int]$ScenarioTimeoutSeconds = 240
)

$ErrorActionPreference = "Stop"
$Results = @()

function Invoke-ScenarioRun {
    param([string]$ScenarioId, [bool]$ExpectApprove)

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $startResp = Invoke-RestMethod -Uri "$BaseUrl/api/scenarios/$ScenarioId/run" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 15
    $runId = $startResp.run_id
    if (-not $runId) { throw "Scenario $ScenarioId did not return run_id" }

    $deadline = (Get-Date).AddSeconds($ScenarioTimeoutSeconds)
    $action = $null
    while ((Get-Date) -lt $deadline) {
        $cur = Invoke-RestMethod -Uri "$BaseUrl/api/runs/current" -TimeoutSec 10
        if ($cur.state -eq "FAILED") {
            throw "Scenario $ScenarioId ($runId) failed on backend"
        }
        if ($cur.latest_action -and $cur.latest_action.decision) {
            $action = $cur.latest_action
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $action) {
        throw "Timed out waiting for policy decision on $ScenarioId ($runId)"
    }

    $dec = $action.decision
    $decision = [string]$dec.decision
    $conf = [string]$dec.confidence
    $mttr = "N/A"

    if ($ExpectApprove) {
        if ($decision -ne "NEEDS_APPROVAL") {
            throw "Expected NEEDS_APPROVAL for $ScenarioId, got $decision"
        }
        $appResp = Invoke-RestMethod -Uri "$BaseUrl/api/actions/$($dec.action_id)/approve" -Method Post -ContentType "application/json" -Body '{"operator":"rehearse-demo"}' -TimeoutSec 120
        $rec = $appResp.action.recovery
        if (-not $rec -or $rec.status -ne "VERIFIED") {
            $recStatus = if ($rec) { $rec.status } else { "MISSING" }
            throw "Expected VERIFIED recovery for $ScenarioId, got $recStatus"
        }
        $mttr = "$($rec.mttr_seconds)s"
        $decision = "$decision -> $($rec.status)"
    } else {
        if ($decision -ne "BLOCKED") {
            throw "Expected BLOCKED for $ScenarioId, got $decision"
        }
        $hasVeto = ($dec.reasons | Where-Object { $_ -match "^VETO:" }).Count -gt 0
        if (-not $hasVeto) {
            throw "Expected VETO reason for $ScenarioId, got: $($dec.reasons -join '; ')"
        }
    }

    $duration = "$([math]::Round($sw.Elapsed.TotalSeconds, 1))s"
    return [PSCustomObject]@{
        Scenario   = $ScenarioId
        Decision   = $decision
        Confidence = $conf
        MTTR       = $mttr
        Duration   = $duration
    }
}

for ($iter = 1; $iter -le $Iterations; $iter++) {
    Write-Host "`n=== Rehearsal Iteration $iter/$Iterations ===" -ForegroundColor Cyan
    Invoke-RestMethod -Uri "$BaseUrl/api/demo/reset" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 15 | Out-Null

    $r1 = Invoke-ScenarioRun -ScenarioId "s1" -ExpectApprove $true
    $Results += $r1
    Invoke-RestMethod -Uri "$BaseUrl/api/demo/reset" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 15 | Out-Null

    $r2 = Invoke-ScenarioRun -ScenarioId "s2" -ExpectApprove $true
    $Results += $r2
    Invoke-RestMethod -Uri "$BaseUrl/api/demo/reset" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 15 | Out-Null

    $r3 = Invoke-ScenarioRun -ScenarioId "s3" -ExpectApprove $false
    $Results += $r3
    Invoke-RestMethod -Uri "$BaseUrl/api/demo/reset" -Method Post -ContentType "application/json" -Body "{}" -TimeoutSec 15 | Out-Null
}

Write-Host "`n=== Rehearsal Summary ===" -ForegroundColor Green
$Results | Format-Table -AutoSize
exit 0
