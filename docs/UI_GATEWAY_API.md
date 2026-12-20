# UI Gateway REST & SSE API Documentation

**Version:** 3.0.0\
**Base URL:** `/api`\
**Target Environment:** Laptop 1 → UI Gateway Boundary  
**Status:** COMPLETE (Phase 3 Event Streaming & SSE Hardened)

---

## Architecture & Boundary Principles

1. **Read & Normalization Boundary:** The UI Gateway serves strictly as a read, normalization, and projection layer isolating the browser from backend filesystem and process dependencies.
2. **No Hallucinated / Mock Data:** When underlying data sources are offline, delayed, or degraded, the Gateway returns structured unavailable/stale status payloads rather than fallback mock data.
3. **Explicit Missing Telemetry Semantics:**
   - `null`: Represents unobserved, uncollected, or unavailable data from the producer.
   - `0`: Represents an explicitly measured zero value (e.g. 0% CPU, 0 bytes RX). Zero is never used as a default placeholder.
4. **Health Classification Thresholds:**
   - `healthy`: Container is running, passing health check, and `health_score >= 90`.
   - `degraded`: Container is running and `50 <= health_score < 90` (or failing health check with score $\ge 50$).
   - `unhealthy`: Container has `health_score < 50` OR is stopped/paused/non-running.
5. **Partial Availability Preservation:** The gateway health status (`GET /api/laptop1/health`) reflects overall gateway availability if at least one authoritative Laptop 1 source is available. Stale frontend projections maintain `frontendData.available = true` with `freshness = "stale"`.
6. **Strict Query Parameter Validation:** All numeric query parameters (`limit`, `offset`, `cursor`) and enum filters (`window`, `metric`) are strictly validated. Non-numeric or out-of-bound values trigger immediate structured HTTP 400 errors instead of propagating `NaN` or unconstrained queries.
7. **Security & Whitelisting:** Strict path whitelisting prevents directory traversal. No raw backend Windows filesystem paths or secrets are exposed.

---

## Standard Error Formats

### 1. HTTP 400 Bad Request
Triggered by invalid query parameters or unparseable formats:
```json
{
  "error": "Query parameter 'limit' must be a positive integer, received 'abc'",
  "code": "INVALID_QUERY_PARAM"
}
```
Specific error codes:
* `INVALID_QUERY_PARAM`: For non-integer or out-of-range numeric query parameters (`limit`, `offset`, `cursor`).
* `INVALID_WINDOW`: For unsupported time windows (supported: `1m`, `5m`, `15m`, `30m`, `1h`).
* `INVALID_METRIC`: For unsupported metric projections (supported: `cpu`, `memory`, `networkRx`, `networkTx`).

### 2. HTTP 404 Not Found
Triggered when requesting a resource (service, incident, evidence) with an unrecognized ID:
```json
{
  "error": "Service not found",
  "serviceId": "non-existent-service"
}
```

---

## Live Event Stream (Server-Sent Events)

### Endpoint: `GET /api/laptop1/events`
* **Status:** `IMPLEMENTED` (Phase 3 SSE)
* **Headers:**
  - `Content-Type: text/event-stream`
  - `Cache-Control: no-cache, no-transform`
  - `Connection: keep-alive`
  - `X-Accel-Buffering: no`
* **Retry Hint:** `retry: 1000\n\n`
* **Heartbeat:** Comment frame `: heartbeat\n\n` emitted every 15 seconds.
* **Ring Buffer Size:** 512 events.
* **Gateway Instance ID Strategy:** Random per-process hex ID (e.g. `gw-c35c9992`).
* **Sequence Numbers:** Monotonically increasing 1-indexed integers per gateway process.
* **Event ID Format:** `<gatewayInstanceId>:<sequence>` (e.g. `gw-c35c9992:42`).

