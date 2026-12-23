# Auto-SRE / TCP Project Handoff Context

> Canonical handoff document for continuing this project in a new chat, agent, machine, or workspace.
>
> **Instruction to the next agent:** Read this file completely before changing code. Inspect the current remote HEAD of every repo first. Git is authoritative if a branch has moved since this document was generated.

---

# 1. Project North Star

Build an end-to-end autonomous SRE platform with strict separation between observation, reasoning, safe validation, authorization, execution, recovery verification, reinforcement learning, business impact, audit, and UI.

```text
Laptop 1
Observation / anomaly / incident / evidence
        |
        v
Shared contracts + backend transport
        |
        v
Laptop 2 - Phase 3 Debate
Diagnosis / hypotheses / diagnosis confidence / consensus
        |
        v
Laptop 2 - Phase 4 Shadow
Attested sandbox validation
        |
        v
Policy / Safety Gate
        |
        v
Execution
        |
        v
Recovery Verification
        |
        +---------------------------+
        |                           |
        v                           v
Business Impact                    RL
        |                           |
        +-------------+-------------+
                      |
                      v
                     UI
```

Every boundary must have:

- typed/versioned schema,
- `incidentId`,
- `correlationId`,
- provenance,
- timestamps,
- explicit failure/blocked states,
- idempotency,
- auditability.

No phase may pretend another phase has completed.

---

# 2. Non-Negotiable Rules

## 2.1 Never loosen safety/confidence thresholds to force execution

Never lower or bypass anomaly, diagnosis-confidence, action-confidence, risk, human-approval, sandbox, policy, evidence, or consensus requirements just to make remediation happen.

If blocked, improve evidence/mapping/validation instead.

## 2.2 Null/unknown is not false and not zero

Examples:

```text
alive = null
```

means unknown/not observed, not false.

Missing CPU/network/exit-code values must remain `null`/`—`; never fabricate zero.

## 2.3 Browser boundary

Browser must never directly access:

- NATS,
- Python engines,
- Laptop 1 FastAPI,
- Laptop 2 internals,
- Docker/Kubernetes,
- local files,
- Chroma/vector DB,
- local filesystem paths.

Browser talks only to the UI BFF/Gateway.

## 2.4 No mock fallback in LIVE mode

Unavailable authoritative data must render as:

```text
—
UNKNOWN
UNAVAILABLE
STALE
NOT CONNECTED
```

Never silently replace with fake data.

## 2.5 No hidden chain-of-thought

UI may expose structured Evidence Trace / Investigation Trace / Debate Summary / Execution Trace / Recovery Trace, but not private chain-of-thought.

## 2.6 Diagnosis confidence and action confidence are different

Do not derive either from anomaly score, health score, or priority score.

## 2.7 Execution success != recovery success

A command can succeed while the service remains unhealthy.

Represent execution, recovery, and rollback separately.

## 2.8 Simulator / Shadow / Live must be distinct

A Shadow PASS is not production authorization.

---

# 3. Required Repositories

## 3.1 Parent integration repository

Repository:

```text
https://github.com/sk101-art/tcp_aum
```

Current integration branch:

```text
integration/ui-laptop1-live-sync
```

Latest verified HEAD when this file was generated:

```text
37da05b5613adef5dadd9263f72983ee6b541619
```

Important directories:

```text
docs/
laptop1/
laptop2/
scripts/
shared/
ui/
```

`tcp_aum/ui/server` is the UI Gateway/BFF backend boundary.

The old UI inside `tcp_aum/ui` is NOT the target frontend.

---

## 3.2 Laptop 1 phases repository

Repository:

```text
https://github.com/sk101-art/p1
```

Clone URL:

```text
https://github.com/sk101-art/p1.git
```

Verified default branch:

```text
integration/laptop1-phase1-phase2
```

Parent `.gitmodules` points:

```text
laptop1 -> https://github.com/sk101-art/p1.git
```

Verified submodule commit used by parent integration:

```text
cffb15e2b6e30e834bbb5c84eb355e42c99f9094
```

Laptop 1 is the authoritative observation/evidence producer.

---

## 3.3 Laptop 2 phases repository

**VERIFIED as of 2026-09-04:**

```text
https://github.com/Sr-2006/Debate-and-Sandbox
final branch, HEAD 352a909cf1f2
```

