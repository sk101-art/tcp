<#
.SYNOPSIS
    Back up runtime/knowledge/rke.db and restore clean demo skill state (golden approved s1 skill).
#>
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DbPath = Join-Path $RepoRoot "runtime\knowledge\rke.db"
$BackupDir = Join-Path $RepoRoot "runtime\knowledge\backups"

if (-not (Test-Path $DbPath)) {
    Write-Host "[reset-demo-skills] rke.db not found at $DbPath; nothing to reset."
    exit 0
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$Stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupPath = Join-Path $BackupDir "rke_$Stamp.db"
Copy-Item -Path $DbPath -Destination $BackupPath -Force
Write-Host "[reset-demo-skills] Backed up rke.db -> $BackupPath"

$Py = Join-Path $RepoRoot "laptop1-codex-validation\.venv-phase1\Scripts\python.exe"
if (-not (Test-Path $Py)) {
    $Py = Join-Path $RepoRoot "laptop1\.venv-phase1\Scripts\python.exe"
}
if (-not (Test-Path $Py)) {
    $Py = "python"
}

$PyCode = @'
import json, sqlite3, sys
from datetime import datetime, timezone

db_path = sys.argv[1]
conn = sqlite3.connect(db_path)
conn.row_factory = sqlite3.Row
now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
with conn:
    conn.execute("DELETE FROM skill_uses WHERE outcome='FAILED' OR run_id IN (SELECT run_id FROM runs WHERE mode='test')")
    conn.execute("DELETE FROM runs WHERE mode='test'")

    sig = json.dumps({
        "service": "order-service",
        "service_kind": "java-service",
        "fault_family": "unresponsive",
        "symptoms": ["container_paused", "health_down", "high_latency", "probe_slow"],
    })
    proc = json.dumps([
        {"action": "recover_chaos", "target": "order-service", "evidence_id": None},
        {"action": "restart_service", "target": "order-service", "evidence_id": None},
    ])
    exp = json.dumps({"expected_status": "VERIFIED", "observed_mttr_s": 137.0})
    row = conn.execute("SELECT skill_id FROM skills WHERE skill_id='sk_15650c74f9ed'").fetchone()
    if row:
        conn.execute(
            """
            UPDATE skills
            SET status='approved', uses=0, successes=0, failures=0, alpha=1.0, beta=1.0,
                signature_json=?, problem_text=?, approved_at=?, approved_by='demo-reset'
            WHERE skill_id='sk_15650c74f9ed'
            """,
            (
                sig,
                "order-service (java-service, unresponsive) with symptoms container_paused, health_down, high_latency, probe_slow",
                now,
            ),
        )
    else:
        conn.execute(
            """
            INSERT INTO skills (
                skill_id, status, title, problem_text, signature_json, procedure_json,
                expected_outcome_json, source_run_id, created_at, approved_at, approved_by,
                uses, successes, failures, alpha, beta, impact_score
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                "sk_15650c74f9ed", "approved", "Restart unresponsive order-service",
                "order-service (java-service, unresponsive) with symptoms container_paused, health_down, high_latency, probe_slow",
                sig, proc, exp, "run-s1-02341d67", now, now, "demo-reset",
                0, 0, 0, 1.0, 1.0, 0.884,
            ),
        )
print("[reset-demo-skills] Restored approved golden s1 skill sk_15650c74f9ed (uses=0, alpha=1.0, beta=1.0)")
'@

$PyCode | & $Py - $DbPath
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
