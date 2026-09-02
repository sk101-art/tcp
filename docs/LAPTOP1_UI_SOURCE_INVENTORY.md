# LAPTOP 1 EXTRACTION BASELINE AND SOURCE INVENTORY

**Document Version:** 1.0.0  
**Target Environment:** Laptop 1 → Parent `tcp_aum` UI Gateway  
**Generated At:** 2026-09-02T19:05:00Z  

---

## 1. Baseline Git & Workspace State

### 1.1 Parent Repository (`tcp_aum`)
* **Branch:** `integration/ui-laptop1-live-sync`
* **HEAD SHA:** `0716e449e4dc0440134e84ca028138a581348162`
* **Git Status:** Dirty (modified submodule content, untracked development scripts)
  ```text
  modified:   laptop1 (modified content, untracked content)
  Untracked files:
    check_deg.js
    checks.js
    fix_files.js
    fix_mapper.js
    fix_yaml.js
    laptop1-codex-validation/
    remove_indicator.js
    rewrite.js
    rewrite2.js
    scratch/
    verify.js
  ```

### 1.2 Submodule Repository (`laptop1`)
* **Submodule SHA:** `cffb15e2b6e30e834bbb5c84eb355e42c99f9094`
* **Submodule Branch:** Detached HEAD at `cffb15e` (local tracking branch: `antigravity/laptop1-validation`; upstream tracking: `origin/integration/laptop1-phase1-phase2`)
* **Submodule Git Status:** Dirty (active runtime data generation)
  ```text
  modified:   frontend_data/analytics.json
  modified:   frontend_data/drain3_state.bin
  modified:   frontend_data/events_and_incidents.json
  modified:   frontend_data/processed_incidents.json
  modified:   frontend_data/raw_telemetry.json
  modified:   frontend_data/status.json
  modified:   frontend_data/time_series.json
  modified:   frontend_data/unified_master_dataset.json
  Untracked files:
    .chroma_memory_db_lease.json
    chroma_memory_db/
  ```