The old `sk101-art/p2.git` placeholder (both here and in
`laptop2/README.md`'s planned `git submodule add` snippet) was never real —
do not use it. `debate/` = Phase 3 Debate, `Arse_shadow/` = Phase 4 Shadow,
`rl_engine/` = RL, `contracts/` = shared schemas. Entry point:
`run_mvp_pipeline.py --input <case.json>`, which runs Debate, Shadow, and
RL episode capture in one call.

`Arse_shadow/` intentionally clones p1's own codebase to get a realistic
disposable fault-injection target (`docker-compose.shadow.yml` spins up
isolated copies) — this is deliberate architecture, not a conflict with
Laptop 1's telemetry ownership.

Planned ownership:

```text
Backend Intelligence Phase 3 -> Debate / diagnosis / hypotheses / diagnosis confidence
Backend Intelligence Phase 4 -> Shadow Sandbox validation
```

---

## 3.4 Frontend UI repository

Repository:

```text
https://github.com/NaveenM-05/auto-sre-ui
```

Integration branch:

```text
integration/laptop1-live-gateway
```

Latest verified HEAD when this file was generated:

```text
8e6d022c81ae85baf2a36d3b827562dc4834a534
```

Latest verified commit message:

```text
fix: make copilot evidence inventory authoritative
```

Important historical checkpoints:

```text
9f9c4c6579dfd96cb89bc00aa165ff709088198f
  fix: align frontend with laptop1 gateway contracts

6c589bf45bb28e748d7aaa3f78319f743857b1d5
  feat(gateway): integrate Phase 5 Incident Center, Copilot, and fix live UI sync issues
```

Before doing any UI work:

```bash
git fetch origin
git checkout integration/laptop1-live-gateway
git pull --ff-only
git status
git log -n 5 --oneline
```

---

## 3.5 Business Impact Engine repository

**MANDATORY COMPONENT — USER WILL PROVIDE THE REPO SOON**

Current URL:

```text
PENDING USER INPUT
```

Do not forget this engine.
Do not invent a link.

When provided, record:

```text
repo URL
default branch
integration branch
HEAD SHA
entry point
API/event schemas
dependencies
tests
owner
```

Business Impact remains a separate engine/domain.

---

# 4. Repository Relationship

```text
tcp_aum
├── laptop1 -> submodule -> sk101-art/p1
├── laptop2 -> reserved; planned submodule -> sk101-art/p2
├── shared
├── scripts
├── docs
└── ui
    └── server -> stable UI Gateway

auto-sre-ui
└── independent Next.js frontend
    └── same-origin BFF -> tcp_aum UI Gateway

Business Impact Engine
└── separate repo, pending user link
```

---

# 5. Laptop 1 Ownership

Laptop 1 owns:

```text
telemetry collection
service/container observations
system health projection
topology observation
anomaly signal
incident detection/grouping
canonical incident IDs
evidence collection
log samples
Drain3/log templates
metric snapshots
service context
system context
causality/context fields actually produced
Phase 1/2 pipeline/readiness facts
```

Laptop 1 does NOT own:

```text
final diagnosis
hypotheses
multi-agent debate
diagnosis confidence
action confidence
Shadow validation
policy approval
production execution
recovery verification
RL recommendation
business impact / ROI
```

---

# 6. Laptop 1 Authoritative Data

Under:

```text
laptop1/frontend_data/
```

Known files:

```text
analytics.json
causality.json
chaos_history.json
context.json
cost_and_roi.json
events_and_incidents.json
processed_incidents.json
raw_telemetry.json
status.json
time_series.json
unified_master_dataset.json
Drain3 metadata/state
```

Canonical projection producer:

```text
laptop1/frontend_data_sync.py
```

Gateway reads/normalizes this output. It must not become a duplicate computation engine.

---

# 7. Locked Health Semantics

```text
healthy:
  docker running
  health_check == healthy
  health_score >= 90

degraded:
  docker running
  health_score >= 50
  but not healthy

unhealthy:
  health_score < 50
  or not running
```

Never lower healthy to 80 to make the UI greener.

---

# 8. Laptop 1 Pipeline Boundary

FastAPI integration boundary:

```text
laptop1/integration/laptop1/main.py
```

Default loopback location used by gateway:

```text
http://127.0.0.1:8102
```

Browser never calls this directly.

**CORRECTED as of 2026-09-04:** this FastAPI service is control-plane only
(trigger/health/status). It does NOT serve incident/evidence data over
REST — incidents only ever exist as files
(`laptop1/frontend_data/unified_master_dataset.json`, written by
`package_ml_dataset.py`, not `frontend_data_sync.py`). The gateway must
read that file, not call this API, for incident content.

`package_ml_dataset.py` already POSTs a `phase1_dataset_packaged` webhook
via `integration/laptop1/phase1_notifier.py` to
`127.0.0.1:$LAPTOP1_NOTIFY_PORT/v1/notify/phase1-dataset` after every
dataset write (default port 8102, best-effort, loopback-only, never
raises). `tcp_aum/scripts/laptop1_to_laptop2_bridge.py --serve` listens on
this exact webhook (on a separate port via `LAPTOP1_NOTIFY_PORT`, no p1
code changes) to drive Laptop 2 automatically — see §76 below.

Potential readiness fields:

```text
alive
ready
phase2Ready
contractsValid
phase2FrozenFilesValid
databaseReady
chromaReady
embeddingModelWarm
lastRunId
lastRunStatus
runStatusCounts
queueDepth
latestResultCount
phase2Tag
phase2Commit
```

Fallback rule if only status projection is available:

```text
alive = null
phase2Ready = null
unsupported readiness fields = null
```

Historical `SUCCEEDED` does not prove current process liveness.

---

# 9. UI Gateway - Laptop 1 Adapter

Path:

```text
tcp_aum/ui/server/adapters/laptop1/
```

Important modules:

```text
index.ts
client.ts
files.ts
freshness.ts
schemas.ts
mapper.ts
validation.ts
events.ts
__tests__/
```

Locked REST/SSE surface:

```text
GET /api/laptop1/health
GET /api/laptop1/pipeline

GET /api/system/summary
GET /api/system/snapshot

GET /api/infrastructure
GET /api/infrastructure/:serviceId

GET /api/topology

GET /api/telemetry/timeseries
GET /api/telemetry/health-history

GET /api/incidents
GET /api/incidents/:id
GET /api/incidents/:id/evidence

GET /api/laptop1/events
```

Future engines should get separate adapters/namespaces instead of being inserted into Laptop 1.

---

# 10. Query/Bounded Payload Rules

Telemetry windows:

```text
1m
5m
15m
30m
1h
```

Telemetry metrics:

```text
cpu
memory
networkRx
networkTx
```

Malformed query -> HTTP 400.

Incident list:

```text
default ~50
max 200
```

Timeseries:

```text
default ~100
max 1000
```

Snapshot remains bounded.

No unbounded scans/responses.

---

# 11. Incident IDs

Preserve valid source IDs exactly.

Known form:

```text
{target_service}_{drain_cluster_id}
```

Example:

```text
order-service_51
```

Only derive deterministic fallback when an individual source record genuinely lacks an ID.

No random UUID replacement.

---

# 12. Freshness

Operational projection:

```text
fresh     < 15 sec
delayed   15-30 sec
stale     > 30 sec
```

Batch incidents:

```text
fresh     < 60 sec
delayed   60-300 sec
stale     > 300 sec
```

Never loosen these to make the dashboard look live.

Connection and freshness are independent:

```text
STREAM: LIVE
DATA: STALE
```

is valid.

---

# 13. Laptop 1 SSE

Endpoint:

```text
GET /api/laptop1/events
```

One process-wide event hub.

Canonical envelope:

```ts
interface Laptop1Event<T> {
  eventId: string;
  sequence: number;
  eventType: Laptop1EventType;
  source: "laptop1";
  schemaVersion: 1;
  occurredAt: string;
  generatedAt: string | null;
  payload: T;
}
```

Event ID:

```text
<gateway-instance-id>:<sequence>
```

Events:

```text
laptop1.health.updated
laptop1.pipeline.updated
system.summary.updated
infrastructure.updated
infrastructure.service.updated
topology.updated
telemetry.point
health_history.point
incident.created
incident.updated
stream.ready
stream.resync_required
```

Current implemented behavior approximately:

```text
file debounce         75 ms
pipeline observation  2 sec
freshness tick        5 sec
heartbeat             15 sec
replay buffer          512 events
```

Earlier measured gateway source-write -> SSE propagation:

```text
median ~91 ms
p95 ~104 ms
```

---

# 14. SSE Replay / Resync

```text
same instance + retained sequence -> replay
same instance + exact latest      -> synchronized
future sequence                   -> sequence_ahead_of_gateway
evicted sequence                  -> event_evicted_from_buffer
instance mismatch                 -> gateway_instance_mismatch
malformed Last-Event-ID           -> invalid_last_event_id
```

On `stream.resync_required`:

```text
refetch /api/system/snapshot
```

Do not guess missing events.

---

# 15. UI Stack

`auto-sre-ui` uses:

```text
Next.js 16
React 19
TypeScript
Tailwind 4
@xyflow/react
lucide-react
```

The repo contains `AGENTS.md`.

Before Next-specific changes:

```text
read AGENTS.md
read relevant local Next docs in node_modules/next/dist/docs/
```

---

# 16. Browser Connectivity

```text
Browser
   |
   v
auto-sre-ui Next.js same-origin BFF
   |
   v
tcp_aum UI Gateway
   |
   +-> Laptop 1
   +-> later Debate
   +-> later Shadow
   +-> later Policy/Execution/Recovery
   +-> later RL
   +-> later Impact
```

Environment variable currently used:

```text
LAPTOP1_GATEWAY_URL
```

Example:

```env
LAPTOP1_GATEWAY_URL=http://127.0.0.1:<gateway-port>
```

Browser-facing API:

```text
/api/gateway/*
```

Never hardcode backend hosts across React components.

---

# 17. Next.js BFF

Existing files include:

```text
app/api/gateway/[...path]/route.ts
app/api/gateway/laptop1/events/route.ts
```

REST proxy rules:

```text
whitelist known paths
preserve status/body/query
timeout
no arbitrary upstream
```

SSE proxy:

```text
raw stream forwarding
no buffering
Last-Event-ID forwarding
cancel upstream on browser disconnect
```

Do not “solve” this with wildcard CORS.

---

# 18. Frontend Live Data Layer

Core files:

```text
lib/gateway/types.ts
lib/gateway/client.ts
lib/gateway/live-store.ts
lib/gateway/events.ts
lib/gateway/selectors.ts
lib/gateway/view-models.ts
```

One canonical Laptop 1 store, no page-specific SSE connections.

Slices include:

```text
connection
laptop1Health
pipeline
systemSummary
infrastructure
topology
telemetry
healthHistory
recentIncidents
lastEventReceivedAt
sourceGeneratedAt
freshness
latestSequence
gatewayInstanceId
```

Telemetry buffer target:

```text
500 points/container
```

---

# 19. Race-Safe Snapshot + SSE

Intended bootstrap:

```text
1. connect SSE
2. receive stream.ready
3. fetch snapshot
4. queue domain SSE events while snapshot fetch is in flight
5. hydrate snapshot
6. apply queued events in sequence
7. mark live
```

On resync:

```text
connection = resyncing
snapshot refetch
rehydrate
live
```

---

# 20. DTO vs View Model

`lib/gateway/types.ts` must mirror actual backend JSON.

UI transformations belong in:

```text
lib/gateway/view-models.ts
```

Example:

```text
Backend topology DTO:
  name/status/cpu/mem

ReactFlow view:
  label/healthState/metrics/position
```

Do not lie in DTO types to fit a component.

---

# 21. Laptop 1 -> UI Completed/Advanced Areas

The integration already substantially covers:

```text
Global Header
Mission Control
Infrastructure
Incident Center
Copilot Investigation Workspace
```

Historical UI integration phases:

```text
Phase 1    source inventory
Phase 2    REST Gateway
Phase 2.1  REST hardening
Phase 2.2  semantics correction
UI Phase 3 SSE
UI Phase 3.1 replay/resync hardening
UI Phase 4 BFF/store/Mission Control/Infrastructure
UI Phase 4.1 DTO alignment
UI Phase 5 Incident Center/Copilot work
```

Important naming distinction:

```text
UI Integration Phase 3 = SSE
Backend Intelligence Phase 3 = Debate
```

---

# 22. UI Truthfulness Rules

Until future engines exist, do NOT display:

```text
ACTIVE INCIDENTS
AUTONOMY: FULL
Full Autonomy Active
Consensus Reached
Root Cause
Shadow PASS
Policy Approved
Executing
Resolved/Mitigated
```

unless an authoritative owner proves it.

Preferred wording:

```text
RECENT INCIDENTS
RECENT HIGH/CRITICAL
AUTONOMY: OBSERVE ONLY
DEBATE: NOT CONNECTED
SHADOW: NOT CONNECTED
POLICY: NOT CONNECTED
EXECUTION: NOT CONNECTED
RECOVERY: NOT CONNECTED
```

Warnings are not incidents.
Do not use `summary.activeWarnings` as incident count.

---

# 23. Environment Label

Do not hardcode local UI as:

```text
LIVE / PRODUCTION
```

Recommended:

```env
NEXT_PUBLIC_APP_MODE=development
```

Display:

```text
LIVE / DEVELOPMENT
LIVE / DEMO
LIVE / PRODUCTION
```

based on explicit config.

---

# 24. Incident Center

Must use:

```text
GET /api/incidents
GET /api/incidents/:id
GET /api/incidents/:id/evidence
```

plus existing global SSE:

```text
incident.created
incident.updated
```

Requirements:

```text
<= 50 first page
Load More / pagination
server service filter
server severity filter
canonical IDs
deep links
detail + evidence only on selection
bounded detail/evidence cache
no second EventSource
```

Target cache:

```text
20 selected incidents
```

True LRU should refresh recency on `get`.

---

# 25. Incident List DTO

```ts
interface GatewayIncidentItem {
  id: string;
  targetService: string;
  severity: string;
  priorityScore: number | null;
  occurrenceCount: number;
  earliestTimestamp: string | null;
  latestTimestamp: string | null;
  logClusterTemplate: string;
  serviceHealth: {
    dockerStatus: string;
    healthCheck: string;
    dependencyStates: Record<string, string>;
  };
  logSampleCount: number;
  metricsSnapshotCount: number;
}
```

---

# 26. Incident Detail / Evidence

Incident detail may contain:

```text
id
targetService
severity
priorityScore
occurrenceCount
earliestTimestamp
latestTimestamp
systemContext
infrastructureTopology
serviceHealthStatus
telemetryEvidence
injectedChaosContext
source
generatedAt
servedAt
freshness
```

Evidence types:

```text
log_template
log_sample
metric_snapshot
chaos_context
```

Evidence item may contain:

```text
evidenceId
type
timestamp
service
summary
value
source
metadata
```

No fabricated confidence/relevance.

---

# 27. Incident Display

If `logClusterTemplate` is JSON and has a string `message`, display the message.
Otherwise display the original template.

Display-only placeholder cleanup such as `<VAR>`/`<NUM>` is okay if technical meaning is preserved.

Missing timestamp:

```text
null -> —
```

Never use `new Date()` as a fallback incident timestamp.

---

# 28. Copilot Before Debate Exists

Current scope:

```text
Copilot Investigation Workspace
```

It may show:

```text
incident
service/system context
evidence
pipeline facts
evidence inventory
factual processing trace
```

It must NOT invent:

```text
diagnosis
hypotheses
confidence
consensus
Shadow PASS
policy approval
kubectl
remediation success
```

Allowed factual trace:

```text
Incident observed
Canonical incident created
Log cluster captured
N log samples recorded
N metric snapshots recorded
Service context captured
Phase 2 readiness ready/unknown
```

---

# 29. Future Engine Frontend Foundation

Keep future-engine state separate from Laptop 1 store.

Recommended:

```text
lib/engines/types.ts
lib/engines/registry.ts
components/engines/EngineStatusCard.tsx
```

Engine IDs:

```text
laptop1
debate
shadow
policy
execution
recovery
rl
impact
```

States:

```text
not_connected
unavailable
ready
degraded
running
blocked
```

At present:

```text
Laptop1 = dynamic
all others = not_connected
```

---

# 30. Laptop 2 Phase 3 - Planned Debate Boundary

Do not implement until real `p2` is inspected.

Planning input:

```ts
interface DebateRequest {
  schemaVersion: 1;
  correlationId: string;
  incidentId: string;
  source: "laptop1";
  incident: GatewayIncidentDetail;
  evidence: GatewayIncidentEvidenceResponse;
  requestedAt: string;
}
```

Planning output:

```ts
interface DebateResult {
  schemaVersion: 1;
  correlationId: string;
  incidentId: string;

  status:
    | "completed"
    | "blocked_missing_evidence"
    | "blocked_no_consensus"
    | "failed";

  diagnosis: {
    summary: string | null;
    confidence: number | null;
    supportingEvidenceIds: string[];
    contradictingEvidenceIds: string[];
  };

  hypotheses: Array<{
    hypothesisId: string;
    summary: string;
    confidence: number | null;
    evidenceIds: string[];
    status: "supported" | "rejected" | "unresolved";
  }>;

  consensus: {
    reached: boolean;
    summary: string | null;
  };

  generatedAt: string;
}
```

This is provisional planning only.

---

# 31. Laptop 2 Phase 4 - Planned Shadow Boundary

Shadow validates candidate actions only in attested isolated environments.

Planning output:

```ts
interface ShadowResult {
  schemaVersion: 1;
  correlationId: string;
  incidentId: string;
  candidateActionId: string;

  status:
    | "pass"
    | "fail"
    | "blocked_attestation"
    | "blocked_unmapped"
    | "blocked_high_risk"
    | "blocked_missing_evidence";

  environmentAttested: boolean;
  executedInShadow: boolean;

  observedEffects: Array<{
    metric: string;
    before: number | string | null;
    after: number | string | null;
  }>;

  safetyViolations: string[];
  evidenceRefs: string[];
  generatedAt: string;
}
```

Shadow PASS does NOT authorize production execution.

Fail closed if attestation fails.

---

# 32. Shared Correlation Envelope

Recommended canonical event envelope:

```ts
interface EngineEnvelope<T> {
  schemaVersion: 1;

  eventId: string;
  correlationId: string;
  incidentId: string;

  sourceEngine:
    | "laptop1"
    | "debate"
    | "shadow"
    | "policy"
    | "execution"
    | "recovery"
    | "rl"
    | "impact";

  eventType: string;
  occurredAt: string;
  payload: T;

  trace: {
    parentEventId: string | null;
    runId: string | null;
  };
}
```

Never mutate a validated upstream envelope in place.

Create a new result/event per phase.

---

# 33. Backend Connectivity / NATS Plan

Backend engine-to-engine connectivity should use reliable transport; NATS has been the planned/used transport boundary.

Conceptual subjects:

```text
sre.incident.detected.v1
sre.debate.requested.v1
sre.debate.completed.v1
sre.shadow.requested.v1
sre.shadow.completed.v1
sre.policy.decided.v1
sre.execution.started.v1
sre.execution.completed.v1
sre.recovery.completed.v1
sre.impact.completed.v1
sre.rl.advisory.v1
```

Browser must never connect to NATS.

Use at-least-once assumptions.

Consumers must be idempotent.

Dedup keys:

```text
eventId
correlationId
incidentId
runId
phase
```

---

# 34. Shared Contracts

Parent already has:

```text
shared/
```

Recommended:

```text
shared/contracts/
shared/schemas/
```

Canonical JSON Schemas:

```text
engine-event-envelope.v1.json
incident-envelope.v1.json
debate-request.v1.json
debate-result.v1.json
shadow-request.v1.json
shadow-result.v1.json
policy-decision.v1.json
execution-result.v1.json
recovery-result.v1.json
impact-result.v1.json
rl-advisory.v1.json
```

Version every cross-engine contract.

No silent meaning changes.

---

# 35. Policy

Policy sits after Shadow and before production execution.

Possible explicit blocked states:

```text
BLOCKED_LOW_CONFIDENCE
BLOCKED_UNMAPPED
BLOCKED_POLICY
BLOCKED_SANDBOX_FAILURE
BLOCKED_HIGH_RISK
BLOCKED_MISSING_EVIDENCE
BLOCKED_NO_CONSENSUS
```

Policy output should include:

```text
decision
reasonCodes
humanApprovalRequired
policyVersion
candidateActionId
riskClass
```

Do not hide blocks.

---

# 36. Execution

Execution consumes an explicitly authorized action.

Planning result:

```ts
interface ExecutionResult {
  actionId: string;
  incidentId: string;
  correlationId: string;

  status:
    | "not_started"
    | "running"
    | "succeeded"
    | "failed"
    | "rolled_back";

  startedAt: string | null;
  finishedAt: string | null;

  target: string;
  capability: string;

  exitCode: number | null;
  outputSummary: string | null;

  rollbackAvailable: boolean;
  rollbackExecuted: boolean;
}
```

No direct Debate -> production execution path.

---

# 37. Recovery Verification

After execution, verify:

```text
system health
service health
anomaly state
dependency state
incident recurrence
SLO recovery
```

Result states:

```text
recovered
not_recovered
partial
regressed
rollback_required
```

Execution exit code alone is not recovery evidence.

---

# 38. RL Engine - Required Design

RL is advisory/learning, never a safety bypass.

Inputs can include:

```text
incident features
Debate result
candidate action
Shadow result
Policy decision
Execution result
Recovery result
Business Impact result
historical outcomes
```

Planning output:

```ts
interface RLAdvisory {
  schemaVersion: 1;
  advisoryId: string;
  incidentId: string;
  correlationId: string;

  recommendedActionId: string | null;
  score: number | null;
  expectedReward: number | null;

  rationaleSummary: string | null;
  featureVersion: string;

  safety: {
    advisoryOnly: true;
    policyBypassAllowed: false;
    shadowBypassAllowed: false;
  };

  generatedAt: string;
}
```

Critical invariant from existing project work:

```text
RL advisory must not mutate validated envelopes.
```

Use immutable/deep-copied inputs around RL, Shadow/failure sections, and validated pipeline data.

RL may recommend; it may NOT:

```text
execute
override a veto
lower thresholds
remove human approval
turn blocked into approved
```

---

# 39. RL Reward Plan

Only reward after outcome evidence exists.

Potential signals:

```text
recovery success
time to recovery
rollback
safety violations
repeat incident rate
resource cost
business loss/avoided loss
collateral degradation
operator veto
```

Conceptually:

```text
reward =
  recovery_quality
  - risk_penalty
  - rollback_penalty
  - business_cost
  - collateral_impact
```

Exact formula must be versioned/reviewed before implementation.

---

# 40. Business Impact Engine

Repo:

```text
PENDING USER INPUT
```

Ownership:

```text
estimated revenue/business impact
loss rate
incident cost
avoided loss
remediation cost
ROI
customer/business severity
```

It must NOT own:

```text
anomaly detection
diagnosis
Shadow
policy
execution
RL authorization
```

Provisional result:

```ts
interface BusinessImpactResult {
  schemaVersion: 1;
  impactId: string;
  incidentId: string;
  correlationId: string;

  status:
    | "available"
    | "partial"
    | "unavailable";

  currency: string | null;
  currentImpactRate: number | null;
  estimatedLoss: number | null;
  estimatedAvoidedLoss: number | null;
  remediationCost: number | null;
  roi: number | null;

  assumptions: string[];
  sourceRefs: string[];

  generatedAt: string;
}
```

Provisional only until actual repo is inspected.

Never animate fake money in UI.

---

# 41. Business Impact <-> RL

Preferred sequencing:

```text
Incident
 -> Debate
 -> Shadow
 -> Policy
 -> Execution
 -> Recovery Verification
 -> Business Impact finalization
 -> RL outcome/reward update
```

Impact may provide a pre-action estimate, but distinguish:

```text
impact.preAction
impact.postAction
impact.avoidedLoss
```

RL should consume authoritative impact when available.

---

# 42. Canonical End-to-End Workflow

```text
1. Laptop 1 collects telemetry.
2. Laptop 1 detects anomaly / creates incident.
3. Laptop 1 groups evidence and assigns canonical incident ID.
4. Gateway/UI show incident immediately.
5. Validated incident envelope enters backend transport.
6. Laptop 2 Debate consumes incident + evidence.
7. Debate returns diagnosis/hypotheses/confidence/consensus.
8. Candidate remediation is mapped to explicit capability.
9. Shadow attests safe environment.
10. Shadow validates candidate.
11. Policy evaluates confidence/risk/Shadow/evidence/human approval.
12. If blocked, show exact reason and STOP.
13. If approved, execution engine executes.
14. Recovery verifies actual health recovery.
15. Business Impact computes pre/post impact and ROI.
16. RL consumes complete outcome in advisory/learning mode.
17. Audit correlates everything.
18. UI shows the structured workflow trace.
```

---

# 43. Capability Mapping

Candidate actions must map to explicit capabilities such as:

```text
restart_service
scale_service
rollback_deployment
clear_cache
database_failover
config_change
```

Unknown/unmapped capability must block.

Never guess an execution command.

---

# 44. Safety Ordering

Known project invariant from Phase 4 dispatch work:

```text
safety violation
MUTATE_HIGH_RISK
requires_human_approval
```

must be checked before permissive unknown/fallback handling when required for fail-closed safety.

Never allow a generic path to bypass high-risk rules.

---

# 45. Gateway Expansion for Future Engines

Suggested:

```text
ui/server/adapters/laptop1/
ui/server/adapters/debate/
ui/server/adapters/shadow/
ui/server/adapters/policy/
ui/server/adapters/execution/
ui/server/adapters/recovery/
ui/server/adapters/rl/
ui/server/adapters/impact/
```

Do not stuff these into `laptop1/`.

Possible later aggregate:

```text
GET /api/workflow/incidents/:id
```

but source adapters stay separate.

---

# 46. Provisional Future REST

```text
GET /api/debate/incidents/:id
GET /api/debate/incidents/:id/hypotheses
GET /api/shadow/incidents/:id
GET /api/policy/incidents/:id
GET /api/execution/incidents/:id
GET /api/recovery/incidents/:id
GET /api/rl/incidents/:id/advisory
GET /api/impact/incidents/:id
GET /api/workflow/incidents/:id
```

Do not implement until the corresponding engine exists.

---

# 47. Provisional Future SSE Events

```text
debate.started
debate.updated
debate.completed

shadow.started
shadow.completed

policy.decided

execution.started
execution.completed

recovery.updated
recovery.completed

impact.updated
impact.completed

rl.advisory.updated
```

Each event source must identify the real engine, not `"laptop1"`.

---

# 48. UI Final Workflow

UI eventually displays:

```text
OBSERVATION          Laptop 1
DIAGNOSIS            Debate
VALIDATION           Shadow
AUTHORIZATION        Policy
ACTION               Execution
RECOVERY             Recovery Verification
LEARNING             RL
BUSINESS VALUE       Impact
```

Every result should expose:

```text
source engine
generatedAt
schema version
run ID
status/freshness
```

---

# 49. UI Status Model

Recommended normalized states:

```text
not_connected
unavailable
idle
queued
running
ready
completed
degraded
blocked
failed
stale
```

Never convert unknown/null to READY.

---

# 50. UI Routes

```text
/                  Mission Control
/copilot           Investigation Workspace
/infrastructure    topology/telemetry
/incidents         incidents/evidence
/simulator         future simulator/shadow surface
/impact            Business Impact
/policy            Policy & Safety
/learning          RL Insights
/audit             Audit
/reports           Reports
/settings          Settings
```

Unconnected routes show truthful placeholders, not fake runtime data.

---

# 51. Audit

Every phase transition should eventually record:

```text
eventId
correlationId
incidentId
engine
input schema version
output schema version
timestamp
status
reason codes
source refs
policy version
action ID
operator approval
```

Audit is structured evidence, not hidden reasoning.

---

# 52. Immutable Event Principle

Pattern:

```text
validated input envelope
 -> immutable/deep-copy read
 -> phase result
 -> new event/envelope
```

Important for Debate, Shadow, Policy, Execution, RL, failure builders, and audit reproducibility.

---

# 53. Test Gates

For `tcp_aum/ui`:

```bash
npx vitest run
npx tsc --noEmit
npm run build
git diff --check
```

For `auto-sre-ui`:

```bash
npx vitest run
npm run lint
npx tsc --noEmit
npm run build
git diff --check
```

Always rerun on current HEAD.

Historical passes do not guarantee latest work.

---

# 54. Browser Network Gate

Normal runtime:

```text
initial:
  1 snapshot
  1 SSE stream

selected service:
  optional service-detail fetch

incident page:
  incident list
  selected detail
  selected evidence

filter:
  one user-triggered refetch
```

Do NOT see:

```text
5 sec component polling
multiple SSE connections
repeated topology/health polling
repeated evidence fetch loops
```

---

# 55. UI Layout Rules

No page-level horizontal overflow.

Incident Center:

```text
desktop: split list/detail
medium: ~40/60
small: stacked
```

Long environment/dependency/log/trace/evidence strings must wrap or use bounded internal scrolling.

---

# 56. Windows Git Warning

Warnings like:

```text
LF will be replaced by CRLF
```

are normal line-ending warnings on Windows, not implementation failures.

Do not reset valid changes because of this.

---

# 57. Do Not Trust Agent Reports Alone

Verify actual:

```text
remote branch
HEAD
code
API JSON
UI rendering
```

Previously caught examples:

```text
serviceId vs backend id
topology label vs backend name
SSE control payload read from wrong level
```

Contract tests should use representative actual backend JSON.

---

# 58. Immediate Work Order

## A. Freeze Laptop 1 -> UI

1. Pull latest `auto-sre-ui`.
2. Finish/verify current Phase 5 cleanup.
3. Correct misleading terminology.
4. Verify Incident Center/Copilot data is authoritative.
5. Run full tests/build.
6. Capture known-good SHA.
7. Freeze Laptop 1 UI contract.

## B. Bring in Laptop 2

1. User supplies/confirms `p2`.
2. Inspect Phase 3/4 code.
3. Add as parent submodule if appropriate.
4. Create/align shared schemas.
5. Wire backend transport.
6. Prove one real incident roundtrip.

## C. Debate connectivity

1. Laptop 1 incident/evidence -> DebateRequest.
2. Backend transport -> Laptop 2.
3. DebateResult back to integration layer.
4. Gateway Debate adapter REST/SSE.
5. UI Copilot diagnosis/hypotheses/confidence.
6. Hard stop.

## D. Shadow

1. Debate candidate action -> Shadow.
2. Attestation.
3. Sandbox execution only.
4. Shadow result -> gateway/UI.
5. Hard stop.

## E. Policy

1. Define policy contract.
2. Apply risk/confidence/human approval.
3. Expose exact blocks.
4. UI policy status.
5. Hard stop.

## F. Execution + Recovery

1. Execute only authorized action.
2. Verify actual recovery.
3. rollback if necessary.
4. expose traces.

## G. Business Impact

1. User supplies repo.
2. Inspect implementation.
3. lock Impact schema.
4. consume incident/recovery/business mapping.
5. gateway/UI `/impact`.

## H. RL

1. lock feature schema.
2. consume complete outcomes.
3. advisory-only first.
4. no policy/Shadow bypass.
5. connect `/learning`.
6. only later consider controlled closed-loop learning.

## I. Audit/Reports

Correlate complete lifecycle.

---

# 59. Laptop 2 Acceptance Test

Before saying Laptop 2 is connected:

```text
1. choose one real Laptop 1 incident
2. fetch exact detail + evidence
3. build validated DebateRequest
4. submit through transport
5. Laptop 2 returns same incidentId/correlationId
6. deduplicate/restart safely
7. gateway exposes result
8. UI receives result
9. no manual copy/paste
```

---

# 60. Shadow Acceptance Test

```text
candidate mapped
target attested
shadow environment verified
action only in shadow
safety effects captured
no production mutation
same incident/correlation IDs
UI shows source/provenance
```

Fail closed on attestation.

---

# 61. Execution Acceptance Test

Must prove:

```text
policy approval exists
approved action ID matches executed action
execution occurs once
audit record exists
recovery starts
rollback state exists where required
```

---

# 62. RL Acceptance Test

First mode:

```text
ADVISORY ONLY
```

Verify:

```text
immutable inputs
versioned features
no policy bypass
no Shadow bypass
blocked stays blocked
human approval cannot be bypassed
reward uses recovery outcome
```

---

# 63. Business Impact Acceptance Test

Once repo is supplied:

```text
one real incident
one business/service mapping
pre-action estimate
post-recovery estimate
source references
currency provenance
same incident/correlation IDs
UI matches engine output
```

---

# 64. Correlation ID

Generate once when an incident enters the multi-engine workflow.

Preserve through:

```text
Laptop1
Debate
Shadow
Policy
Execution
Recovery
Impact
RL
Audit
UI
```

---

# 65. UI Mission Control Final Target

Eventually:

```text
System Health                 Laptop1
Recent Incident Observations  Laptop1
Diagnosis                     Debate
Shadow Validation             Shadow
Policy                        Policy
Execution                     Execution
Recovery                      Recovery
Business Impact               Impact
RL Advisory                   RL
```

Unconnected owners show `Not connected`.

---

# 66. UI Copilot Final Target

Eventually:

```text
Incident
Evidence
Investigation Trace
Diagnosis
Hypotheses
Diagnosis Confidence
Candidate Remediation
Shadow Result
Policy
Execution
Recovery
Impact
RL Advisory
Operator Controls
```

Do not enable production controls until real policy/execution adapters are verified.

---

# 67. UI Business Impact Final Target

`/impact` eventually:

```text
current estimated impact
loss rate
estimated loss
estimated avoided loss
remediation cost
ROI
assumptions
provenance
freshness
```

No fake dollars.

---

# 68. UI RL Final Target

`/learning` eventually:

```text
advisory mode
recommended action
expected reward
feature version
historical outcomes
policy-safe flag
Shadow-safe flag
reward decomposition
model/version
```

Never say “RL approved execution.”

---

# 69. Repository Link Summary

Parent:

```text
https://github.com/sk101-art/tcp_aum
branch: integration/ui-laptop1-live-sync
verified HEAD: 37da05b5613adef5dadd9263f72983ee6b541619
```

Laptop 1:

```text
https://github.com/sk101-art/p1
default branch: integration/laptop1-phase1-phase2
submodule SHA in parent: cffb15e2b6e30e834bbb5c84eb355e42c99f9094
```

Laptop 2 (VERIFIED as of 2026-09-04):

```text
https://github.com/Sr-2006/Debate-and-Sandbox
branch: final
verified HEAD: 352a909cf1f2
```

UI:

```text
https://github.com/NaveenM-05/auto-sre-ui
branch: integration/laptop1-live-gateway
verified HEAD: 8e6d022c81ae85baf2a36d3b827562dc4834a534
```

Business Impact (VERIFIED as of 2026-09-04):

```text
https://github.com/prathyusha11006-spec/business-impact-engine
branch: main
verified HEAD: 0fc525a7
```
Real FastAPI service, not scaffold. Endpoints:
`/api/v1/impact/calculate`, `/api/v1/incidents/{id}/impact(/latest)`,
`/api/v1/business-profile`. Its real result schema
(`impact_result_v1.schema.json`) is richer than the placeholder sketch in
§40 — adds `calculation_id`, `confidence_score`/`confidence_level`,
`defaulted_fields`, `assumptions`, `signed_projected_savings`. §40's
`BusinessImpactResult` interface needs a field-mapping adapter, not a
rewrite, when wiring §64/§45.

---

# 70. Local Run Shape

```text
Laptop 1 producers/services
        |
frontend_data + integration FastAPI
        |
tcp_aum UI Gateway
        |
auto-sre-ui Next.js BFF
        |
Browser
```

UI often runs on:

```text
http://localhost:3001
```

but use actual terminal output.

Do not assume gateway and Next.js can both use port 3000.

---

# 71. Source -> UI Verification

For every integration:

```text
1. record authoritative source
2. record engine/API result
3. record gateway/BFF result
4. record UI result
5. compare IDs/timestamps
6. trigger one safe source change
7. verify SSE/live update without refresh
8. measure propagation
```

---

# 72. Contract Compatibility Matrix

Before coding Laptop 2/Impact, create a matrix:

```text
Producer       Contract             Consumer        Status
Laptop1        IncidentEnvelope     Debate          ?
Debate         DebateResult         Shadow          ?
Shadow         ShadowResult         Policy          ?
Policy         PolicyDecision       Execution       ?
Execution      ExecutionResult      Recovery        ?
Recovery       RecoveryResult       Impact          ?
Recovery       RecoveryResult       RL              ?
Impact         ImpactResult         RL              ?
All            EngineEventEnvelope  Gateway/Audit   ?
```

Mark only:

```text
MATCH
ADAPTER REQUIRED
MISSING
CONFLICT
```

Then hard stop before implementation.

---

# 73. New-Agent Read-Only Discovery Prompt

Use this in a fresh environment after providing Laptop 2 and Business Impact repo links:

```text
Read context.md completely.

Perform READ-ONLY discovery only.

Inspect:
1. sk101-art/tcp_aum
2. sk101-art/p1
3. the user-supplied Laptop 2 repo
4. NaveenM-05/auto-sre-ui
5. the user-supplied Business Impact repo

For each repo record:
- remote URL
- default branch
- integration branch
- current HEAD
- git status
- architecture entry points
- tests
- contracts
- runtime ports/dependencies

Build the complete compatibility matrix:
Laptop1 -> transport -> Debate -> Shadow -> Policy -> Execution
-> Recovery -> Impact -> RL -> Gateway -> UI.

Compare actual schemas against context.md.

Mark:
MATCH
ADAPTER REQUIRED
MISSING
CONFLICT

Do not modify code.
Do not lower thresholds.
Do not let RL authorize.
Do not let browser call engines directly.

Return the matrix + exact sequential implementation plan.

HARD STOP BEFORE CODING.
```

---

# 74. Missing Information To Add Later

RESOLVED as of 2026-09-04 — see §69 for verified Laptop 2 and Business
Impact repo/branch/HEAD. Both are real, implemented engines, not scaffold.

---

# 76. Laptop 1 <-> Laptop 2 Connection (VERIFIED as of 2026-09-04)

The two sides already speak the same shape natively — this was a wiring
gap, not a schema-translation problem:

```text
p1/frontend_data/unified_master_dataset.json
  { generated_at, metadata, system_context, incidents: [...] }
  each incidents[i]:
    system_context, incident_event, infrastructure_topology,
    service_health_status, telemetry_evidence, injected_chaos_context

Debate-and-Sandbox: run_mvp_pipeline.py --input <file>
  expects the exact same six blocks (confirmed against
  debate/input/case_11_pg_connection_exhaustion.json)

Debate-and-Sandbox: debate/evidence_loader.py::EvidenceLoader.load_from_dataset
  already built to read a unified_master_dataset.json-shaped file directly
  and select one incident by incident_event.incident_id -- was never
  wired to anything.
```

`tcp_aum/scripts/laptop1_to_laptop2_bridge.py` closes this gap:
selects an incident, fails closed (raises, never fabricates) if any of
the six blocks is missing, preserves `incidentId` verbatim, writes
`Debate-and-Sandbox/problems/case_<id>.json`, runs `run_mvp_pipeline.py`
on it. Zero code changes in either `p1` or `Debate-and-Sandbox`.

`--serve` mode is event-driven: p1's `package_ml_dataset.py` already POSTs
a `phase1_dataset_packaged` webhook via
`integration/laptop1/phase1_notifier.py` after every dataset write
(§8/§20), which nothing previously listened for. Point p1's
`LAPTOP1_NOTIFY_PORT` env var at the bridge's `--port` (default 8103) and
the bridge triggers automatically on every fresh dataset -- no polling,
no p1 changes.

RL engine capture is already automatic once the bridge runs the pipeline:
`run_mvp_pipeline.py` builds and saves the learning episode
(`build_learning_episode` + `episode_store.save_episode`) from both the
Debate and Shadow-phase outcomes inline, right after both complete. No
separate step needed.

`Arse_shadow/legacy_report_generator.py` looks like dead code by name but
is NOT — `tests/test_mvp_unit.py` and
`tests/test_phase34_report_producer.py` actively import and call it,
including a regression test
(`test_legacy_producer_cannot_write_into_canonical_directory`) that
specifically guards against it ever writing into the canonical report
path. Do not delete without also updating those tests.

---

# 75. Final Safety Reminder

If any of these are true:

```text
weak/missing evidence
low diagnosis confidence
no consensus
unmapped capability
Shadow failure
attestation failure
high risk
policy block
human approval required
```

the correct result is:

```text
BLOCKED
```

not execution.

The goal is a trustworthy autonomous SRE system, not an always-executing demo.

---

# 76. Laptop1 Portable Deployment & Baseline Sync Test

## 76.1 Deployment Status (2026-09-05)

**Laptop1 (tcp_aum) ready for cross-machine deployment:**

```text
Branch: integration/ui-laptop1-live-sync
HEAD:    203e252 (+ baseline 0eb1d61)

Commits:
  cb456ce - Make Laptop1 startup script portable across deployment paths
  203e252 - Add Result Consumer to Laptop1 startup orchestration
```

### 76.1.1 Portable startup script (cb456ce)

**Before:** Hardcoded paths in `START_AUTO_SRE_LAPTOP1.bat`:
```batch
cd /d "C:\Users\sujay\Downloads\tcp_aum"
set PYTHON=c:\Users\sujay\Downloads\tcp_aum\laptop1-codex-validation\.venv-phase1\Scripts\python.exe
```

**After:** Dynamic path detection (works on any machine):
```batch
for %%i in ("%~dp0.") do set "LAPTOP1_ROOT=%%~fi"
cd /d "!LAPTOP1_ROOT!"

:: Auto-detect venv (works in submodule or standalone)
if exist "laptop1-codex-validation\.venv-phase1\Scripts\python.exe" (
    set "PYTHON=!LAPTOP1_ROOT!\laptop1-codex-validation\.venv-phase1\Scripts\python.exe"
) else if exist ".venv-phase1\Scripts\python.exe" (
    set "PYTHON=!LAPTOP1_ROOT!\.venv-phase1\Scripts\python.exe"
) else (
    for /f "delims=" %%i in ('where python') do set "PYTHON=%%i"
)
```

**Impact:** Script works regardless of:
- Deploy path (D:\laptop1, C:\tcp_aum, /home/user/tcp_aum, etc.)
- Venv layout (submodule .venv-phase1 or standalone)
- Windows/WSL/Linux

### 76.1.2 Result Consumer auto-start (203e252)

**Problem:** Laptop1 publishes `incident.ready.v1` to NATS, but nothing was
listening for Laptop2's response (`pipeline.completed.v1`). Laptop1 would
remain stuck in `WAITING_FOR_RESULT` state indefinitely.

**Solution:** Add `laptop1_result_consumer.py` to startup orchestration.

**Changes:**

1. **start-auto-sre.ps1:** Start result consumer after Phase1 collectors, BEFORE Phase1 runs
   ```powershell
   # [6.5/8] Starting Laptop1 Phase34 Result Consumer
   # Reuses .venv-phase1 (stdlib deps only)
   # Logs to runtime/logs/result-consumer.{log,err}
   # Tracks PID in runtime/state/result-consumer.pid
   ```

2. **stop-auto-sre.ps1:** Gracefully stop result consumer on shutdown
   ```powershell
   if (Test-Path $ResultConsumerPidFile) {
       Stop-TrackedProcess $ResultConsumerPid "laptop1_result_consumer.py" "Result Consumer"
   }
   ```

**Impact:** End-to-end synchronization now works:
```text
Laptop1 (READY_FOR_LAPTOP2) → NATS → Laptop2 (processes)
                               ↓
Laptop1 (COMPLETED) ← NATS ← Laptop2 (pipeline.completed.v1)
                       ↑
             Result Consumer (listening)
```

## 76.2 Deployment Instructions

### On Sujay's Laptop (Laptop1 physical machine):

```powershell
# Step 1: Clone/pull latest
cd C:\Users\sujay\Downloads  # or any deployment path
git clone https://github.com/sk101-art/tcp_aum.git
cd tcp_aum

# or if already cloned:
git fetch origin
git checkout integration/ui-laptop1-live-sync
git pull origin integration/ui-laptop1-live-sync

# Step 2: Verify deployment
git rev-parse --short HEAD
# Expected: 203e252 (or later if main has moved)

# Step 3: Start the system (one-click)
.\START_AUTO_SRE_LAPTOP1.bat
```

**Expected startup flow:**

```text
[1/8] Initializing Laptop1 submodule...
[2/8] Starting atomic UI status projector...
[3/8] Running Laptop1 integration...
[4/8] Starting Phase 1 Docker stack...
[5/8] Waiting for container initialization...
[6/8] Starting continuous Phase1 collectors...
[6.5/8] Starting Laptop1 Phase34 Result Consumer...
        Result consumer started (PID ####)
[7/8] Running Phase1 once...
[8/8] Waiting for Phase3-ready boundary files...
        Run <run_id> reached PHASE3_INPUTS_READY.

[+] Auto-SRE Laptop1 is operational.
    UI status root: runtime/status_bar
    Readiness:      http://127.0.0.1:8102/readyz
    Stop safely:    STOP_AUTO_SRE.bat
```

### On Shashank's Laptop (Laptop2 physical machine):

Laptop2 is already at baseline:
```powershell
cd "C:\Users\Shashank\OneDrive\Desktop\Smart horizon hackathon"
git checkout final
git pull origin final
git rev-parse --short HEAD
# Expected: c117d8e

# Ensure it's running
.\START_AUTO_SRE_LAPTOP2.bat
```

**Readiness check:**
```powershell
curl -s http://127.0.0.1:9000/health | ConvertFrom-Json | Format-Table
# Expected: status = "healthy" or "ready"
```

## 76.3 Baseline Synchronization Test

**Purpose:** Prove end-to-end L1↔L2 sync works correctly before integrating
hardening/observability layers.

### Test scenario

**On Laptop1 machine (after startup completes):**

```powershell
# Test script captures full trace
.\TEST_BASELINE_RUN.ps1
```

This script:

1. Sets environment variables for fresh incident:
   ```powershell
   $env:AUTOSRE_AUTO_CHAOS = "true"
   $env:AUTOSRE_MAX_CONCURRENT_INCIDENTS = "1"
   $env:AUTOSRE_CHAOS_COOLDOWN_SECONDS = "30"
   $env:AUTOSRE_DEMO_SCENARIO = "order-service_51"
   ```

2. Starts fresh incident (different correlation_id each run)

3. Polls `run_artifacts\correlation_state.json` for state transitions:
   ```text
   IDLE
   → CHAOS_INJECTED
   → COLLECTING
   → PHASE1_RUNNING
   → PHASE2_RUNNING
   → READY_FOR_LAPTOP2 (publishes incident.ready.v1 to NATS)
   → PUBLISHED
   → WAITING_FOR_RESULT (result consumer listening)
   ```

4. Waits for Laptop2 processing (max 300s timeout):
   ```text
   Laptop2 receives via NATS JetStream
   → Incident Receiver stages in SQLite
   → Processing Worker: Phase3 (Debate) → RL L2 → Phase4 (Shadow)
   → Publishes pipeline.completed.v1 back to NATS
   → Result consumer on Laptop1 receives it
   ```

5. Polls for terminal state:
   ```text
   COMPLETED (correlation_state.json updated with result)
   ```

6. Logs all events to `baseline_test_trace.log`

**Expected output:**

```text
=== BASELINE SYNCHRONIZATION TEST ===
Laptop1: 0eb1d61 (integration/ui-laptop1-live-sync)
Laptop2: c117d8e (final)
Test duration: 300 seconds
Trace log: baseline_test_trace.log

[1/5] Validating prerequisites...
  ✓ curl available
  ✓ Laptop2 health: {...}

[2/5] Setting environment variables for fresh incident...
  ✓ AUTOSRE_AUTO_CHAOS=true
  ✓ ...

[3/5] Starting Laptop1 engine...
  → Engine PID: ####
  → Waiting for READY_FOR_LAPTOP2 state (max 300s)...
  ✓ READY_FOR_LAPTOP2 state reached at <time>
    correlation_id: corr_abc123...
    incident_id: inc_xyz789...
    root_event_id: evt_000...

[4/5] Waiting for Laptop2 pipeline completion...
  ✓ COMPLETED state reached at <time>
    pipeline_status: succeeded
    pipeline_execution_time_ms: 12345
    rl_episodes_captured: 1

[5/5] Test summary
  READY_FOR_LAPTOP2: true (45s after start)
  COMPLETED: true

Next steps:
  1. Review trace log: baseline_test_trace.log
  2. Check Laptop2 logs for any PROCESSING or pipeline errors
  3. If successful, run TEST_BASELINE_RUN.ps1 a second time for isolation/repeatability
```

## 76.4 Post-Test Validation Checklist

After baseline test completes successfully:

- [ ] **Correlation ID uniqueness:** `corr_xyz` is different from previous run
- [ ] **Terminal event matching:** Laptop1 received EXACTLY the pipeline.completed.v1 for its correlation
- [ ] **E2E latency:** Full sync (READY → COMPLETED) completed in <300s
- [ ] **No data loss:** correlation_id, incident_id, event_ids preserved throughout
- [ ] **RL episode captured:** Laptop2's run_mvp_pipeline.py created episode file in rl_engine/outbox/episodes/
- [ ] **Old correlations ignored:** Laptop1 doesn't accept stale results from previous runs
- [ ] **Restart recovery:** Kill and restart Laptop1; it reloads state and still accepts matching Laptop2 result

If all checks pass, proceed to Phase 4 (hardening layer review + Business Impact Engine integration).

## 76.5 Troubleshooting

| Problem | Check | Fix |
|---------|-------|-----|
| `[ERROR] Python interpreter not found` | venv missing | Run: `python -m venv laptop1-codex-validation\.venv-phase1` |
| Result consumer exits immediately | logs/result-consumer.err | Check NATS URL (default: 172.51.154.253:4222) |
| Laptop1 stuck in WAITING_FOR_RESULT | logs/result-consumer.log | Verify Laptop2 is running and NATS is reachable |
| Laptop2 never receives incident | Laptop1 logs/laptop1_status.json | Check `phase`: should be PUBLISHED; if WAITING, result consumer failed |
| Stale correlation interferes with new run | runtime/state/correlation_state.json | Delete and restart; script auto-regenerates |
| Test script timeout (>300s) | baseline_test_trace.log | Laptop2 processing slow; check Docker/Ollama resources |

## 76.6 Next Steps After Baseline

Once baseline sync passes (both runs succeed, isolation works):

1. **Restart-recovery test:** Kill Laptop1 mid-WAITING_FOR_RESULT; restart; verify it accepts matching result
2. **Review hardening layer:** Inspect 4 production-grade files (bridge, startup, health check, docs)
3. **Architectural validation:** Ensure hardening doesn't bypass NATS/SQLite/attestation
4. **Merge hardening:** If approved, integrate enhanced bridge.py + orchestration scripts
5. **Phase 4:** Business Impact Engine integration
6. **Phase 5:** UI Gateway integration + final freeze


---

## 77. Demo Readiness

- **Demo Topology & Branches**:
  - `tcp_aum`: `integration/ui-laptop1-live-sync` (ready for merge to `main` & `demo-v1` tag after user approval)
  - `laptop1`: `demo/runtime-hygiene` (tracked clean)
  - `Debate-and-Sandbox`: `demo/live-streaming` (required for both single-laptop and Shashank's two-laptop Laptop 2)
- **One-Click Entrypoints**: `START_DEMO.bat` (`scripts/start-demo.ps1`) and `STOP_DEMO.bat` (`scripts/stop-demo.ps1`).
- **Quickstart & Runbook**: Top section of `README.md` and `docs/DEMO_RUNBOOK.md` (night-before checklist, 3-minute presenter script, and failure playbook).
- **Verified Acceptance**:
  - `scripts/rehearse-demo.ps1 -Iterations 3`: **9/9 runs passed** (`s1` & `s2` `NEEDS_APPROVAL -> VERIFIED`, `s3` `BLOCKED` with `VETO:`; all `<182s`).
  - §76.4 transport checks: distinct `correlation_id`s per run in `runtime/audit/corr_*.jsonl`, RL episodes written to `Debate-and-Sandbox/rl_engine/outbox/ep_*.learning_episode.json`, and `scripts/laptop1_result_consumer.py` restart-recovery verified (`status=STORED` after mid-run kill & restart).
  - Offline Replay (`DEMO_MODE=replay`, Docker/Ollama stopped): `s1`/`s2` at `1x` & `s1` at `2x` (`VERIFIED`), `s3` (`BLOCKED` + `VETO:`), `REPLAY` / `REPLAYED` badges, and `DEMO_MODE=live` offline confirmation dialog verified.
  - Note: `two-laptop` mode rehearsal requires Shashank's machine on `demo/live-streaming` over LAN and was not run on this single machine.
