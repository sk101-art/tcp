# UI Gateway REST API Documentation

**Version:** 2.2.0\
**Base URL:** `/api`\
**Target Environment:** Laptop 1 → UI Gateway Boundary  
**Status:** COMPLETE (Phase 2.2 Corrected)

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

## Authoritative Endpoint Specifications

### 1. Laptop 1 Health
* **Route:** `GET /api/laptop1/health`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/status.json` + Loopback Integration Service (`http://127.0.0.1:8102/readyz`, `/healthz`)
* **Parameters:** None
* **Payload Bounds:** $\approx 230\text{ B}$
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
    "meta": {
      "servedAt": "2026-09-02T13:45:00.000Z"
    }
  }
  ```
* **Freshness Policy:** Operational tier (`fresh` < 15s, `delayed` 15–30s, `stale` > 30s).
* **Errors:** `500 Internal Server Error` on unexpected gateway failure.

---

### 2. Laptop 1 Pipeline Details
* **Route:** `GET /api/laptop1/pipeline`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:**
  1. Integration Service (`http://127.0.0.1:8102/status`, `/readyz`, `/health`, `/internal/v1/jobs/{run_id}`)
  2. Fallback: `runtime/status_bar/pipeline/current.json`
* **Parameters:** None
* **Payload Bounds:** $\approx 640\text{ B}$
* **Readiness & Liveness Value Semantics:**
  - `true`: Explicitly verified by subsystem check.
  - `false`: Explicitly verified failure.
  - `null`: Unavailable / not observed / unproven by the active data source.
* **Response Contract (Live Integration API):**
  ```json
  {
    "available": true,
    "alive": true,
    "ready": true,
    "phase2Ready": true,
    "lastRunId": "run_08003acf26dd413bb642e71e37d8dcc4",
    "lastRunStatus": "SUCCEEDED",
    "lastRunFinishedAt": "2026-09-01T10:02:44Z",
    "runStatusCounts": {
      "SUCCEEDED": 5,
      "PHASE3_INPUTS_READY": 3
    },
    "queueDepth": 0,
    "readiness": {
      "status": "ready",
      "contractsValid": true,
      "phase2FrozenFilesValid": true,
      "databaseReady": true,
      "chromaReady": true,
      "embeddingModelWarm": true,
      "phase2Tag": "laptop1-phase2-v1.0",
      "phase2Commit": "cffb15e"
    },
    "latestResultCount": 14,
    "source": "integration_api",
    "generatedAt": "2026-09-02T13:45:00Z",
    "servedAt": "2026-09-02T13:45:00.000Z",
    "freshness": "fresh"
  }
  ```
* **Response Contract (Status Bar Projection Fallback):**
  *(When integration API is offline, `alive` and unproven subsystem fields return `null`)*
  ```json
  {
    "available": true,
    "alive": null,
    "ready": true,
    "phase2Ready": null,
    "lastRunId": "run_1cc8c50fedac4ccda230da286fdd0778",
    "lastRunStatus": "SUCCEEDED",
    "lastRunFinishedAt": "2026-09-01T10:02:44Z",
    "runStatusCounts": {
      "SUCCEEDED": 1
    },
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
* **Parameters:** None
* **Payload Bounds:** $\approx 190\text{ B}$
* **Response Contract:**
  ```json
  {
    "healthScore": 95.0,
    "activeWarnings": 1,
    "serviceCount": 7,
    "healthyServiceCount": 6,
    "degradedServiceCount": 1,
    "unhealthyServiceCount": 0,
    "sourceTimestamp": "2026-09-02T13:20:07Z",
    "freshness": "fresh"
  }
  ```

---

### 4. Infrastructure Overview
* **Route:** `GET /api/infrastructure`
* **Status:** `IMPLEMENTED`
* **Authoritative Source:** `laptop1/frontend_data/status.json`
* **Parameters:** None
* **Payload Bounds:** $\approx 1.7\text{ KB}$ (7 core containers)
* **Response Contract:** Array of service status objects:
  ```json
  [
    {
      "id": "payment-service",
      "name": "payment-service",
      "dockerStatus": "running",
      "healthCheck": "healthy",
      "healthScore": 70.0,
      "cpu": 0.66,
      "memory": 56.07,
      "anomalyScore": 39.09,
      "healthState": "degraded",
      "dependencyStates": {
        "otel-collector": "healthy",
        "postgres-db": "healthy"
      }
    }
  ]
  ```

---

### 5. Infrastructure Service Detail
* **Route:** `GET /api/infrastructure/:serviceId`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/status.json` + `laptop1/frontend_data/raw_telemetry.json`
* **Parameters:**
  - `:serviceId` (Path, required) — e.g. `payment-service` or `tcp_aum-payment-service-1`
