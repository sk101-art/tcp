# Business Impact Engine Integration for Auto-SRE

**Status:** Design Specification  
**Target:** Laptop2 Phase4 (Shadow/Execution) → Post-Incident Impact Calculation  
**Decoupling:** Business Engine runs standalone; Auto-SRE queries via REST  
**User Role:** Business profile owner (one-time setup, optional overrides)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│  Auto-SRE Incident Flow (Laptop1 → Laptop2)                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Phase1 (Observation) → Phase2 (Analysis) → Phase3 (Debate)     │
│         ↓                ↓                   ↓                   │
│  [Laptop1]           [Laptop1]           [Laptop2 Phase3]       │
│                                                                   │
│  RL L2 Advisory → Phase4 (Shadow/Execution)                     │
│         ↓              ↓                                         │
│  [Laptop1 RL]     [Laptop2 Phase4]                              │
│                         │                                        │
│                         ├→ IMPACT CALCULATION TRIGGER ◄─────┐   │
│                         │  (incident.id, fault, severity,    │   │
│                         │   degraded_count, mttr_actual)     │   │
│                         │                                     │   │
│                         ↓                                     │   │
│              ╔═══════════════════════════════╗                │   │
│              ║ BUSINESS IMPACT ENGINE         ║                │   │
│              ║ (Standalone HTTP Service)      ║                │   │
│              ║                                ║                │   │
│              ║ GET /api/v1/business-profile   ║ ◄──────────────┘   │
│              ║ POST /api/v1/impact/calculate  ║ (requires         │
│              ║ GET /api/v1/incidents/{}/...  ║  profile)         │
│              ║                                ║                   │
│              ║ SQLite: calculations, audit    ║                   │
│              ╚═══════════════════════════════╝                    │
│                         ↑                                        │
│                         │ Result retrieval                       │
│                         │ (for UI display)                       │
│                         │                                        │
│              [UI Gateway / Results Consumer]                     │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

---

## Three Integration Points

### **Point 1: User Setup (One-Time)**

**Location:** Web UI or CLI tool  
**Flow:**

```
User inputs:
├─ Organization profile
│  ├─ Currency, monthly_infrastructure_cost
│  ├─ Container count, SRE hourly rate
│  ├─ Active incident engineers (staffing baseline)
│  └─ Service type (PAYMENT, ORDER, AUTH, API_GATEWAY, etc.)
│
├─ Service-specific metrics (e.g., for PAYMENT service)
│  ├─ Avg transaction value
│  ├─ Transactions/minute during normal operation
│  └─ Typical payment success rate (baseline)
│
└─ Incident Response Profile
   ├─ Default MTTR by service (e.g., payment=12min, auth=5min)
   ├─ Policy for manual vs auto-SRE time attribution
   └─ Confidence thresholds for impact reporting

↓

PUT /api/v1/business-profile
Content-Type: application/json
{
  "organization_name": "Acme Corp",
  "currency": "USD",
  "monthly_infrastructure_cost": 50000,
  "container_count": 250,
  "sre_hourly_rate": 150,
  "active_incident_engineers": 2,
  "services": [
    {
      "service_type": "PAYMENT",
      "transaction_value_usd": 125,
      "transactions_per_minute": 2000,
      "success_rate_baseline": 0.99,
      "default_mttr_minutes": 12
    },
    {
      "service_type": "AUTH",
      "sessions_per_minute": 5000,
      "value_per_session_usd": 2,
      "default_mttr_minutes": 5
    }
  ],
  "confidence_settings": {
    "min_fields_for_high_confidence": 8,
    "penalty_missing_sre_elapsed": -0.10,
    "penalty_mttr_fallback": -0.15
  }
}

↓ Response:
{
  "status": "profile_stored",
  "profile_id": "org_acme_20260905",
  "created_at": "2026-09-05T10:30:00Z",
  "validation": {
    "services_configured": 3,
    "required_fields_present": true,
    "ready_for_calculation": true
  }
}
```

**Storage:** `data/business_impact.db` → `business_profile` table

---

### **Point 2: Post-Incident Impact Calculation (Automatic)**

