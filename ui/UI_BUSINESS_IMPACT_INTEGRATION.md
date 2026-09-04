# UI Business Impact Engine Integration

## Overview

The Business Impact Engine is fully integrated into the Auto-SRE UI, providing real-time financial impact calculations for every incident, across all tabs and features. This document outlines the complete integration architecture and how to use it.

## Architecture

```
UI Server (Express)
  ├── /api/business/profile         → Fetch/update business configuration
  ├── /api/business/health          → Check Business Engine availability
  ├── /api/incidents/:id/impact     → Fetch pre-calculated impact
  └── /api/incidents/:id/calculate-impact → Trigger new calculation

        ↓ (REST calls)

Business Engine Service (Python)
  ├── /api/v1/business-profile      → Profile management
  ├── /api/v1/impact/calculate      → Calculate financial impact
  ├── /api/v1/incidents/:id/impact/latest → Retrieve results
  └── /healthz                       → Health check
```

## Frontend Components

### 1. BusinessImpactTab (Impact Dashboard)

**Location:** `ui/client/src/components/BusinessImpactTab.tsx`

**Features:**
- Real-time business profile fetching
- Financial impact breakdown visualization
- Revenue loss, infrastructure waste, and triage overhead analysis
- ROI calculation and comparison (manual vs auto-SRE)
- Input controls for operator-defined business signals
- Confidence scoring with visual indicators

**State Management:**
- `businessProfile`: Current org configuration
- `engineHealth`: Business Engine connectivity status
- `loading`: Initial data fetch state
- `error`: Error messages for troubleshooting

**Key Metrics:**
- Burn Rate ($/min)
- Projected Savings (auto-SRE vs manual)
- Manual Loss Estimation
- Auto-SRE Recovery Cost
- ROI Percentage

### 2. TopologyDashboard (Service Mesh + Impact)

**Location:** `ui/client/src/components/TopologyDashboard.tsx`

**Features:**
- Live service mesh topology visualization
- Container health monitoring
- Incident list with integrated business impact metrics
- AI problem diagnosis modal with financial impact data

**Impact Integration:**
- Fetches impact data for each incident asynchronously
- Displays burn rate, projected savings, and ROI in incident cards
- Shows confidence scores for impact calculations
- Non-blocking: UI remains responsive even if Business Engine is unavailable

**Incident Card Display:**
```
┌─────────────────────────────────────────┐
│ Critical: Database Connection Pool Timeout
│ Redis Service • 2026-09-05 14:32:15    │
├─────────────────────────────────────────┤
│ Burn Rate: $850/min                     │
│ Projected Savings: $3,400               │
│ ROI: 62%                                │
│ Confidence: HIGH (94%)                  │
└─────────────────────────────────────────┘
```

### 3. SimulatorTab (Chaos Engineering + Impact)

**Location:** `ui/client/src/components/SimulatorTab.tsx`

**Features:**
- Microservice fault injection simulator
- Network partition, latency spike, and resource exhaustion scenarios
- Real-time impact calculation for simulated faults
- Autoscaling and container replica management

**Business Impact Workflow:**
1. User selects target service, fault type, and duration
2. Clicks "Inject Fault Chaos"
3. Simulator sends incident data to Business Engine
4. Engine calculates financial impact in real-time
5. Results display in Impact Analysis card below the latency trace

**Example Simulation Result:**
```
Injected: Latency Spike on API Gateway (5 min duration)
├─ Burn Rate: $1,240/min
├─ Projected Savings: $5,200 (Auto-SRE vs manual)
├─ Manual Loss: $6,200
├─ Auto-SRE Loss: $1,000
└─ ROI: 520%
```

## Backend Services

### BusinessEngineClient (Node.js)

**Location:** `ui/server/adapters/laptop1/business-engine-client.ts`

**Responsibilities:**
- HTTP communication with Business Engine
- Error handling and timeouts
- Automatic connection retry logic
- Configuration via environment variables

