# Integration Example: Result Consumer → Business Engine

This shows how to hook the Business Impact Engine into `scripts/laptop1_result_consumer.py`.

---

## Step 1: Add Import

In `laptop1_result_consumer.py`, add:

```python
from business_engine_client import post_incident_impact
```

---

## Step 2: Hook After Pipeline Completion

When the Result Consumer receives `pipeline.completed.v1` from NATS:

**Before (current):**
```python
if terminal_event.phase4_status == "COMPLETED":
    logger.info(f"[TERMINAL] Incident {correlation_id} completed.")
    state_store.mark_correlation_complete(correlation_id)
    # ... cleanup
```

**After (with Business Engine):**
```python
if terminal_event.phase4_status == "COMPLETED":
    logger.info(f"[TERMINAL] Incident {correlation_id} completed.")
    
    # ========== NEW: Trigger impact calculation ==========
    try:
        impact_result = post_incident_impact(
            incident_id=terminal_event.incident_id,
            correlation_id=correlation_id,
            fault_type=terminal_event.fault_type,
            severity=terminal_event.severity,
            service_type=terminal_event.service_type,
            degraded_count=terminal_event.degraded_containers,
            total_count=terminal_event.total_containers,
            incident_start_utc=terminal_event.incident_start_time.isoformat() + "Z",
            auto_sre_elapsed_minutes=(
                terminal_event.phase4_end_time - terminal_event.incident_start_time
            ).total_seconds() / 60,
            incident_context={
                "root_cause": terminal_event.root_cause,
                "resolution_action": terminal_event.phase4_action,
                "phase4_duration_seconds": terminal_event.phase4_duration_sec,
            },
        )
        
        if impact_result:
            logger.info(
                f"[IMPACT] Calculation {impact_result['calculation_id']} queued "
                f"for {terminal_event.incident_id}: "
                f"${impact_result['impact']['projected_savings_usd']:.2f} projected savings"
            )
            # Store calculation ID in incident metadata for UI retrieval
            state_store.store_incident_metadata(
                incident_id=terminal_event.incident_id,
                calculation_id=impact_result["calculation_id"],
            )
        else:
            logger.warning(
                f"[IMPACT] Business Engine did not process {terminal_event.incident_id} "
                "(non-fatal; incident completes regardless)"
            )
    except Exception as e:
        logger.error(f"[IMPACT] Unexpected error: {e} (non-fatal)")
    # ========== END NEW ==========
    
    state_store.mark_correlation_complete(correlation_id)
    # ... cleanup
```

---

## Step 3: Set Environment Variable (Required)

In your startup script (e.g., `START_AUTO_SRE_LAPTOP1.bat` or `.env`):

```bash
# Optional; defaults to http://127.0.0.1:8080
BUSINESS_ENGINE_URL=http://127.0.0.1:8080

# Optional; can set to false if you want to disable Business Engine calls without code change
BUSINESS_ENGINE_ENABLED=true

# Optional; timeout in seconds (default 5)
BUSINESS_ENGINE_TIMEOUT_SECONDS=5
```

---

## Step 4: Optional - Add UI Endpoint for Results

If you have a UI backend on Laptop1, add a passthrough endpoint:

```python
# In your HTTP/WebSocket server (e.g., FastAPI)

from business_engine_client import BusinessEngineClient

@app.get("/api/incidents/{incident_id}/impact")
async def get_incident_impact(incident_id: str):
    """Retrieve impact calculation from Business Engine."""
    client = BusinessEngineClient()
    impact = client.get_incident_impact(incident_id)
    
    if impact:
        return impact
    else:
        return {"status": "not_found", "incident_id": incident_id}
```

Then your UI fetches via:

```javascript
// Frontend
fetch(`/api/incidents/${incidentId}/impact`)
  .then(r => r.json())
  .then(data => {
    document.getElementById('savings').textContent = 
      `$${data.impact.projected_savings_usd.toLocaleString()}`;
    document.getElementById('confidence').textContent = 
      `${data.confidence.level} (${data.confidence.score})`;
  });
```

---

## Step 5: Database Storage (Optional)

If you want to locally cache impact results in Laptop1's SQLite:

