# Business Impact Engine: Quick Start (5 Steps)

**Goal:** Get real financial impact numbers from your incidents in <30 minutes.

---

## Prerequisites

- ✅ Business Engine repo cloned (separate from tcp_aum)
- ✅ Python 3.11+ available
- ✅ Laptop1 and Laptop2 running baseline sync test
- ✅ ~5 minutes to configure your org profile

---

## Step 1: Deploy Business Engine (Laptop2 or Shared Server)

**Option A: On Laptop2 (Recommended)**

```powershell
# Clone the Business Impact Engine repo
git clone https://github.com/prathyusha11006-spec/business-impact-engine.git
cd business-impact-engine

# Create venv and install dependencies
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Start the server (listens on 127.0.0.1:8080 by default)
python business_engine/server.py
# Output: INFO:     Uvicorn running on http://127.0.0.1:8080

# Verify health
curl http://127.0.0.1:8080/healthz
# Response: {"status": "ok"}
```

**Option B: On Shared Machine (Network Accessible)**

```powershell
# Same as above, but bind to network interface:
python business_engine/server.py \
  --host 0.0.0.0 \
  --port 8080

# Verify from Laptop1:
curl http://<laptop2-ip>:8080/healthz
```

---

## Step 2: Configure Organization Profile (One-Time)

Create a JSON file with your org's details:

**File:** `business_profile.json` (example for SaaS payment platform)

```json
{
  "organization_name": "Acme Payments Inc.",
  "currency": "USD",
  "monthly_infrastructure_cost": 50000,
  "container_count": 250,
  "sre_hourly_rate": 150,
  "active_incident_engineers": 2,
  "services": [
    {
      "service_type": "PAYMENT",
      "transaction_value_usd": 125.50,
      "transactions_per_minute": 2000,
      "success_rate_baseline": 0.99,
      "default_mttr_minutes": 12
    },
    {
      "service_type": "AUTH",
      "sessions_per_minute": 5000,
      "value_per_session_usd": 2.00,
      "default_mttr_minutes": 5
    },
    {
      "service_type": "ORDER",
      "order_value_usd": 75.00,
      "orders_per_minute": 500,
      "success_rate_baseline": 0.98,
      "default_mttr_minutes": 8
    }
  ],
  "confidence_settings": {
    "min_fields_for_high_confidence": 8,
    "penalty_missing_sre_elapsed": -0.10,
    "penalty_mttr_fallback": -0.15
  }
}
```

**Upload to Business Engine:**

```powershell
curl -X PUT http://127.0.0.1:8080/api/v1/business-profile `
  -H "Content-Type: application/json" `
  -d (Get-Content business_profile.json -Raw)

# Response:
# {
#   "status": "profile_stored",
#   "profile_id": "org_acme_20260905",
#   "validation": {
#     "services_configured": 3,
#     "ready_for_calculation": true
#   }
# }
```

---

## Step 3: Enable Business Engine in Laptop1

**Update:** `D:\laptop1\tcp_aum\START_AUTO_SRE_LAPTOP1.bat`

Add before Python startup:

```batch
@echo off
setlocal enabledelayedexpansion

REM ... existing code ...

REM ===== NEW: Business Engine Configuration =====
REM If Business Engine is on Laptop2, set this to its IP:
REM set "BUSINESS_ENGINE_URL=http://<laptop2-ip>:8080"

REM If Business Engine is on same machine (localhost):
set "BUSINESS_ENGINE_URL=http://127.0.0.1:8080"
set "BUSINESS_ENGINE_ENABLED=true"

REM ===== END NEW =====

"%PYTHON%" scripts\laptop1_engine_service.py %*
```

**Or via environment variable (recommended for flexibility):**

```powershell
$env:BUSINESS_ENGINE_URL = "http://127.0.0.1:8080"
$env:BUSINESS_ENGINE_ENABLED = "true"
.\START_AUTO_SRE_LAPTOP1.bat
```