### 1.3 Existing UI Gateway Files (`ui/server/`)
* [ui/server/index.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/index.ts): Express server entry point mounting routes on `/api/laptop1` and `/api`, serving frontend static assets.
* [ui/server/adapters/laptop1/index.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/index.ts): Express router definitions for Laptop 1 integration endpoints.
* [ui/server/adapters/laptop1/client.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/client.ts): HTTP client connecting to loopback Integration FastAPI on port 8102 (`/healthz`, `/readyz`).
* [ui/server/adapters/laptop1/files.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/files.ts): File system reader with whitelist enforcement for `laptop1/frontend_data/` and `docker-compose.yml`.
* [ui/server/adapters/laptop1/freshness.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/freshness.ts): Utility calculating freshness state (`fresh` < 15s, `delayed` 15-30s, `stale` > 30s).
* [ui/server/adapters/laptop1/mapper.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/mapper.ts): Transformations mapping raw Laptop 1 data structures to UI presentation models.
* [ui/server/adapters/laptop1/schemas.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/schemas.ts): TypeScript types and parser functions for `status.json`, `time_series.json`, `analytics.json`, and canonical topology.
* [ui/server/adapters/laptop1/__tests__/adapter.test.ts](file:///c:/Users/sujay/Downloads/tcp_aum/ui/server/adapters/laptop1/__tests__/adapter.test.ts): Unit tests verifying freshness logic, JSON schema validation, and health mapping.

### 1.4 Currently Implemented API Routes in UI Gateway
| Endpoint | Method | Source(s) Used | Gateway Handler | Implementation Status |
|---|---|---|---|---|
| `/api/laptop1/health` | GET | `laptop1/frontend_data/status.json` + Integration FastAPI `http://127.0.0.1:8102/readyz` & `/healthz` | `mapHealthResponse` | Implemented |
| `/api/system/summary` | GET | `laptop1/frontend_data/status.json` | `mapSystemSummary` | Implemented |
| `/api/infrastructure` | GET | `laptop1/frontend_data/status.json` | `mapInfrastructure` | Implemented |
| `/api/topology` | GET | `laptop1/docker-compose.yml` + `laptop1/frontend_data/status.json` | `mapTopology` | Implemented |
| `/api/telemetry/timeseries` | GET | `laptop1/frontend_data/time_series.json` | `mapTimeSeries` | Implemented |
| `/api/telemetry/health-history` | GET | `laptop1/frontend_data/analytics.json` | `mapHealthHistory` | Implemented |

---

## 2. Laptop 1 Authoritative Sources Inventory

| Source Artifact / Endpoint | Authoritative Producer Script | Refresh Cadence | Primary Schema / Description |
|---|---|---|---|
| `laptop1/frontend_data/status.json` | `laptop1/frontend_data_sync.py` | ~5 seconds | Object: `timestamp`, `system_health_score`, `active_warnings`, `services[]` (name, docker_status, health_check, cpu_percent, memory_percent, anomaly_score, health_score, dependency_states). |
| `laptop1/frontend_data/time_series.json` | `laptop1/frontend_data_sync.py` | ~5 seconds | Flat array of objects (capped at 5,000 items): `timestamp`, `container`, `cpu_percent`, `memory_percent`, `network_tx`, `network_rx`. |
| `laptop1/frontend_data/analytics.json` | `laptop1/frontend_data_sync.py` | ~5 seconds | Object: `generated_at`, `system_health_score`, `active_warnings`, `health_history[]` (capped at 100 items of `{timestamp, score}`). |
| `laptop1/frontend_data/raw_telemetry.json` | `laptop1/continuous_telemetry.py` | ~5 seconds | Object: `generated_at`, `containers[]` (name, status, health, started_at, finished_at, exit_code, cpu_percent, memory_usage_bytes, memory_limit_bytes, memory_percent, network_rx_bytes, network_tx_bytes, network_rx_rate, network_tx_rate, anomaly_score, active_warnings). |
| `laptop1/frontend_data/events_and_incidents.json` | `laptop1/continuous_telemetry.py` | ~5 seconds | Flat array of objects (capped at 2,000 items): `timestamp`, `container`, `level`, `content`, `trace_id`, `span_id`. Represents raw log event stream. |
| `laptop1/frontend_data/processed_incidents.json` | `laptop1/phase1_processor.py` | On batch run / event trigger | Object: `generated_at`, `incidents[]` (earliest_ts, latest_ts, system_context, incident_event, infrastructure_topology, service_health_status, telemetry_evidence). |
| `laptop1/frontend_data/unified_master_dataset.json` | `laptop1/package_ml_dataset.py` | On batch run / event trigger | Object: `generated_at`, `metadata` (dataset_version, processor_version, git_sha, source_files), `system_context`, `incidents[]`. Merged ML dataset. |
| `laptop1/frontend_data/chaos_history.json` | `laptop1/chaos_orchestrator.py` | On chaos injection event | Flat array of objects: `event_id`, `scenario_id`, `fault_name`, `target`, `start_ts`, `end_ts`, `params`, `duration_s`, `status`. |
| `laptop1/frontend_data/causality.json` | `laptop1/frontend_data_sync.py` | Static default / stub | Object: `root_cause` (string), `confidence` (float), `evidence` (array). **Placeholder only**; not populated by Laptop 1. |
| `laptop1/frontend_data/context.json` | Static project documentation | Static | Raw Markdown describing Auto-SRE architecture and Phase 3 schema. |
| `laptop1/frontend_data/cost_and_roi.json` | `laptop1/frontend_data_sync.py` | Static default / stub | Object: `estimated_cost` (0.0), `impact` ("none"). **Placeholder only**. |
| `laptop1/docker-compose.yml` | Static repository file | Static | Canonical topology specification, container names, labels (`ara.topology.group`, `ara.topology.role`), exposed ports, dependency relations (`depends_on`). |
| Integration Service (`http://127.0.0.1:8102`) | `laptop1/integration/laptop1/main.py` | Live HTTP API | Exposes `/health`, `/healthz`, `/readyz`, `/status`, `/internal/v1/jobs/{run_id}`, `/v1/trigger`, `/v1/notify/phase1-dataset`. |
| State Database (`laptop1/runtime/state/laptop1_pipeline.db`) | SQLite database via `laptop1/integration/laptop1/state_store.py` | Persistent | Tables: `runs` (run_id, status, timestamps, outcome counts, artifact paths, errors), `phase2_results` (run_id, event_id, incident_id, outcome, decision, matched_incident_id, similarity, reasons). |
| Status Projections (`runtime/status_bar/`) | `scripts/verify-status-boundary.ps1` / Background Projector | 500ms - 5s | Atomic projection files: `pipeline/current.json`, `phase1/current.json`, `phase2/current.json`, `phase3/current.json`, `phase4/current.json`, `rl/current.json`, `business_impact/current.json`, `hermes/current.json`. |

---

## 3. Source Ownership Matrix

| Domain | Source File / API | Authoritative Owner | Refresh Cadence | Stable Identifier? | Fields Available | Raw vs Derived | Suitable for UI? | Notes |
|---|---|---|---|---|---|---|---|---|
| **Laptop 1 health** | `status.json` + `http://127.0.0.1:8102/readyz` | `frontend_data_sync.py` & Integration FastAPI | 5s | Yes (`service` name) | `available`, `frontendData`, `pipeline`, `freshness`, `servedAt` | Derived | **YES** | Currently powering `/api/laptop1/health`. |
| **Pipeline health** | `http://127.0.0.1:8102/health` & `runtime/status_bar/pipeline/current.json` | Integration FastAPI & Status Projector | Live / 5s | Yes (`run_id`) | `healthy`, `last_run_id`, `last_run_status`, `phase2_ready`, `pending_runs`, `uptime_seconds` | Derived | **YES** | Can be exposed via `/api/laptop1/pipeline`. |
| **System summary** | `status.json` | `frontend_data_sync.py` | 5s | No (aggregate snapshot) | `system_health_score`, `active_warnings`, `services` count | Derived | **YES** | Currently powering `/api/system/summary`. |
| **Services / Containers** | `status.json` & `raw_telemetry.json` | `frontend_data_sync.py` / `continuous_telemetry.py` | 5s | Yes (`name` / container name) | `name`, `docker_status`, `health_check`, `cpu_percent`, `memory_percent`, `anomaly_score`, `health_score`, `dependency_states`, `exit_code`, `started_at` | Raw + Derived | **YES** | Powers `/api/infrastructure` and `/api/infrastructure/:serviceId`. |
| **Topology** | `docker-compose.yml` + `status.json` | Docker Compose Spec + `frontend_data_sync.py` | Static + 5s live overlay | Yes (Service names) | `nodes` (id, name, type, role, status, cpu, mem, anomalyScore), `edges` (source, target, status) | Derived | **YES** | Powers `/api/topology`. |
| **CPU** | `time_series.json` & `raw_telemetry.json` | `continuous_telemetry.py` | 5s | Yes (`container` + `timestamp`) | `cpu_percent` per container | Raw | **YES** | Queryable via `/api/telemetry/timeseries?metric=cpu`. |
| **Memory** | `time_series.json` & `raw_telemetry.json` | `continuous_telemetry.py` | 5s | Yes (`container` + `timestamp`) | `memory_percent`, `memory_usage_bytes`, `memory_limit_bytes` | Raw | **YES** | Queryable via `/api/telemetry/timeseries?metric=memory`. |
| **Network RX/TX** | `time_series.json` & `raw_telemetry.json` | `continuous_telemetry.py` | 5s | Yes (`container` + `timestamp`) | `network_rx`, `network_tx` (KB/s rate) & cumulative bytes | Raw | **YES** | Included in `/api/telemetry/timeseries`. |
| **Anomaly score** | `raw_telemetry.json` & `status.json` | `continuous_telemetry.py` (rolling z-score) | 5s | Yes (`name` / container) | `anomaly_score` (float) | Derived | **YES** | Exposed in infrastructure and topology views. |
| **Health score** | `status.json` | `frontend_data_sync.py` | 5s | Yes (System level & Per-container) | `system_health_score` (0-100), `health_score` (0-100 per container) | Derived | **YES** | Continuous 0-100 index weighted by critical services. |
| **Health history** | `analytics.json` | `frontend_data_sync.py` | 5s | Yes (`timestamp` series) | `health_history` array of `{timestamp, score}` (last 100 points) | Derived | **YES** | Powers `/api/telemetry/health-history`. |
| **Incidents** | `processed_incidents.json` & `unified_master_dataset.json` | `phase1_processor.py` / `package_ml_dataset.py` | Batch / Trigger | Yes (`incident_id`: `{target_service}_{cluster_id}`) | `incident_id`, `target_service`, `priority_score`, `severity`, `occurrence_count`, `earliest_ts`, `latest_ts` | Derived | **YES** | Ready for `/api/incidents`. |
| **Incident detail** | `processed_incidents.json` & `runtime/artifacts/runs/<run_id>/phase3_ready/` | `phase1_processor.py` & Phase 2 Runtime | Batch / Trigger | Yes (`incident_id`) | Full system context, topology, health status, telemetry evidence, injected chaos, Phase 2 actionability | Derived | **YES** | Ready for `/api/incidents/:id`. |
| **Evidence** | `processed_incidents.json` (`telemetry_evidence`) & Phase 2 Match output | `phase1_processor.py` & `phase2/memory.py` | Batch / Trigger | Yes (Log sample timestamps, trace/span IDs) | `log_cluster_template`, `log_samples[]` (timestamp, level, content, trace_id, span_id), `metrics_snapshot[]`, `matches[]` (historical similar incidents) | Raw + Derived | **YES** | Ready for `/api/incidents/:id/evidence`. |
| **Diagnosis** | **UNAVAILABLE** in Laptop 1 | Phase 3 Multi-Agent Debate (Laptop 2 / LLM) | N/A | N/A | None in Laptop 1 (`agent_instruction` only provided) | N/A | **NO** | Laptop 1 prepares prompt/context; diagnosis is generated by Phase 3 LLM agents. |
| **Hypotheses** | **UNAVAILABLE** in Laptop 1 | Phase 3 Multi-Agent Debate (Laptop 2 / LLM) | N/A | N/A | None in Laptop 1 | N/A | **NO** | Phase 3 agents generate competing hypotheses. |
| **Causality** | `causality.json` (**STUB ONLY**) | Unassigned (Phase 3 Multi-Agent Debate) | Static | No | `root_cause: ""` (empty), `confidence: 0`, `evidence: []` | Stub | **NO (Stub)** | Stub file exists but is never populated by Laptop 1 pipeline. |
| **Pipeline run status** | `http://127.0.0.1:8102/status` & SQLite `runs` table | Integration Service (`state_store.py`) | Live | Yes (`run_id`) | `last_run_id`, `last_run_status` (PENDING, RUNNING, SUCCEEDED, PHASE3_INPUTS_READY, FAILED), `run_status_counts` | Derived | **YES** | Available via `/api/laptop1/pipeline`. |
| **Phase 2 readiness** | `http://127.0.0.1:8102/readyz` | Integration Service (`health.py`) | Live | No (Global flag) | `phase2_ready` (boolean), `phase2_tag`, `phase2_commit` | Derived | **YES** | Available via `/api/laptop1/health` and `/readyz`. |
| **Queue depth** | `http://127.0.0.1:8102/readyz` | Integration Service (`state_store.py`) | Live | No (Integer count) | `queue_depth` (pending runs count) | Derived | **YES** | Available via `/api/laptop1/pipeline`. |
| **Contracts readiness** | `http://127.0.0.1:8102/readyz` | Integration Service (`contract_registry.py`) | Live | No (Boolean flag) | `contracts_valid`, `phase2_frozen_files_valid` | Derived | **YES** | Validates SHA-256 hashes of frozen Phase 2 files. |
| **Database readiness** | `http://127.0.0.1:8102/readyz` | Integration Service (`state_store.py`) | Live | No (Boolean flag) | `database_ready` (SQLite `ping()` response) | Derived | **YES** | Validates SQLite state store responsiveness. |
| **Chroma readiness** | `http://127.0.0.1:8102/readyz` | Integration Service (`phase2_runtime.py`) | Live | No (Boolean flag) | `chroma_ready` (Chroma vector collection accessible) | Derived | **YES** | Validates vector memory store. |
| **Embedding-model readiness** | `http://127.0.0.1:8102/readyz` | Integration Service (`phase2_runtime.py`) | Live | No (Boolean flag) | `embedding_model_warm` (`all-MiniLM-L6-v2` memory initialized) | Derived | **YES** | Validates embedding model warmup. |

---

## 4. Current UI Gateway Inspection

### 4.1 Architecture & Adapters (`ui/server/adapters/laptop1/`)
1. **`index.ts`**: Defines two Express routers:
   - `laptop1Router` (mounted at `/api/laptop1`): Handles `/health`.
   - `domainRouter` (mounted at `/api`): Handles `/system/summary`, `/infrastructure`, `/topology`, `/telemetry/timeseries`, `/telemetry/health-history`.
2. **`files.ts`**: Strictly limits filesystem reads to whitelisted files in `laptop1/frontend_data/` and `laptop1/docker-compose.yml`. Employs `path.basename()` to prevent directory traversal. Tolerates `ENOENT` cleanly.
3. **`client.ts`**: Fetches `/healthz` and `/readyz` from loopback integration service (`http://127.0.0.1:8102`) with a 2000ms abort timeout.
4. **`mapper.ts`**:
   - `mapHealthResponse`: Combines `status.json` timestamp with integration health probe.
   - `mapSystemSummary`: Aggregates healthy, degraded, and unhealthy container counts.
   - `mapInfrastructure`: Extracts container metrics, assigning `healthy` ($\ge 90$), `degraded` ($50-89$), `unhealthy` ($< 50$), or `unavailable`.
   - `mapTopology`: Merges canonical `docker-compose.yml` services, dependency graphs, and labels with live status.
   - `mapTimeSeries`: Filters points by service, metric, and window length.
   - `mapHealthHistory`: Slices latest 100 system health history records.

### 4.2 Route Confirmation
* `GET /api/laptop1/health` — **IMPLEMENTED** (uses `status.json` + `http://127.0.0.1:8102/readyz`)
* `GET /api/system/summary` — **IMPLEMENTED** (uses `status.json`)
* `GET /api/infrastructure` — **IMPLEMENTED** (uses `status.json`)
* `GET /api/topology` — **IMPLEMENTED** (uses `docker-compose.yml` + `status.json`)
* `GET /api/telemetry/timeseries` — **IMPLEMENTED** (uses `time_series.json`)
* `GET /api/telemetry/health-history` — **IMPLEMENTED** (uses `analytics.json`)

---

## 5. UI Contract Readiness Classification

| Endpoint | Classification | Primary Data Source | Feasibility / Mapping Details |
|---|---|---|---|
| `GET /api/laptop1/pipeline` | **READY NOW** | Integration FastAPI (`/health`, `/readyz`, `/status`) or `runtime/status_bar/pipeline/current.json` | Can be mapped directly using `fetchIntegrationHealth()` extended to call `GET /status` and `GET /readyz`. |
| `GET /api/infrastructure/:serviceId` | **POSSIBLE WITH MAPPING** | `laptop1/frontend_data/status.json` + `raw_telemetry.json` | Filter `status.json` or `raw_telemetry.json` by matching `serviceId` against container `name` (with prefix normalization). |
| `GET /api/incidents` | **POSSIBLE WITH MAPPING** | `laptop1/frontend_data/processed_incidents.json` or `unified_master_dataset.json` | Read `incidents` list, mapping `incident_event`, priority scores, timestamps, and target service names. |
| `GET /api/incidents/:id` | **POSSIBLE WITH MAPPING** | `laptop1/frontend_data/processed_incidents.json` or `laptop1/runtime/artifacts/runs/<run_id>/phase3_ready/` | Lookup incident matching `:id` in dataset or load Phase 3 ready incident JSON. |
| `GET /api/incidents/:id/evidence` | **POSSIBLE WITH MAPPING** | `processed_incidents.json` (`telemetry_evidence`) & Phase 2 artifact (`matches`) | Extract `log_cluster_template`, `log_samples` (including trace/span IDs), `metrics_snapshot`, and historical vector similarity matches. |
| `GET /api/incidents/:id/diagnosis` | **NOT OWNED BY LAPTOP 1** | Laptop 2 / Phase 3 Multi-Agent Debate Engine | **Laptop 1 does not generate diagnoses.** Diagnosis is produced by Phase 3 LLM agents (Optimist, Critic, Fact-Checker, Orchestrator). |
| `GET /api/incidents/:id/hypotheses` | **NOT OWNED BY LAPTOP 1** | Laptop 2 / Phase 3 Multi-Agent Debate Engine | **Laptop 1 does not generate hypotheses.** Hypotheses emerge during Phase 3 multi-agent debate. |
| `GET /api/system/snapshot` | **POSSIBLE WITH MAPPING** | Composite: `status.json` + `analytics.json` + `http://127.0.0.1:8102/status` | Aggregate existing mappers (`mapSystemSummary`, `mapInfrastructure`, `mapTopology`, and pipeline status) into a single unified JSON snapshot payload. |
| `GET /api/laptop1/events` | **READY NOW** | `laptop1/frontend_data/events_and_incidents.json` | Read flat array of log events. Can support query parameters `?limit=100&since=<iso_timestamp>&container=<name>` for safe incremental event consumption. |

### Incremental Event Consumption Assessment for `/api/laptop1/events`
`events_and_incidents.json` maintains a rolling buffer of 2,000 log events written atomically by `continuous_telemetry.py`.
- **Safe polling strategy:** Clients provide a `since` timestamp or an integer cursor. The UI Gateway filters events where `event.timestamp > query.since`.
- **Ordering guarantee:** Events in `events_and_incidents.json` are chronologically appended.
- **Payload size:** At 2,000 events, file size is ~3.7 MB. The gateway can slice default responses to the most recent 100-200 events (`limit=100`) to prevent UI network bottlenecks.

---

## 6. Incident Identifier Analysis

### 6.1 Existing Identifiers Across Artifacts
* **`processed_incidents.json` & `unified_master_dataset.json`**:
  - `incident_id`: Format is `{target_service}_{drain_cluster_id}` (e.g., `postgres-db_84`, `api-gateway_37`, `auth-service_24`).
  - `drain_cluster_id`: Numeric cluster ID assigned by the Drain3 template miner.
* **`events_and_incidents.json`**:
  - Raw log events do **not** possess an `incident_id`. They contain `timestamp`, `container`, `level`, `content`, `trace_id`, `span_id`.
* **`causality.json`**:
  - Empty stub (`{"root_cause": "", "confidence": 0, "evidence": []}`). No IDs.
* **`chaos_history.json`**:
  - Contains UUIDs: `event_id` and `scenario_id`.
* **Phase 2 Enriched Output & SQLite DB (`phase2_results`)**:
  - `incident_id`: Inherited from Phase 1 (`{target_service}_{drain_cluster_id}`).
  - `event_id`: Prefixed SHA-256 hash `evt_{sha256(f"{run_id}_{incident_id}_{fingerprint}")}`.
  - `fingerprint`: Deterministic SHA-256 hash `sha256(f"{target_service}|{severity}|{template}")`.

### 6.2 Deterministic ID Strategy Recommendation (For Future Implementation)
**Problem:** If `drain3_state.bin` is wiped or re-seeded, numeric Drain3 cluster IDs may be assigned in a different sequence, causing `incident_id` shifts across cold restarts.

**Proposed Strategy:**
1. **Semantic Incident Fingerprint (Primary Key):**
   $$\text{Fingerprint} = \text{SHA-256}\left(\text{target\_service} \parallel \text{severity} \parallel \text{log\_cluster\_template}\right)$$
   This matches the existing Phase 2 deterministic memory key.
2. **Human-Readable Stable UI ID:**
   $$\text{UI Incident ID} = \text{target\_service}\_\text{Fingerprint}[0:8]$$
   *(Example: `api-gateway_6cc4f4ff`)*
3. **Execution Run Instance ID:**
   $$\text{Event ID} = \text{evt}\_\text{SHA-256}\left(\text{run\_id} \parallel \text{UI Incident ID}\right)$$
4. **Reproducibility Guarantee:** Because `log_cluster_template` is deterministic for identical error logs and `target_service` is static, this ID is 100% reproducible across pipeline restarts, database resets, and multi-laptop synchronizations.

---

## 7. Pipeline Analysis

### 7.1 Integration FastAPI Service (`laptop1/integration/laptop1/main.py`)
Runs on `http://127.0.0.1:8102` (configurable via `LAPTOP1_BIND_HOST` and `LAPTOP1_BIND_PORT`).

#### Exact Existing Endpoints and Return Fields:
1. **`GET /healthz`**
   - Response: `{"status": "alive"}`
2. **`GET /readyz`**
   - Status: `200 OK` (when ready) or `503 Service Unavailable`
   - Response fields:
     - `status`: `"ready"` | `"not_ready"`
     - `phase2_tag`: Git tag string or `null`
     - `phase2_commit`: Git commit SHA or `null`
     - `phase2_frozen_files_valid`: `true` | `false`
     - `contracts_valid`: `true` | `false`
     - `database_ready`: `true` | `false`
     - `chroma_ready`: `true` | `false`
     - `embedding_model_warm`: `true` | `false`
     - `queue_depth`: integer (count of pending runs)
3. **`GET /health`**
   - Response model: `PipelineStatus`
     - `service`: `"laptop1-phase1-phase2-integration"`
     - `healthy`: `true` | `false`
     - `last_run_id`: string or `null`
     - `last_run_status`: `"PENDING" | "RUNNING" | "SUCCEEDED" | "PHASE3_INPUTS_READY" | "ARTIFACT_BACKFILL_REQUIRED" | "FAILED" | "RECOVERED"` or `null`
     - `last_run_finished_at`: ISO timestamp string or `null`
     - `phase2_ready`: `true` | `false`
     - `pending_runs`: integer
     - `uptime_seconds`: float
     - `checked_at`: ISO timestamp string
4. **`GET /status`**
   - Response fields:
     - `service`: `"laptop1-phase1-phase2-integration"`
     - `phase2_ready`: `true` | `false`
     - `last_run_id`: string or `null`
     - `last_run_status`: string or `null`
     - `run_status_counts`: `{"SUCCEEDED": int, "FAILED": int, ...}`
5. **`GET /internal/v1/jobs/{run_id}`**
   - Response fields: Full `IntegrationRunRecord` + `result_count` (integer count of enriched Phase 2 results for that run).
6. **`POST /v1/trigger`**
   - Request: `{"dataset_path": Optional[str], "force": bool}`
   - Response: `TriggerResponse(accepted=bool, run_id=str, detail=str)`
7. **`POST /v1/notify/phase1-dataset`**
   - Request: `NotificationPayload(dataset_path=str, generated_at=str, incident_count=int, git_sha=str)`
   - Response: `{"accepted": bool, "deduplicated": bool, "run_id": str}`

### 7.2 SQLite State Store (`laptop1/runtime/state/laptop1_pipeline.db`)
* **Table `runs`**:
  `run_id` (PK), `dataset_generated_at`, `dataset_git_sha`, `dataset_incident_count`, `status`, `started_at`, `finished_at`, `phase2_outcome_counts`, `phase1_artifact_path`, `phase1_sha256`, `phase2_output_path`, `phase2_sha256`, `phase3_manifest_path`, `phase3_payload_count`, `error`, `recovery_attempts`, `created_at`.
* **Table `phase2_results`**:
  `id` (PK Auto), `run_id` (FK), `event_id`, `incident_id`, `outcome` (`ACTIONABLE`, `NON_ACTIONABLE`, `QUARANTINED`, `ERROR`), `decision`, `target_service`, `severity`, `matched_incident_id`, `similarity`, `reasons`, `agent_instruction`.

---

## 8. Freshness Analysis

### 8.1 Timestamp Field & Producer Cadence Mapping
| Source File / API | Timestamp Field | Producer Cadence | Producer Process |
|---|---|---|---|
| `status.json` | `timestamp` (ISO 8601 UTC) | 5.0s | `laptop1/frontend_data_sync.py` |
| `raw_telemetry.json` | `generated_at` (ISO 8601 UTC) | 5.0s | `laptop1/continuous_telemetry.py` |
| `time_series.json` | Individual entries: `timestamp` (ISO 8601 UTC) | 5.0s | `laptop1/frontend_data_sync.py` |
| `analytics.json` | `generated_at` (ISO 8601 UTC) | 5.0s | `laptop1/frontend_data_sync.py` |
| `events_and_incidents.json` | Individual entries: `timestamp` (ISO 8601 UTC) | 5.0s | `laptop1/continuous_telemetry.py` |
| `processed_incidents.json` | `generated_at` (ISO 8601 UTC) | On Trigger / Pipeline Run | `laptop1/phase1_processor.py` |
| `unified_master_dataset.json` | `generated_at` (ISO 8601 UTC) | On Trigger / Pipeline Run | `laptop1/package_ml_dataset.py` |
| Integration API (`/health`) | `checked_at`, `last_run_finished_at` | Live Request | `laptop1/integration/laptop1/main.py` |
| Status Bar (`runtime/status_bar/`) | `observed_at` (ISO 8601 UTC) | 500ms - 5.0s | Status Projector / Monitor |

### 8.2 Proposed Freshness Thresholds
The producer cadence is fixed at **5.0 seconds**. Freshness evaluation should apply the following domain-specific tiers:

| Domain | Fresh Tier | Delayed Tier | Stale Tier | Rationale |
|---|---|---|---|---|
| **Status / System** | $< 15\text{ s}$ | $15\text{ s} - 30\text{ s}$ | $> 30\text{ s}$ | Covers up to 2 dropped sync cycles before reporting delayed, 6 cycles before stale. |
| **Infrastructure** | $< 15\text{ s}$ | $15\text{ s} - 30\text{ s}$ | $> 30\text{ s}$ | Direct reflection of container health sync. |
| **Topology** | Static Base / Overlay $< 15\text{ s}$ | Overlay $15\text{ s} - 30\text{ s}$ | Overlay $> 30\text{ s}$ | Structural graph is static; node status badges reflect live health freshness. |
| **Telemetry (Timeseries)** | $< 15\text{ s}$ | $15\text{ s} - 30\text{ s}$ | $> 30\text{ s}$ | Metric streaming must indicate if data ingestion is lagging. |
| **Incidents** | $< 60\text{ s}$ | $60\text{ s} - 300\text{ s}$ | $> 300\text{ s}$ | Incident clustering runs in batch intervals; longer tolerances apply. |
| **Pipeline** | $< 15\text{ s}$ | $15\text{ s} - 60\text{ s}$ | $> 60\text{ s}$ | Live probe response from FastAPI integration service. |

---

## 9. Missing Data & System Boundaries

The following capabilities are frequently expected by SRE user interfaces but are explicitly **NOT generated by Laptop 1**:

1. **Diagnosis & Root Cause Identification**:
   - *Status:* UNAVAILABLE in Laptop 1.
   - *Boundary Owner:* Laptop 2 / Phase 3 Multi-Agent Debate Engine.
   - *Laptop 1 Handoff:* Laptop 1 outputs `agent_instruction`, `system_context`, `telemetry_evidence`, and `historical_memory_evidence` via `Phase3Input` payloads. It does not perform LLM inference or synthesize final diagnoses.
2. **Competing Hypotheses**:
   - *Status:* UNAVAILABLE in Laptop 1.
   - *Boundary Owner:* Laptop 2 / Phase 3 AI Agents (Optimist, Critic, Fact-Checker).
3. **Automated Causality Graph**:
   - *Status:* STUB ONLY (`laptop1/frontend_data/causality.json`).
   - *Boundary Owner:* Phase 3 / Phase 4 execution.
4. **Cost & ROI Impact**:
   - *Status:* STUB ONLY (`laptop1/frontend_data/cost_and_roi.json`).
   - *Boundary Owner:* Reserved for future Business Impact module.

---

## 10. Risks, Constraints & Blockers

1. **Submodule Working Tree Dirty State:**
   - Active Python collectors continuously update JSON files in `laptop1/frontend_data/`. Any git operations on the submodule must avoid `git reset --hard` or `git checkout` commands that would overwrite runtime data.
2. **File-Lock Concurrency on Windows:**
   - Multiple processes (`frontend_data_sync.py`, `continuous_telemetry.py`, `phase1_processor.py`, and the Express Gateway) read and write to `laptop1/frontend_data/`.
   - All Python writers use `atomic_write_json` (writing to a `.tmp` file and replacing). The Express server adapter must continue to gracefully handle momentary file-read contentions.
3. **Drain3 Numeric Cluster ID Drift:**
   - Relying solely on `postgres-db_84` as an incident ID is vulnerable to cluster re-indexing if `drain3_state.bin` is recreated. The UI Gateway should prepare to support semantic fingerprinting (`sha256(service|severity|template)`).
4. **Phase 2 Supervised Worker Startup Latency:**
   - Phase 2 embedding model warmup (`all-MiniLM-L6-v2` + Chroma) can take 3-5 seconds on initial boot. The UI Gateway must expect `/readyz` to return `503` during warmup and present a clean "Warming Pipeline" state rather than an error crash.
5. **Memory and Event Buffer Truncation:**
   - `events_and_incidents.json` caps at 2,000 entries; `time_series.json` caps at 5,000 entries; `health_history` caps at 100 entries. Long-term metric storage is not provided by Laptop 1 filesystem buffers.