* **Payload Bounds:** $\approx 420\text{ B}$
* **Response Contract:**
  ```json
  {
    "id": "payment-service",
    "name": "payment-service",
    "dockerStatus": "running",
    "healthCheck": "healthy",
    "healthState": "degraded",
    "healthScore": 70.0,
    "cpuPercent": 0.66,
    "memoryPercent": 56.07,
    "anomalyScore": 39.09,
    "networkRx": 204.92,
    "networkTx": 752.7,
    "startedAt": "2026-09-02T09:15:34.773Z",
    "exitCode": 0,
    "dependencyStates": {
      "otel-collector": "healthy",
      "postgres-db": "healthy"
    },
    "lastUpdated": "2026-09-02T13:20:07Z",
    "freshness": "fresh"
  }
  ```
* **Missing Telemetry Behavior:** If raw telemetry container is unavailable, `networkRx`, `networkTx`, `startedAt`, and `exitCode` are returned as `null` (not default 0).
* **Errors:** `404 Not Found` if the service name does not match any known container.

---

### 6. Canonical Topology Graph
* **Route:** `GET /api/topology`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/docker-compose.yml` (structure) + `laptop1/frontend_data/status.json` (live overlay)
* **Parameters:** None
* **Payload Bounds:** $\approx 2.9\text{ KB}$
* **Response Contract:**
  ```json
  {
    "nodes": [
      {
        "id": "api-gateway",
        "name": "api-gateway",
        "type": "edge-routing-and-rate-limiting",
        "status": "healthy",
        "healthScore": 100.0,
        "cpu": 0.19,
        "mem": 69.54,
        "anomalyScore": 0.0
      },
      {
        "id": "unobserved-service",
        "name": "unobserved-service",
        "type": "microservice",
        "status": "unknown",
        "healthScore": null,
        "cpu": null,
        "mem": null,
        "anomalyScore": null
      }
    ],
    "edges": [
      {
        "source": "api-gateway",
        "target": "payment-service",
        "status": "healthy"
      }
    ],
    "meta": {
      "source": "docker-compose"
    }
  }
  ```

---

### 7. Telemetry Timeseries
* **Route:** `GET /api/telemetry/timeseries`
* **Status:** `IMPLEMENTED`
* **Authoritative Source:** `laptop1/frontend_data/time_series.json`
* **Parameters:**
  - `limit` (Query, optional, default: 100, min: 1, max: 1000). Values > 1000 are clamped to 1000. Non-positive or non-integer values return HTTP 400.
  - `service` (Query, optional) — filter by container name
  - `window` (Query, optional) — supported values: `1m`, `5m`, `15m`, `30m`, `1h`. Uses newest timestamp in dataset as reference. Invalid values return HTTP 400.
  - `metric` (Query, optional) — supported values: `cpu`, `memory`, `networkRx`, `networkTx`. Invalid values return HTTP 400.
* **Payload Bounds:** $\approx 6\text{ KB}$ for 50 points; capped at 1000 points max.
* **Response Contract (All metrics):**
  ```json
  [
    {
      "timestamp": "2026-09-02T12:20:39Z",
      "container": "payment-service",
      "cpu": 7.14,
      "memory": 55.3,
      "networkTx": 636.75,
      "networkRx": 82.22
    }
  ]
  ```
* **Response Contract (Single metric projection, e.g. `?metric=cpu`):**
  ```json
  [
    {
      "timestamp": "2026-09-02T12:20:39Z",
      "container": "payment-service",
      "cpu": 7.14
    }
  ]
  ```

---

### 8. Telemetry Health History
* **Route:** `GET /api/telemetry/health-history`
* **Status:** `IMPLEMENTED`
* **Authoritative Source:** `laptop1/frontend_data/analytics.json`
* **Parameters:**
  - `limit` (Query, optional, default: 100, min: 1, max: 200). Values > 200 are clamped to 200. Non-positive or non-integer values return HTTP 400.
* **Payload Bounds:** $\approx 2.5\text{ KB}$ (50 points)
* **Response Contract:**
  ```json
  [
    {
      "timestamp": "2026-09-02T13:20:07Z",
      "score": 95.0
    }
  ]
  ```

---

### 9. Incidents List
* **Route:** `GET /api/incidents`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/processed_incidents.json` (fallback: `unified_master_dataset.json`)
* **Parameters:**
  - `limit` (Query, optional, default: 50, min: 1, max: 200). Values > 200 are clamped to 200. Non-positive or non-integer values return HTTP 400.
  - `offset` (Query, optional, default: 0, min: 0). Negative or non-integer values return HTTP 400.
  - `cursor` (Query, optional, min: 0). Negative or non-integer values return HTTP 400.
  - `service` (Query, optional) — filter by target service
  - `severity` (Query, optional) — filter by CRITICAL, HIGH, MEDIUM, LOW
  - `status` (Query, optional)
  - `since` (Query, optional) — ISO timestamp lower bound