**Location:** Laptop2 Phase4 (Shadow/Execution closure)  
**Trigger:** After incident resolution actions are applied; before cleanup

**Flow:**

```
Phase4 closure event:
├─ incident_id: "incident_2026090500034"
├─ correlation_id: "corr_20260905_0001"
├─ fault_type: "payment_gateway_timeout"
├─ severity: "HIGH"
├─ service_type: "PAYMENT"
├─ degraded_container_count: 45
├─ total_container_count: 250
├─ incident_start_time: 2026-09-05T10:15:00Z
├─ incident_end_time: 2026-09-05T10:27:00Z (12 minutes)
├─ auto_sre_elapsed_minutes: 6 (auto-SRE time to resolve)
├─ manual_mttr_override: null (or 12 if ops provides one)
└─ pipeline_status: "COMPLETED"

↓ Auto-SRE Phase4 (or Result Consumer on Laptop1):

POST /api/v1/impact/calculate
Content-Type: application/json
{
  "incident_id": "incident_2026090500034",
  "correlation_id": "corr_20260905_0001",
  "fault_type": "payment_gateway_timeout",
  "severity": "HIGH",
  "service_type": "PAYMENT",
  "degraded_count": 45,
  "total_count": 250,
  "incident_start_utc": "2026-09-05T10:15:00Z",
  "calculation_time_utc": "2026-09-05T10:27:00Z",
  "auto_sre_elapsed_minutes": 6,
  "manual_mttr_override_minutes": null,
  "incident_context": {
    "root_cause": "payment_gateway_connection_pool_exhaustion",
    "resolution_action": "increased_pool_size_20_to_50",
    "phase4_duration_seconds": 45
  }
}

↓ Business Engine calculates:

1. Revenue Loss (payment service):
   - Failed transaction rate = (45 degraded / 250 total) × (1 - recovery_rate)
   - Failed transactions = 2000 tx/min × 12 min × degradation_factor
   - Loss = failed_transactions × $125 per transaction
   - = ~$180,000 estimated loss over 12 minutes

2. Infrastructure Waste:
   - Cost/min = $50,000 / 43,200 = $1.16/min
   - Waste = $1.16/min × (45/250 degradation) = $0.21/min
   - Over 12 min = ~$2,520

3. Triage Overhead:
   - Cost = ($150/hr / 60 min) × 2 engineers × 12 min
   - = $2.50 × 2 × 12 = $60

4. Impact Summary:
   - Total burn_rate = $180,000/12min + $2,520/12min + $60/12min
   - = $15,000/min + $210/min + $5/min = $15,215/min
   - Estimated loss (manual 12min) = $182,580
   - Projected loss (auto-SRE 6min) = $91,290
   - **Projected savings** = $91,290 ✓

↓ Response (deterministic):

{
  "calculation_id": "calc_20260905_0034",
  "incident_id": "incident_2026090500034",
  "correlation_id": "corr_20260905_0001",
  "status": "CALCULATED",
  "burn_rate": {
    "revenue_loss_per_minute": 15000.00,
    "infrastructure_waste_per_minute": 210.00,
    "triage_overhead_per_minute": 5.00,
    "total_per_minute": 15215.00
  },
  "impact": {
    "estimated_manual_loss_usd": 182580.00,
    "projected_automated_loss_usd": 91290.00,
    "projected_savings_usd": 91290.00,
    "savings_percentage": 50.0
  },
  "confidence": {
    "score": 0.92,
    "level": "HIGH",
    "assumptions": [
      "mttr_source: default_policy_match (PAYMENT × HIGH)",
      "recovery_rate: 0.15 (service default)",
      "sre_rate: 150.00/hr (org profile)",
      "container_impact: direct_linear (45/250)"
    ]
  },
  "audit": {
    "schema_version": "auto-sre.business-impact.v1.0.0",
    "policy_version": "deterministic_impact_policy_v1.0.0",
    "input_fingerprint_sha256": "a1b2c3d4...",
    "calculation_timestamp_utc": "2026-09-05T10:27:15Z",
    "is_deterministic": true,
    "signed_status": "PROJECTED"
  }
}

↓ Storage:

INSERT INTO calculations (
  incident_id, correlation_id, calculation_id,
  burn_rate_json, impact_json, confidence_json,
  input_fingerprint, calculation_timestamp_utc
) VALUES (...)

✓ Result available for:
  - Laptop1 Result Consumer (stored for incident closure)
  - UI Gateway (retrieved for display)
  - Business review/analytics
```

