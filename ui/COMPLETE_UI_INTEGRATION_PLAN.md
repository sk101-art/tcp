# Complete Auto-SRE UI Integration Plan

## ✅ Completed Components

### 1. **Mission Control Dashboard** ✅
- **File**: `ui/client/src/components/MissionControlDashboard.tsx`
- **Features**:
  - Real system health metrics from Business Impact Engine
  - Live incident count and severity tracking
  - Current burn rate display ($$$$/min)
  - Monthly savings projections
  - Recent 5 incidents list with impact data
  - 7-day trend visualization
  - Engine health indicator
  
- **API Integration**:
  - `GET /api/business/profile` - Fetch org configuration
  - `GET /api/business/incidents-with-impact` - Fetch incidents + impact
  - `GET /api/business/impact-trending` - Get 7-day trends
  - `GET /api/business/health` - Check engine status

### 2. **Incident Center** ✅
- **File**: `ui/client/src/components/IncidentCenter.tsx`
- **Features**:
  - Full incident list with real data
  - Search and filter (status, severity, service)
  - Timeline showing all 7 resolution phases
  - Financial impact summary per incident
  - Confidence scores for impact calculations
  - Multi-column responsive layout
  
- **API Integration**:
  - `GET /api/business/incidents-with-impact` - Real incidents
  - Impact data embedded in each incident

---

## 🔄 Planned Components (Ready to Build)

### 3. **Impact Analysis Dashboard**
- **Purpose**: Comprehensive business impact analysis
- **Features**:
  - Business profile editor (org name, infrastructure cost, SRE rates)
  - Burn rate trends over 30/60/90 days
  - ROI comparison matrix (manual vs auto-SRE)
  - Service-level impact breakdown
  - Confidence score distributions
  - Export to PDF/CSV for reports
  
- **API Calls**:
  - `GET /api/business/profile`
  - `PUT /api/business/profile`
  - `GET /api/business/impact-trending?days=30`
  - `GET /api/business/monthly-summary?months=12`

### 4. **Enhanced Simulator**
- **Purpose**: Chaos engineering with financial feedback
- **Features**:
  - Fault injection scenarios (latency, errors, scaling)
  - Real-time impact calculation during chaos
  - ROI display for each scenario
  - Duration/scope controls
  - Latency trace visualization
  - Save/replay scenarios
  
- **API Calls**:
  - `POST /api/incidents/:id/calculate-impact`
  - `GET /api/incidents/:id/impact`

### 5. **Infrastructure Monitoring**
- **Purpose**: Real-time service mesh and resource monitoring
- **Features**:
  - Live topology/service dependency graph
  - Container health status per service
  - CPU/memory utilization real-time
  - Network connection visualization
  - Click-through for detailed metrics
  - Health trend indicator per service
  
- **API Calls**:
  - `GET /api/infrastructure/topology`
  - `GET /api/infrastructure/:service/metrics`
  - `GET /api/infrastructure/:service/health-history`

### 6. **Audit Log Dashboard**
- **Purpose**: Compliance and action history tracking
- **Features**:
  - Complete action timeline (incidents, changes, approvals)
  - Timestamp and user attribution
  - Filter by action type, severity, date range
  - Export to CSV for audit reports
  - Search and detail expansion
  - Risk assessment for critical actions
  
- **API Calls**:
  - `GET /api/audit/logs?limit=100&offset=0`
  - `GET /api/audit/logs?action_type=incident&severity=P1`
  - `GET /api/audit/exports?format=csv`

### 7. **AI Copilot Assistant**
- **Purpose**: Interactive incident diagnosis
- **Features**:
  - Chat interface for diagnostics
  - Real-time telemetry analysis
  - Evidence collection and correlation
  - RCA hypothesis generation
  - Confidence scoring
  - Recommended mitigation actions
  - Conversation history
  
- **API Calls**:
  - `POST /api/copilot/analyze` - Send incident for analysis
  - `POST /api/copilot/chat` - Chat messages
  - `GET /api/copilot/history` - Previous analyses

### 8. **Learning/ML Models Dashboard**
- **Purpose**: Model performance and continuous learning
- **Features**:
  - Model accuracy metrics
  - Training data statistics
  - Incident classification models
  - Pattern detection models
  - A/B test results for new models
  - Retraining schedules
  - Historical accuracy trends
  
- **API Calls**:
  - `GET /api/ml/models` - List models
  - `GET /api/ml/models/:id/metrics` - Model performance
  - `GET /api/ml/models/:id/accuracy-history` - Trends

### 9. **Policy Management Console**
- **Purpose**: Auto-remediation rules and safety gates
- **Features**:
  - Rule editor for auto-remediation
  - Safety gate and approval workflow configuration
  - SLA definitions per service
  - Policy version control and rollback
  - Test policies against historical incidents
  - Enable/disable by service
  - Policy versioning and audit trail
  
- **API Calls**:
  - `GET /api/policies` - List all policies
  - `POST /api/policies` - Create policy
  - `PUT /api/policies/:id` - Update policy
  - `POST /api/policies/:id/test` - Test against history

### 10. **Reports & Analytics Dashboard**
- **Purpose**: Executive reporting and KPI tracking
- **Features**:
  - Monthly savings reports
  - Incident metrics (count, duration, MTTR)
  - SLA compliance reporting
  - Service reliability trends
  - Cost breakdown by service
  - ROI analysis and projections
  - Executive summary cards
  - Export to PDF/CSV
  
- **API Calls**:
  - `GET /api/business/monthly-summary?months=12`
  - `GET /api/business/roi-projections`
  - `GET /api/business/sla-compliance`
  - `GET /api/reports/executive-summary`