### Event Envelope
```ts
interface Laptop1Event<T = any> {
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

### Supported Event Types
| Event Type | Trigger | Payload |
|---|---|---|
| `stream.ready` | Sent immediately upon client connection / handshake | `{ gatewayInstanceId, latestSequence, connectedAt, replayApplied, resyncRequired }` |
| `stream.resync_required` | Sent when `Last-Event-ID` has instance mismatch or sequence was evicted from buffer | `{ gatewayInstanceId, requestedLastEventId, reason }` |
| `laptop1.health.updated` | Overall health state or freshness tier transitioned | Full `UiHealthResponse` |
| `laptop1.pipeline.updated` | Integration service or status projection state changed | Full `UiPipelineResponse` |
| `system.summary.updated` | System health score, service counts, or warnings updated | Full `SystemSummary` |
| `infrastructure.updated` | One or more infrastructure services modified | Array of normalized services |
| `infrastructure.service.updated` | Single infrastructure service modified (CPU/mem/score) | Single normalized service object |
| `topology.updated` | Canonical graph structure modified (added/removed nodes/deps) | Full `TopologyGraph` |
| `telemetry.point` | Genuinely new timeseries point appended | `{ timestamp, container, cpu, memory, networkRx, networkTx }` |
| `health_history.point` | Genuinely new health history point appended | `{ timestamp, score }` |
| `incident.created` | New canonical incident observed | Normalized incident item |
| `incident.updated` | Existing incident severity/count/evidence updated | Normalized incident item |
| `phase3.debate.turn` | Live Phase 3 debate turn/score/veto/tier event from Laptop 2 (`autosre.phase3.debate.turn.v1`) | `{ seq, stream_type, agent?, iteration?, root_cause?, confidence?, ... , correlationId, incidentId }` |
| `phase4.stage` | Live Phase 4 shadow stage event from Laptop 2 (`autosre.phase4.stage.v1`) | `{ seq, stream_type: "phase4_stage", stage, status, reason_code, duration_ms, attempted, correlationId, incidentId }` |

### Reconnect & Replay Semantics (Last-Event-ID)
When a browser reconnects with HTTP header `Last-Event-ID: <gatewayInstanceId>:<sequence>` (or query parameter `lastEventId`), the gateway strictly evaluates the request:

1. **Format Validation:**
   - Must match `<gateway-instance-id>:<non-negative integer sequence>` exactly (e.g. `gw-c35c9992:42`).
   - If malformed (e.g. missing colon, non-numeric sequence, negative integer, extra colons), the gateway sends `stream.resync_required` with `reason: "invalid_last_event_id"`.
2. **Gateway Instance Verification:**
   - If the instance ID does not match the active gateway process (e.g. gateway restarted or switched instances), the gateway sends `stream.resync_required` with `reason: "gateway_instance_mismatch"`.
3. **Future Sequence Check:**
   - If `sequence > currentSequence` of the gateway instance, the gateway rejects the invalid replay point with `stream.resync_required` and `reason: "sequence_ahead_of_gateway"`.
4. **Exact Synchronization:**
   - If `sequence === currentSequence`, the client is fully up to date; zero events are replayed, and `stream.ready` is emitted with `replayApplied: true, resyncRequired: false`.
5. **Missed Event Replay:**
   - If `sequence < currentSequence` and the sequence is retained within the 512-event ring buffer, all missed events (`sequence > requestedSequence`) are replayed in exact chronological order, followed by `stream.ready` with `replayApplied: true`.
6. **Ring Buffer Eviction:**
   - If `sequence < oldestRetainedSequence - 1`, the requested event has been evicted from memory; the gateway emits `stream.resync_required` with `reason: "event_evicted_from_buffer"`.

In all resync scenarios, the client receives `stream.ready` with `resyncRequired: true, replayApplied: false`, instructing the frontend to re-fetch `/api/system/snapshot`.

### Recommended Frontend Bootstrap Pattern
```text
1. Call GET /api/system/snapshot to hydrate complete initial state.
2. Open SSE stream GET /api/laptop1/events.
3. Apply incremental events to local state cache.
4. On receiving event stream.resync_required:
     Re-fetch GET /api/system/snapshot to re-converge state.
```

---

## Authoritative REST Endpoint Specifications

### 1. Laptop 1 Health
* **Route:** `GET /api/laptop1/health`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/status.json` + Loopback Integration Service (`http://127.0.0.1:8102/readyz`, `/healthz`)
* **Parameters:** None
* **Payload Bounds:** $\approx 280\text{ B}$
* **Response Contract:**
  ```json
  {
    "available": true,
    "frontendData": {
      "available": true,
      "freshness": "fresh",
      "generatedAt": "2026-09-02T13:20:07Z"
    },
    "pipeline": {
      "available": true,
      "alive": true,
      "ready": true,
      "phase2Ready": true
    },
    "stream": {
      "available": true,
      "clientCount": 1,
      "gatewayInstanceId": "gw-c35c9992"
    },
    "meta": {
      "servedAt": "2026-09-02T13:45:00.000Z"
    }
  }
  ```