```python
# In incident_state.db, add table:

CREATE TABLE incident_impacts (
    incident_id TEXT PRIMARY KEY,
    calculation_id TEXT NOT NULL,
    projected_savings_usd REAL,
    confidence_score REAL,
    confidence_level TEXT,
    service_type TEXT,
    burn_rate_per_minute REAL,
    calculated_at TEXT,
    fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
);

# Then in Result Consumer:

if impact_result:
    db.execute("""
        INSERT OR REPLACE INTO incident_impacts
        (incident_id, calculation_id, projected_savings_usd, confidence_score, 
         confidence_level, service_type, burn_rate_per_minute, calculated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        terminal_event.incident_id,
        impact_result["calculation_id"],
        impact_result["impact"]["projected_savings_usd"],
        impact_result["confidence"]["score"],
        impact_result["confidence"]["level"],
        impact_result["service_type"],
        impact_result["burn_rate_per_minute"],
        impact_result["audit"]["calculation_timestamp_utc"],
    ))
    db.commit()
```

---

## Full Flow Diagram

```
Laptop1 Result Consumer receives pipeline.completed.v1
         ↓
    Extract incident data
    (fault_type, severity, service_type, etc.)
         ↓
    Call post_incident_impact(...)
         ↓
    ╔═══════════════════════════════════════════╗
    ║   Business Engine (separate service)      ║
    ║   - Looks up org profile                  ║
    ║   - Calculates burn rates                 ║
    ║   - Generates impact summary              ║
    ║   - Stores in SQLite                      ║
    ╚═══════════════════════════════════════════╝
         ↓
    Return calculation_id + impact summary
         ↓
    Log: "$91K saved in 6 min vs 12 min manual"
         ↓
    Store calculation_id in incident metadata
         ↓
    Mark correlation COMPLETE
         ↓
    UI queries /api/incidents/{id}/impact
    and displays dashboard card
```

---

## Testing

Before deploying, test locally:

```powershell
# 1. Start Business Engine (separate terminal)
cd path/to/business-engine
python business_engine/server.py

# 2. Configure business profile (one-time)
curl -X PUT http://127.0.0.1:8080/api/v1/business-profile \
  -H "Content-Type: application/json" \
  -d @profile.json

# 3. Test impact calculation
curl -X POST http://127.0.0.1:8080/api/v1/impact/calculate \
  -H "Content-Type: application/json" \
  -d '{
    "incident_id": "test_incident_001",
    "correlation_id": "test_corr_001",
    "fault_type": "payment_gateway_timeout",
    "severity": "HIGH",
    "service_type": "PAYMENT",
    "degraded_count": 45,
    "total_count": 250,
    "incident_start_utc": "2026-09-05T10:15:00Z",
    "calculation_time_utc": "2026-09-05T10:27:00Z",
    "auto_sre_elapsed_minutes": 6,
    "incident_context": {
      "root_cause": "pool_exhaustion",
      "resolution_action": "increased_pool_size",
      "phase4_duration_seconds": 45
    }
  }'

# Expected response:
# {
#   "calculation_id": "calc_...",
#   "impact": {
#     "projected_savings_usd": 91290.00,
#     ...
#   }
# }

# 4. Retrieve result
curl http://127.0.0.1:8080/api/v1/incidents/test_incident_001/impact/latest
```

---

## Non-Blocking Safety

The `business_engine_client.py` is designed to **never crash** Laptop1:

- ✅ If Business Engine is down → logs warning, continues
- ✅ If request times out → logs warning, continues
- ✅ If response is malformed → logs warning, continues
- ✅ If environment variable is unset → defaults to localhost
- ✅ If `BUSINESS_ENGINE_ENABLED=false` → silently skips (no calls made)

This means you can:
- Deploy Laptop1 today without Business Engine
- Deploy Business Engine later (on same or different machine)
- Add it to `START_AUTO_SRE_LAPTOP1.bat` when ready
- Disable it temporarily with one env var

---

## Pro Tip: Manual MTTR Override

If your ops team wants to override the calculated MTTR, add to Result Consumer:

```python
manual_mttr_minutes = terminal_event.metadata.get("manual_mttr_override")

impact_result = post_incident_impact(
    # ... other fields ...
    auto_sre_elapsed_minutes=auto_sre_elapsed_minutes,
    incident_context={
        # ...
        "manual_mttr_override_minutes": manual_mttr_minutes,
    },
)
```

Then Business Engine will use this instead of its policy-based default.