---

## 🌐 Backend API Summary

### Business Impact Engine Endpoints (EXTENDED)

#### GET /api/business/profile
Fetch organization business profile
```json
{
  "organization_name": "Acme Inc",
  "currency": "USD",
  "monthly_infrastructure_cost": 50000,
  "container_count": 250,
  "sre_hourly_rate": 150,
  "active_incident_engineers": 2,
  "services": [...]
}
```

#### GET /api/business/incidents-with-impact
Fetch incidents with embedded impact calculations
```json
{
  "incidents": [
    {
      "incident_id": "INC-001",
      "title": "Connection Pool Exhaustion",
      "service_type": "REDIS",
      "severity": "P1",
      "status": "RESOLVED",
      "duration_minutes": 4.2,
      "impact": { ...ImpactMetrics }
    }
  ]
}
```

#### GET /api/business/impact-trending?days=30
7/30/60-day trends in burn rate and savings
```json
{
  "trends": [
    {
      "timestamp_utc": "2026-09-05T00:00:00Z",
      "average_burn_rate": 450.00,
      "total_projected_savings": 15000.00,
      "incident_count": 3
    }
  ]
}
```

#### GET /api/business/sla-compliance
Current SLA compliance status per service
```json
{
  "compliance": [
    {
      "service_type": "REDIS",
      "target_sla_percent": 99.9,
      "actual_uptime_percent": 99.95,
      "compliance_status": "COMPLIANT",
      "incidents_this_period": 1,
      "projected_recovery": "2026-09-10"
    }
  ]
}
```

#### GET /api/business/roi-projections
ROI scenarios for different strategies
```json
{
  "projections": [
    {
      "scenario": "Current Auto-SRE",
      "manual_loss_monthly": 45000,
      "auto_sre_loss_monthly": 8000,
      "projected_savings_monthly": 37000,
      "roi_percent": 462,
      "confidence": 0.94
    }
  ]
}
```

#### GET /api/business/monthly-summary?months=12
12-month historical summary
```json
{
  "summary": [
    {
      "month_utc": "2026-08",
      "total_incidents": 23,
      "total_savings_usd": 156000,
      "average_burn_rate": 850,
      "average_confidence": 0.91,
      "sre_hours_saved": 45
    }
  ]
}
```

---

## 📊 Frontend Service Layer

All API calls go through `ui/client/src/services/businessImpactService.ts`:

### Available Functions

```typescript
// Business Profile Management
fetchBusinessProfile() → BusinessProfile | null
updateBusinessProfile(profile) → boolean

// Incident Data
fetchIncidentsWithImpact(limit, offset) → IncidentWithImpact[] | null
fetchIncidentImpact(incidentId) → IncidentImpact | null
calculateIncidentImpact(data) → IncidentImpact | null

// Analytics & Trending
fetchImpactTrending(timeRangeDays) → ImpactTrend[] | null
fetchSLACompliance() → SLACompliance[] | null
fetchROIProjections() → ROIProjection[] | null
fetchMonthlySummary(monthsBack) → MonthlySummary[] | null

// Health & Status
checkBusinessEngineHealth() → boolean

// Utilities
formatCurrency(value) → "$1,250"
getConfidenceBadgeColor(level) → CSS classes
getROI(manualLoss, autoLoss) → number
```

---

## 🔧 Configuration

### Environment Variables

Set on UI server:
```bash
BUSINESS_ENGINE_URL=http://127.0.0.1:8080
BUSINESS_ENGINE_ENABLED=true
BUSINESS_ENGINE_TIMEOUT_SECONDS=5
```

### First-Time Setup

1. **Start Business Engine** (on Laptop2 or separate server)
   ```bash
   cd business-impact-engine
   python business_engine/server.py
   ```

2. **Configure Business Profile** via Impact Analysis page
   - Set organization name, costs, SRE rates
   - Define service-level metrics

3. **Start UI Server**
   ```bash
   cd ui
   npm run dev
   ```

4. **Access at** http://localhost:3000

---

## 📈 Implementation Status

| Component | Status | File | API Ready |
|-----------|--------|------|-----------|
| Mission Control | ✅ Complete | MissionControlDashboard.tsx | ✅ |
| Incident Center | ✅ Complete | IncidentCenter.tsx | ✅ |
| Impact Analysis | 🔄 Ready | - | ✅ |
| Simulator | 🔄 Ready | SimulatorTab.tsx* | ✅ |
| Infrastructure | 🔄 Ready | - | ⏳ |
| Audit Log | 🔄 Ready | - | ⏳ |
| Copilot | 🔄 Ready | - | ⏳ |
| Learning | 🔄 Ready | - | ⏳ |
| Policy | 🔄 Ready | - | ⏳ |
| Reports | 🔄 Ready | - | ✅ |

✅ = Complete | 🔄 = Ready to build | ⏳ = Needs additional backend support

---

## 🚀 Deployment Checklist

- [ ] Business Engine running on separate service
- [ ] Business profile configured via UI
- [ ] All 10 pages loading with real data
- [ ] Impact metrics displaying correctly
- [ ] Tests passing (unit + integration)
- [ ] Git push to origin/integration/ui-laptop1-live-sync
- [ ] Branch merged to main
- [ ] Monitoring alerts configured
- [ ] Documentation updated
- [ ] Team trained on new features

---

## 📝 Next Steps

1. Build remaining 8 UI components
2. Create mock/fallback data for features without backend APIs yet
3. Add error boundaries and retry logic
4. Implement real-time updates via WebSocket
5. Add comprehensive error handling
6. Deploy and monitor in production