---

### **Point 3: Results Display (UI Retrieval)**

**Location:** UI Gateway / Dashboard  
**Queries:**

```
GET /api/v1/incidents/{incident_id}/impact/latest

Response:
{
  "incident_id": "incident_2026090500034",
  "calculation_id": "calc_20260905_0034",
  "service_type": "PAYMENT",
  "fault_type": "payment_gateway_timeout",
  "severity": "HIGH",
  "duration_minutes": 12,
  "auto_sre_elapsed_minutes": 6,
  "impact": {
    "estimated_manual_loss_usd": 182580.00,
    "projected_automated_loss_usd": 91290.00,
    "projected_savings_usd": 91290.00,
    "savings_percentage": 50.0
  },
  "confidence": {
    "score": 0.92,
    "level": "HIGH"
  },
  "burn_rate_per_minute": 15215.00,
  "calculated_at": "2026-09-05T10:27:15Z"
}

OR (for batch display):

GET /api/v1/incidents?limit=10&sort_by=projected_savings

Response: [ { array of incidents with impact summary } ]
```

---

## Integration Points for Auto-SRE

### **Laptop1 (Result Consumer Layer)**

**File:** `scripts/laptop1_result_consumer.py`

**Add after Phase4 completion is detected:**

```python
# After pipeline.completed.v1 event received and validated
if event.phase4_status == "COMPLETED":
    impact_payload = {
        "incident_id": event.incident_id,
        "correlation_id": event.correlation_id,
        "fault_type": event.fault_type,
        "severity": event.severity,
        "service_type": event.service_type,
        "degraded_count": event.degraded_containers,
        "total_count": event.total_containers,
        "incident_start_utc": event.incident_start_time,
        "calculation_time_utc": datetime.utcnow().isoformat() + "Z",
        "auto_sre_elapsed_minutes": event.rl_l2_elapsed_minutes,
        "incident_context": {
            "root_cause": event.root_cause,
            "resolution_action": event.phase4_action,
            "phase4_duration_seconds": event.phase4_duration_sec
        }
    }
    
    # POST to Business Engine (async, non-blocking)
    try:
        response = requests.post(
            f"{os.getenv('BUSINESS_ENGINE_URL', 'http://127.0.0.1:8080')}/api/v1/impact/calculate",
            json=impact_payload,
            timeout=5
        )
        if response.status_code == 200:
            logger.info(f"Impact calculation triggered for {event.incident_id}")
            # Store calculation_id in incident state for UI retrieval
            state.calculation_id = response.json()["calculation_id"]
        else:
            logger.warning(f"Business Engine calculation failed: {response.status_code}")
    except Exception as e:
        logger.warning(f"Could not reach Business Engine: {e}")
        # Non-fatal; incident still completes
```

### **Laptop2 Phase4 (Alternative Entry Point)**

If you want Phase4 to directly call Business Engine instead of Laptop1:

**File:** `phase4/impact_notifier.py` (new)

```python
# Phase4 closure → Impact Calculation

async def notify_business_engine_phase4_complete(phase4_result):
    """
    Called after Phase4 (Shadow/Execution) completes.
    Non-blocking; errors logged but don't fail phase4.
    """
    engine_url = os.getenv("BUSINESS_ENGINE_URL", "http://127.0.0.1:8080")
    payload = {
        "incident_id": phase4_result.incident_id,
        "correlation_id": phase4_result.correlation_id,
        "fault_type": phase4_result.fault_type,
        "severity": phase4_result.severity,
        "service_type": phase4_result.service_type,
        "degraded_count": phase4_result.degraded_count,
        "total_count": phase4_result.total_count,
        "incident_start_utc": phase4_result.start_time.isoformat() + "Z",
        "calculation_time_utc": datetime.utcnow().isoformat() + "Z",
        "auto_sre_elapsed_minutes": (datetime.utcnow() - phase4_result.start_time).total_seconds() / 60,
        "incident_context": {
            "root_cause": phase4_result.root_cause,
            "resolution_action": phase4_result.action_taken,
            "phase4_duration_seconds": phase4_result.duration_seconds
        }
    }
    
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(f"{engine_url}/api/v1/impact/calculate", json=payload, timeout=5.0)
            resp.raise_for_status()
            logger.info(f"Impact calculation queued: {resp.json()['calculation_id']}")
    except Exception as e:
        logger.warning(f"Business Engine notification failed (non-fatal): {e}")
```