* **Payload Bounds:** $\approx 9.3\text{ KB}$ (10 incidents page)
* **Response Contract:**
  ```json
  {
    "data": [
      {
        "id": "order-service_51",
        "targetService": "order-service",
        "severity": "LOW",
        "priorityScore": 31.13,
        "occurrenceCount": 10,
        "earliestTimestamp": "2026-09-01T09:38:54Z",
        "latestTimestamp": "2026-09-01T10:02:35Z",
        "logClusterTemplate": "<TIMESTAMP> Connection pool timeout...",
        "serviceHealth": {
          "dockerStatus": "running",
          "healthCheck": "healthy",
          "dependencyStates": {}
        },
        "logSampleCount": 5,
        "metricsSnapshotCount": 3
      }
    ],
    "total": 94,
    "count": 10,
    "limit": 10,
    "offset": 0,
    "hasMore": true,
    "nextOffset": 10,
    "source": "processed_incidents.json",
    "generatedAt": "2026-09-01T10:02:42Z",
    "servedAt": "2026-09-02T13:45:00.000Z",
    "freshness": "delayed"
  }
  ```
* **Freshness Policy:** Batch tier (`fresh` < 60s, `delayed` 60–300s, `stale` > 300s).

---

### 10. Incident Detail
* **Route:** `GET /api/incidents/:id`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/processed_incidents.json` (fallback: `unified_master_dataset.json`)
* **Parameters:**
  - `:id` (Path, required) — canonical incident ID (e.g. `order-service_51`)
* **Payload Bounds:** $\approx 14\text{ KB}$
* **Response Contract:**
  ```json
  {
    "id": "order-service_51",
    "targetService": "order-service",
    "severity": "LOW",
    "priorityScore": 31.13,
    "occurrenceCount": 10,
    "earliestTimestamp": "2026-09-01T09:38:54Z",
    "latestTimestamp": "2026-09-01T10:02:35Z",
    "systemContext": {
      "objective": "Perform automated Multi-Agent Root Cause Analysis (RCA)",
      "environment": "Dockerized Microservices",
      "currentHealthScore": 100.0,
      "activeWarnings": 0
    },
    "infrastructureTopology": {
      "role": "order-processing",
      "downstreamDependencies": ["postgres-db", "otel-collector"],
      "exposedPorts": ["8082:8082"]
    },
    "serviceHealthStatus": {
      "dockerStatus": "running",
      "healthCheck": "healthy",
      "dependencyStates": {}
    },
    "telemetryEvidence": {
      "logClusterTemplate": "...",
      "logSamples": [
        {
          "timestamp": "2026-09-01T09:38:54Z",
          "level": "ERROR",
          "content": "...",
          "traceId": "trace_abc",
          "spanId": "span_xyz"
        }
      ],
      "metricsSnapshot": [
        {
          "timestamp": "2026-09-01T09:38:24Z",
          "cpuPercent": 0.0,
          "memoryUsageBytes": 221459251,
          "memoryUsagePercent": 41.25
        }
      ]
    },
    "injectedChaosContext": {
      "activeInfrastructureMutations": ""
    },
    "source": "processed_incidents.json",
    "generatedAt": "2026-09-01T10:02:42Z",
    "servedAt": "2026-09-02T13:45:00.000Z",
    "freshness": "delayed"
  }
  ```
* **Errors:** `404 Not Found` if incident ID is unrecognized.

---

### 11. Incident Evidence
* **Route:** `GET /api/incidents/:id/evidence`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** `laptop1/frontend_data/processed_incidents.json` (`telemetry_evidence`)
* **Parameters:**
  - `:id` (Path, required)
* **Payload Bounds:** $\approx 15\text{ KB}$
* **Response Contract:**
  ```json
  {
    "incidentId": "order-service_51",
    "evidence": [
      {
        "evidenceId": "ev_tmpl_order-service_51",
        "type": "log_template",
        "timestamp": "2026-09-01T10:02:35Z",
        "service": "order-service",
        "summary": "Mined Log Cluster Template: ...",
        "value": "...",
        "source": "phase1_processor (Drain3)",
        "metadata": {
          "occurrenceCount": 10,
          "severity": "LOW",
          "priorityScore": 31.13
        }
      },
      {
        "evidenceId": "ev_log_order-service_51_0",
        "type": "log_sample",
        "timestamp": "2026-09-01T09:38:54Z",
        "service": "order-service",
        "summary": "Log [ERROR] from order-service",
        "value": "...",
        "source": "continuous_telemetry.py",
        "metadata": {
          "level": "ERROR",
          "traceId": "trace_abc",
          "spanId": "span_xyz"
        }
      },
      {
        "evidenceId": "ev_metric_order-service_51_0",
        "type": "metric_snapshot",
        "timestamp": "2026-09-01T09:38:24Z",
        "service": "order-service",
        "summary": "Metric snapshot for order-service: CPU 0%, Memory 41.25%",
        "value": {
          "cpuPercent": 0.0,
          "memoryUsageBytes": 221459251,
          "memoryUsagePercent": 41.25
        },
        "source": "continuous_telemetry.py",
        "metadata": {}
      }
    ],
    "count": 9,
    "source": "processed_incidents.json",
    "generatedAt": "2026-09-01T10:02:42Z",
    "servedAt": "2026-09-02T13:45:00.000Z",
    "freshness": "delayed"
  }
  ```
* **Errors:** `404 Not Found` if incident ID is unrecognized.

---

### 12. System Snapshot (Hydration Composite)
* **Route:** `GET /api/system/snapshot`
* **Status:** `IMPLEMENTED`
* **Authoritative Sources:** Composite aggregation (`status.json`, `docker-compose.yml`, `time_series.json`, `analytics.json`, `processed_incidents.json`, Integration FastAPI / status projection)
* **Parameters:** None
* **Payload Bounds:** $\approx 14\text{ KB}$
* **Response Contract:**
  ```json
  {
    "laptop1": { ...UiHealthResponse... },
    "pipeline": { ...UiPipelineResponse... },
    "summary": { ...SystemSummary... },
    "infrastructure": [ ...InfrastructureOverview... ],
    "topology": { "nodes": [...], "edges": [...], "meta": {...} },
    "telemetry": {
      "latest": [ ...LatestPointPerContainer... ],
      "summary": { "pointCount": 5000, "containerCount": 7 }
    },
    "healthHistory": [ ...Latest50Points... ],
    "incidents": {
      "totalCount": 94,
      "activeCount": 12,
      "recent": [ ...Top5RecentIncidents... ]
    },
    "meta": {
      "servedAt": "2026-09-02T13:45:00.000Z",
      "version": "1.0.0"
    }
  }
  ```

---

## Explicitly Unimplemented / Future Domains

The following endpoints are **NOT IMPLEMENTED** in Laptop 1 UI Gateway:

| Proposed Endpoint / Domain | Status | Authoritative Owner | Notes |
|---|---|---|---|
| `GET /api/incidents/:id/diagnosis` | **NOT IMPLEMENTED** | Phase 3 Multi-Agent Debate Engine | Diagnosis is synthesized by LLM agents (Optimist, Critic, Fact-Checker). Laptop 1 provides evidence and prompts only. |
| `GET /api/incidents/:id/hypotheses` | **NOT IMPLEMENTED** | Phase 3 Multi-Agent Debate Engine | Hypotheses are dynamically formed during multi-agent debate. |
| `GET /api/laptop1/events` (SSE) | **FUTURE (Phase 3)** | Event Streaming Protocol | Will be implemented with sequences, `Last-Event-ID`, reconnect, and bounded replay in Phase 3. |
| **Debate Layer** | **FUTURE (Phase 3)** | Multi-Agent RCA | Executed on Laptop 2. |
| **Shadow Sandbox** | **FUTURE (Phase 4)** | Hybrid Defensive Shell | Executed on Laptop 2. |
| **RL Matcher** | **FUTURE (Phase 4)** | Reinforcement Learning | Executed on Laptop 2. |
| **Remediation Execution** | **FUTURE (Phase 4)** | MCP Action Executor | Protected by semantic veto and sandbox routing. |