---

### 2. Laptop 1 Pipeline Details
* **Route:** `GET /api/laptop1/pipeline`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:**
  1. Integration Service (`http://127.0.0.1:8102/status`, `/readyz`, `/health`)
  2. Fallback: `runtime/status_bar/pipeline/current.json`
* **Response Contract (Fallback Mode):**
  ```json
  {
    "available": true,
    "alive": null,
    "ready": true,
    "phase2Ready": null,
    "lastRunId": "run_1cc8c50fedac4ccda230da286fdd0778",
    "lastRunStatus": "SUCCEEDED",
    "lastRunFinishedAt": "2026-09-01T10:02:44Z",
    "runStatusCounts": { "SUCCEEDED": 1 },
    "queueDepth": 0,
    "readiness": {
      "status": "ready",
      "contractsValid": null,
      "phase2FrozenFilesValid": null,
      "databaseReady": null,
      "chromaReady": null,
      "embeddingModelWarm": null,
      "phase2Tag": null,
      "phase2Commit": null
    },
    "latestResultCount": null,
    "source": "status_projection",
    "generatedAt": "2026-09-01T10:02:44Z",
    "servedAt": "2026-09-02T14:10:00.000Z",
    "freshness": "delayed"
  }
  ```

---

### 3. System Summary
* **Route:** `GET /api/system/summary`
* **Status:** `IMPLEMENTED`
* **Authoritative Source:** `laptop1/frontend_data/status.json`

---

### 4. Infrastructure Overview
* **Route:** `GET /api/infrastructure`
* **Status:** `IMPLEMENTED`

---

### 5. Infrastructure Service Detail
* **Route:** `GET /api/infrastructure/:serviceId`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/status.json` + `laptop1/frontend_data/raw_telemetry.json`

---

### 6. Canonical Topology Graph
* **Route:** `GET /api/topology`
* **Status:** `IMPLEMENTED`

---

### 7. Telemetry Timeseries
* **Route:** `GET /api/telemetry/timeseries`
* **Status:** `IMPLEMENTED`
* **Parameters:** `limit`, `service`, `window` (`1m`, `5m`, `15m`, `30m`, `1h`), `metric` (`cpu`, `memory`, `networkRx`, `networkTx`).

---

### 8. Telemetry Health History
* **Route:** `GET /api/telemetry/health-history`
* **Status:** `IMPLEMENTED`

---

### 9. Incidents List
* **Route:** `GET /api/incidents`
* **Status:** `IMPLEMENTED`

---

### 10. Incident Detail
* **Route:** `GET /api/incidents/:id`
* **Status:** `IMPLEMENTED`

---

### 11. Incident Evidence
* **Route:** `GET /api/incidents/:id/evidence`
* **Status:** `IMPLEMENTED`

---

### 12. System Snapshot (Hydration Composite)
* **Route:** `GET /api/system/snapshot`
* **Status:** `IMPLEMENTED`

---

## Explicitly Unimplemented / Future Domains

| Proposed Endpoint / Domain | Status | Authoritative Owner | Notes |
|---|---|---|---|
| `GET /api/incidents/:id/diagnosis` | **NOT IMPLEMENTED** | Phase 4 Multi-Agent Debate Engine | Diagnosis is synthesized by LLM agents. Laptop 1 provides evidence and telemetry only. |
| `GET /api/incidents/:id/hypotheses` | **NOT IMPLEMENTED** | Phase 4 Multi-Agent Debate Engine | Hypotheses are dynamically formed during multi-agent debate. |
| **Debate Layer** | **FUTURE (Phase 4)** | Multi-Agent RCA | Executed on Laptop 2. |
| **Shadow Sandbox** | **FUTURE (Phase 4)** | Hybrid Defensive Shell | Executed on Laptop 2. |
| **RL Matcher** | **FUTURE (Phase 4)** | Reinforcement Learning | Executed on Laptop 2. |
| **Remediation Execution** | **FUTURE (Phase 4)** | MCP Action Executor | Protected by semantic veto and sandbox routing. |