---

## Step 4: Integrate with Result Consumer (10 Lines of Code)

**File:** `scripts/laptop1_result_consumer.py`

After the existing imports, add:

```python
from business_engine_client import post_incident_impact
```

Then in the main loop, after `pipeline.completed.v1` event handling, add:

```python
# When Phase4 completes:
if terminal_event.phase4_status == "COMPLETED":
    # [Existing code]
    
    # NEW: Calculate financial impact
    post_incident_impact(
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
    )
```

---

## Step 5: Verify End-to-End

**Run a test incident:**

```powershell
# 1. Start Laptop1
.\START_AUTO_SRE_LAPTOP1.bat

# 2. Start Laptop2 (if separate machine)
# On Laptop2:
.\START_AUTO_SRE_LAPTOP2.bat

# 3. Start Business Engine (if separate machine)
# On Business Engine machine:
python business_engine/server.py

# 4. Run baseline test
.\TEST_BASELINE_RUN.ps1

# 5. Check Business Engine logs
# Output should show:
# [2026-09-05 10:27:15] Calculation received for incident_2026090500034
# [2026-09-05 10:27:16] Calculation CALCULATED: projected savings $91,290
```

---

## Success Metrics

After first test incident, you should see in logs:

```
[IMPACT] Calculation calc_20260905_0034 queued for incident_2026090500034: 
$91,290.00 projected savings
```

✅ **This means:**
- Business Engine received the incident
- Calculated financial impact
- Determined auto-SRE saved 50% of the cost vs manual response

---

## Common Issues

| Issue | Fix |
|-------|-----|
| `Could not reach Business Engine at http://127.0.0.1:8080` | Check if Business Engine is running: `curl http://127.0.0.1:8080/healthz` |
| `Profile not found` | Run Step 2 (upload business profile) first |
| No log output for impact | Check `BUSINESS_ENGINE_ENABLED=true` in environment |
| Business Engine crashes on startup | Run `pip install -r requirements.txt` in business-engine directory |
| Calculation takes >5s | Increase timeout: `BUSINESS_ENGINE_TIMEOUT_SECONDS=10` |

---

## What Happens Next?

✅ **Incidents now generate financial impact numbers**

🎯 **Available for:**
- Reporting to executives ("We saved $91K from auto-SRE")
- Training RL models (impact as reward signal)
- Business case justification
- Incident severity prioritization
- Cost allocation to teams

📊 **UI Integration (Phase 5):**
```
Dashboard card:
┌─────────────────────────────────┐
│ incident_xxx                    │
│ 💰 Projected Savings: $91,290   │
│ ⏱️  Auto-SRE Time: 6 min        │
│ 🎯 Confidence: HIGH (92%)      │
└─────────────────────────────────┘
```

---

## Optional: Batch Analytics

Once you have multiple incidents, query Business Engine for trends:

```powershell
# Get incidents sorted by highest savings
curl "http://127.0.0.1:8080/api/v1/incidents?limit=10&sort_by=projected_savings"

# Response: array of latest 10 incidents with impact data
# ├─ incident_xxx: $250K savings
# ├─ incident_yyy: $180K savings
# └─ incident_zzz: $45K savings
```

Export for reporting:
```powershell
curl "http://127.0.0.1:8080/api/v1/incidents?limit=100" | ConvertFrom-Json | 
  Select-Object incident_id, service_type, projected_savings_usd | 
  Export-Csv -Path incident_savings_report.csv
```

---

## You're Done! 🎉

**Total time:** ~25 minutes  
**Lines of code added:** ~15  
**Impact:** Real financial ROI numbers for every incident

From this point, every incident will show:
- How much it would have cost manually
- How much auto-SRE actually cost
- **The exact financial justification for the system**

This is your **game-changer**: turn abstract incident metrics into business impact that executives and investors care about. 🚀