---

## Environment Configuration

**Laptop1 (.env or SET):**

```bash
BUSINESS_ENGINE_URL=http://127.0.0.1:8080
# If Business Engine is on Laptop2:
# BUSINESS_ENGINE_URL=http://172.51.154.254:8080  # (Laptop2's IP)
```

**Laptop2 (run.ps1):**

```powershell
$BusinessEngineProcess = Start-Process -FilePath "python.exe" `
    -ArgumentList "business_engine/server.py" `
    -WorkingDirectory $BusinessEngineRoot `
    -EnvironmentVariables @{
        "BUSINESS_ENGINE_BIND_HOST" = "127.0.0.1"
        "BUSINESS_ENGINE_BIND_PORT" = "8080"
        "BUSINESS_ENGINE_DB_PATH" = "data/business_impact.db"
    }
```

---

## Why This Is Game-Changing Yet Simple

| Aspect | Why It Works |
|--------|-------------|
| **Decoupled** | Business Engine is **independent**; Auto-SRE never depends on it. If it's down, incidents still resolve. |
| **Low Data** | Only needs: incident basics + 6 org-level configs (one-time). No historical data mining. |
| **Immediately Useful** | First incident gives you **immediate ROI**: "$91K saved in 6 minutes of auto-SRE vs 12 manual." |
| **User-Driven** | User configures once → engine calculates deterministically. No black-box ML or guessing. |
| **Audit Trail** | Every calculation fingerprinted, versioned, logged → deterministic reproducibility. |
| **UI-Ready** | Calculation IDs feed directly to UI; no complex joins or state management. |
| **Extensible** | Manual MTTR overrides, confidence thresholds, new services → all via simple config updates. |

---

## Next Steps

1. **Deploy Business Engine** (standalone on Laptop2 or shared server)
2. **User Setup** → Run Business Profile configuration (one-time)
3. **Enable in Laptop1 Result Consumer** → Add impact calculation call
4. **UI Integration** → Dashboard queries `/api/v1/incidents/{id}/impact/latest`
5. **Optional:** Batch analytics → Query `/api/v1/incidents?sort_by=projected_savings`

---

## Example Dashboard Card (UI)

```
┌─────────────────────────────────────────────────────────┐
│ Incident: payment_gateway_timeout (HIGH)                │
│ Service: PAYMENT | Duration: 12 minutes                 │
├─────────────────────────────────────────────────────────┤
│                                                          │
│  💰 Financial Impact (Calculated)                       │
│  ─────────────────────────────────────────────────────  │
│  Estimated Loss (Manual response):  $182,580            │
│  Projected Loss (Auto-SRE):         $ 91,290            │
│  ✓ Projected Savings:               $ 91,290 (50%)      │
│                                                          │
│  📊 Breakdown                                            │
│  Revenue Loss:      $180,000/min × 12 min = $2.16M*    │
│  Infrastructure:    $0.21/min × 12 min = $2,520         │
│  Triage Overhead:   $5/min × 12 min = $60               │
│                                                          │
│  🎯 Confidence: HIGH (92%)                              │
│  ⏱️  Auto-SRE Time: 6 minutes                            │
│  📋 Calculation ID: calc_20260905_0034                  │
│                                                          │
│  [View Full Audit] [Override MTTR] [Export Report]      │
└─────────────────────────────────────────────────────────┘

* Burn rate: $15,215/min (revenue + infra + triage)
```

This integration is **your game-changer**: take boring incident metrics and turn them into **real business impact numbers** that executives understand—without heavy tooling or complex data pipelines.