**API Methods:**
```typescript
getBusinessProfile() → BusinessProfile | null
setBusinessProfile(profile) → boolean
getIncidentImpact(incidentId) → IncidentImpact | null
calculateIncidentImpact(data) → IncidentImpact | null
healthCheck() → boolean
```

**Environment Variables:**
- `BUSINESS_ENGINE_URL` (default: http://127.0.0.1:8080)
- `BUSINESS_ENGINE_ENABLED` (default: true)
- `BUSINESS_ENGINE_TIMEOUT_SECONDS` (default: 5)

### REST Endpoints

**Location:** `ui/server/adapters/laptop1/index.ts`

#### GET /api/business/profile
Fetch current organization's business profile.
```bash
curl http://localhost:3000/api/business/profile
```

Response:
```json
{
  "status": "ok",
  "profile": {
    "organization_name": "Acme Inc.",
    "currency": "USD",
    "monthly_infrastructure_cost": 50000,
    "container_count": 250,
    "sre_hourly_rate": 150,
    "active_incident_engineers": 2,
    "services": [...]
  }
}
```

#### PUT /api/business/profile
Update organization's business profile.
```bash
curl -X PUT http://localhost:3000/api/business/profile \
  -H "Content-Type: application/json" \
  -d @profile.json
```

#### GET /api/incidents/:id/impact
Fetch pre-calculated impact for an incident.
```bash
curl http://localhost:3000/api/incidents/incident_20260905001/impact
```

Response:
```json
{
  "calculation_id": "calc_...",
  "incident_id": "incident_20260905001",
  "impact": {
    "burn_rate_per_minute": 850.00,
    "projected_savings_usd": 3400.00,
    "estimated_manual_loss_usd": 6200.00,
    "auto_sre_loss_usd": 1000.00,
    "revenue_loss_usd": 450.00,
    "infrastructure_waste_usd": 200.00,
    "triage_overhead_usd": 200.00
  },
  "confidence": {
    "score": 0.94,
    "level": "HIGH"
  },
  "service_type": "REDIS",
  "audit": {
    "calculation_timestamp_utc": "2026-09-05T14:32:45Z"
  }
}
```

#### POST /api/incidents/:id/calculate-impact
Trigger a new impact calculation for an incident.
```bash
curl -X POST http://localhost:3000/api/incidents/incident_20260905001/calculate-impact \
  -H "Content-Type: application/json" \
  -d '{
    "incident_id": "incident_20260905001",
    "correlation_id": "corr_001",
    "fault_type": "connection_pool_exhaustion",
    "severity": "HIGH",
    "service_type": "REDIS",
    "degraded_count": 45,
    "total_count": 250,
    "incident_start_utc": "2026-09-05T14:27:00Z",
    "auto_sre_elapsed_minutes": 5.5,
    "incident_context": {
      "root_cause": "pool_exhaustion",
      "resolution_action": "increased_pool_size"
    }
  }'
```

#### GET /api/business/health
Check Business Engine connectivity.
```bash
curl http://localhost:3000/api/business/health
```

Response:
```json
{
  "status": "healthy"
}
```

## Frontend Service Layer

**Location:** `ui/client/src/services/businessImpactService.ts`

Centralized service for all Business Impact operations:

```typescript
// Fetch business profile
const profile = await fetchBusinessProfile();

// Update business profile
const success = await updateBusinessProfile(profile);

// Get impact for an incident
const impact = await fetchIncidentImpact('incident_20260905001');

// Calculate impact for a new incident
const impact = await calculateIncidentImpact({
  incident_id: 'new_incident',
  service_type: 'API_GATEWAY',
  severity: 'HIGH',
  degraded_count: 45,
  total_count: 250,
  auto_sre_elapsed_minutes: 5,
  // ... more fields
});

// Check Business Engine health
const healthy = await checkBusinessEngineHealth();

// Utility functions
formatCurrency(1250)           // → "$1,250"
getConfidenceBadgeColor('HIGH') // → "text-[#22C55E] border-[#22C55E]..."
getROI(6200, 1000)              // → 520
```

## Integration Points

### 1. Real-Time Incident Monitoring

When an incident is resolved (Phase 4 completion):
1. Result Consumer calls Business Engine `POST /api/v1/impact/calculate`
2. Engine returns calculation_id and initial impact data
3. UI fetches results via `GET /api/incidents/{id}/impact`
4. Dashboard displays financial metrics in real-time

### 2. Historical Analysis

Users can:
- Click on any incident to see its financial impact
- Query Business Engine for trending analysis
- Export impact data for executive reporting

### 3. Simulator Feedback Loop

Chaos engineering scenarios trigger:
1. Fault injection into service mesh
2. Business Engine impact calculation
3. ROI display for different failure types
4. Helps SREs understand business value of auto-remediation

## Configuration Flow

### First-Time Setup

1. **Deploy Business Engine** (Laptop2 or separate server)
   ```bash
   git clone https://github.com/prathyusha11006-spec/business-impact-engine
   cd business-impact-engine
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   python business_engine/server.py
   ```

2. **Configure Business Profile** (via UI or API)
   - Visit "Impact" tab in UI
   - Or POST to `/api/business/profile`
   - Define organization costs, service metrics, SRE rates

3. **Enable in Laptop1**
   - Set `BUSINESS_ENGINE_URL` env var
   - Set `BUSINESS_ENGINE_ENABLED=true`
   - Restart UI server

4. **Verify Integration**
   - Check "/api/business/health" endpoint
   - Run test incident through simulator
   - Confirm impact metrics display in dashboard

## Error Handling

All Business Engine calls are **non-blocking**:
- If Business Engine is unavailable → incidents still resolve
- If calculation times out → incident completes without impact data
- If Business Engine crashes → UI continues operating normally

The UI gracefully degrades:
- Shows error banner in Impact tab if profile not configured
- Displays "Loading..." indicator while fetching impact data
- Shows confidence scores to communicate data quality

## Performance Characteristics

| Operation | Latency | Blocking? |
|-----------|---------|-----------|
| Business Profile Fetch | 200-500ms | No (initial load) |
| Impact Calculation | 300-1000ms | No (async) |
| Incident Impact Lookup | 100-300ms | No (cached) |
| Health Check | 50-200ms | No |

## Debugging

### Check Business Engine Connectivity
```bash
# From UI server
curl http://127.0.0.1:8080/healthz

# Expected response
{"status": "ok"}
```

### Verify Profile Configuration
```bash
curl http://localhost:3000/api/business/profile
```

### Test Impact Calculation
```bash
# Create test incident
curl -X POST http://localhost:3000/api/incidents/test_001/calculate-impact \
  -H "Content-Type: application/json" \
  -d '{"incident_id": "test_001", "severity": "HIGH", ...}'
```

### Enable Verbose Logging
```bash
# Set NODE_DEBUG
NODE_DEBUG=http node index.ts
```

## Monitoring

The Business Impact Engine integration includes:
- Health check endpoint for uptime monitoring
- Response time logging for performance tracking
- Error logging for troubleshooting
- Confidence scores for data quality transparency

## Next Steps

1. **Batch Analytics**: Query `/incidents?limit=100&sort_by=projected_savings` for trend analysis
2. **RL Training**: Use impact metrics as reward signals for ML models
3. **Executive Dashboard**: Export monthly savings reports
4. **Cost Allocation**: Assign incident costs to teams for chargeback
5. **SLA Automation**: Trigger escalations based on projected financial impact

## Support

For issues or questions:
1. Check Business Engine logs on the deployment machine
2. Verify network connectivity between UI server and Business Engine
3. Ensure business profile is configured correctly
4. Review error messages in the Impact tab
5. See BUSINESS_ENGINE_QUICKSTART.md for detailed setup guide
