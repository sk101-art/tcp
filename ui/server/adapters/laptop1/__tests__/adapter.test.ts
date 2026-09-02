import { describe, it, expect, vi } from "vitest";
import { calculateFreshness } from "../freshness";
import {
  parseLaptop1Status,
  parseRawTelemetry,
  parseTimeSeries,
  parseAnalytics,
  parseProcessedIncidents,
  parseStatusBarPipeline,
} from "../schemas";
import {
  mapHealthResponse,
  mapPipelineResponse,
  mapSystemSummary,
  mapInfrastructure,
  mapInfrastructureDetail,
  mapTopology,
  mapTimeSeries,
  mapHealthHistory,
  mapIncidentList,
  mapIncidentDetail,
  mapIncidentEvidence,
  mapSystemSnapshot,
  normalizeServiceName,
} from "../mapper";
import {
  parsePositiveIntQuery,
  parseNonNegativeIntQuery,
  parseWindowQuery,
  parseMetricQuery,
} from "../validation";

describe("Laptop 1 Adapter Test Suite", () => {
  describe("Freshness calculation", () => {
    it("should return fresh for < 15s in operational tier", () => {
      const now = Date.now();
      const freshTime = new Date(now - 5000).toISOString();
      expect(calculateFreshness(freshTime, "operational")).toBe("fresh");
    });

    it("should return delayed for 15-30s in operational tier", () => {
      const now = Date.now();
      const delayedTime = new Date(now - 20000).toISOString();
      expect(calculateFreshness(delayedTime, "operational")).toBe("delayed");
    });

    it("should return stale for > 30s in operational tier", () => {
      const now = Date.now();
      const staleTime = new Date(now - 40000).toISOString();
      expect(calculateFreshness(staleTime, "operational")).toBe("stale");
    });

    it("should return fresh for < 60s in batch tier", () => {
      const now = Date.now();
      const freshTime = new Date(now - 45000).toISOString();
      expect(calculateFreshness(freshTime, "batch")).toBe("fresh");
    });

    it("should return delayed for 60s-300s in batch tier", () => {
      const now = Date.now();
      const delayedTime = new Date(now - 120000).toISOString();
      expect(calculateFreshness(delayedTime, "batch")).toBe("delayed");
    });

    it("should return stale for > 300s in batch tier", () => {
      const now = Date.now();
      const staleTime = new Date(now - 400000).toISOString();
      expect(calculateFreshness(staleTime, "batch")).toBe("stale");
    });

    it("should handle null or invalid timestamps gracefully", () => {
      expect(calculateFreshness(null)).toBe("stale");
      expect(calculateFreshness(undefined)).toBe("stale");
      expect(calculateFreshness("invalid-date")).toBe("stale");
    });
  });

  describe("Schemas & Parsers", () => {
    it("should parse valid status.json", () => {
      const valid = JSON.stringify({
        timestamp: "2026-09-01T10:02:45Z",
        system_health_score: 100,
        active_warnings: 0,
        services: [],
      });
      expect(parseLaptop1Status(valid)).not.toBeNull();
    });

    it("should reject malformed status JSON", () => {
      expect(parseLaptop1Status("invalid")).toBeNull();
      expect(parseLaptop1Status("{}")).toBeNull();
      expect(parseLaptop1Status("null")).toBeNull();
    });

    it("should parse valid raw_telemetry.json", () => {
      const valid = JSON.stringify({
        generated_at: "2026-09-01T10:02:45Z",
        containers: [
          {
            name: "payment-service",
            status: "running",
            health: "healthy",
            cpu_percent: 1.2,
            memory_percent: 45.0,
            network_rx_rate: 100.5,
            network_tx_rate: 200.5,
            anomaly_score: 0.0,
            active_warnings: 0,
            started_at: "2026-09-01T09:00:00Z",
            finished_at: null,
            exit_code: 0,
            memory_usage_bytes: 1000000,
            memory_limit_bytes: 2000000,
            network_rx_bytes: 500000,
            network_tx_bytes: 600000,
          },
        ],
      });
      const parsed = parseRawTelemetry(valid);
      expect(parsed).not.toBeNull();
      expect(parsed?.containers.length).toBe(1);
    });

    it("should parse valid processed_incidents.json", () => {
      const valid = JSON.stringify({
        generated_at: "2026-09-01T10:02:45Z",
        incidents: [
          {
            incident_event: {
              incident_id: "api-gateway_37",
              target_service: "api-gateway",
              priority_score: 25.5,
              severity: "LOW",
              occurrence_count: 5,
            },
            telemetry_evidence: {
              log_cluster_template: "Error in gateway",
              log_samples: [],
              metrics_snapshot: [],
            },
          },
        ],
      });
      const parsed = parseProcessedIncidents(valid);
      expect(parsed).not.toBeNull();
      expect(parsed?.incidents.length).toBe(1);
    });

    it("should parse valid status bar pipeline current.json", () => {
      const valid = JSON.stringify({
        state: "SUCCEEDED",
        observed_at: "2026-09-01T10:02:44Z",
        run_id: "run_12345",
        service_ready: true,
      });
      const parsed = parseStatusBarPipeline(valid);
      expect(parsed).not.toBeNull();
      expect(parsed?.state).toBe("SUCCEEDED");
      expect(parsed?.run_id).toBe("run_12345");
    });
  });

  describe("Fix 1: Pipeline Fallback Readiness Semantics", () => {
    it("should map integration data when online and fully ready", () => {
      const integrationData = {
        alive: true,
        ready: true,
        phase2Ready: true,
        lastRunId: "run_abc",
        lastRunStatus: "SUCCEEDED",
        lastRunFinishedAt: "2026-09-01T10:00:00Z",
        runStatusCounts: { SUCCEEDED: 5, FAILED: 1 },
        queueDepth: 0,
        contractsValid: true,
        phase2FrozenFilesValid: true,
        databaseReady: true,
        chromaReady: true,
        embeddingModelWarm: true,
        latestResultCount: 14,
        uptimeSeconds: 3600,
        checkedAt: new Date().toISOString(),
        status: "ready",
        phase2Tag: "v1.0.0",
        phase2Commit: "cffb15e",
      };

      const res = mapPipelineResponse(integrationData, null);
      expect(res.available).toBe(true);
      expect(res.alive).toBe(true);
      expect(res.ready).toBe(true);
      expect(res.phase2Ready).toBe(true);
      expect(res.readiness.contractsValid).toBe(true);
      expect(res.readiness.databaseReady).toBe(true);
      expect(res.source).toBe("integration_api");
    });

    it("regression test: status projection fallback must NOT fabricate unproven readiness fields", () => {
      const statusBarData = {
        state: "SUCCEEDED",
        observed_at: "2026-09-01T10:02:44Z",
        run_id: "run_proj_123",
        service_ready: true,
      };

      const res = mapPipelineResponse(null, statusBarData);
      expect(res.available).toBe(true);
      expect(res.source).toBe("status_projection");
      expect(res.lastRunId).toBe("run_proj_123");
      expect(res.lastRunStatus).toBe("SUCCEEDED");
      expect(res.lastRunFinishedAt).toBe("2026-09-01T10:02:44Z");

      // Verify Fix 1: unsupported readiness fields are strictly null / not fabricated
      expect(res.phase2Ready).toBeNull();
      expect(res.readiness.contractsValid).toBeNull();
      expect(res.readiness.phase2FrozenFilesValid).toBeNull();
      expect(res.readiness.databaseReady).toBeNull();
      expect(res.readiness.chromaReady).toBeNull();
      expect(res.readiness.embeddingModelWarm).toBeNull();
      expect(res.readiness.phase2Tag).toBeNull();
      expect(res.readiness.phase2Commit).toBeNull();

      // Explicit service_ready semantics preserved
      expect(res.ready).toBe(true);
    });

    it("status projection fallback with service_ready=false reports ready=false", () => {
      const statusBarData = {
        state: "FAILED",
        observed_at: "2026-09-01T10:02:44Z",
        run_id: "run_proj_fail",
        service_ready: false,
      };

      const res = mapPipelineResponse(null, statusBarData);
      expect(res.ready).toBe(false);
      expect(res.phase2Ready).toBeNull();
      expect(res.readiness.status).toBe("FAILED");
      expect(res.readiness.databaseReady).toBeNull();
    });

    it("should return structured unavailable when all pipeline sources offline", () => {
      const res = mapPipelineResponse(null, null);
      expect(res.available).toBe(false);
      expect(res.alive).toBe(false);
      expect(res.ready).toBe(false);
      expect(res.phase2Ready).toBe(false);
      expect(res.readiness.contractsValid).toBe(false);
      expect(res.source).toBe("none");
    });
  });

  describe("Fix 2: Timeseries window and metric filtering", () => {
    const baseTime = 1756720000000; // Reference timestamp in ms
    const mockPoints = [
      {
        timestamp: new Date(baseTime - 30 * 60 * 1000).toISOString(), // 30m ago
        container: "payment-service",
        cpu_percent: 10.0,
        memory_percent: 50.0,
        network_tx: 100,
        network_rx: 200,
      },
      {
        timestamp: new Date(baseTime - 10 * 60 * 1000).toISOString(), // 10m ago
        container: "payment-service",
        cpu_percent: 20.0,
        memory_percent: 55.0,
        network_tx: 150,
        network_rx: 250,
      },
      {
        timestamp: new Date(baseTime - 3 * 60 * 1000).toISOString(), // 3m ago
        container: "payment-service",
        cpu_percent: 30.0,
        memory_percent: 60.0,
        network_tx: 200,
        network_rx: 300,
      },
      {
        timestamp: new Date(baseTime).toISOString(), // Now (max timestamp)
        container: "payment-service",
        cpu_percent: 40.0,
        memory_percent: 65.0,
        network_tx: 250,
        network_rx: 350,
      },
    ];

    it("should filter points by valid 5m window", () => {
      const res = mapTimeSeries(mockPoints, { window: "5m" });
      // Only points within last 5m (3m ago and now) should match
      expect(res.length).toBe(2);
      expect(res[0].cpu).toBe(30.0);
      expect(res[1].cpu).toBe(40.0);
    });

    it("should filter points by valid 15m window", () => {
      const res = mapTimeSeries(mockPoints, { window: "15m" });
      // 10m ago, 3m ago, and now match
      expect(res.length).toBe(3);
    });

    it("should project only CPU metric when metric=cpu", () => {
      const res = mapTimeSeries(mockPoints, { metric: "cpu" });
      expect(res.length).toBe(4);
      expect(res[0]).toHaveProperty("cpu");
      expect(res[0]).not.toHaveProperty("memory");
      expect(res[0]).not.toHaveProperty("networkRx");
      expect(res[0]).not.toHaveProperty("networkTx");
      expect(res[0].cpu).toBe(10.0);
    });

    it("should project only Memory metric when metric=memory", () => {
      const res = mapTimeSeries(mockPoints, { metric: "memory" });
      expect(res[0]).toHaveProperty("memory");
      expect(res[0]).not.toHaveProperty("cpu");
      expect(res[0].memory).toBe(50.0);
    });

    it("should project only networkRx metric when metric=networkRx", () => {
      const res = mapTimeSeries(mockPoints, { metric: "networkRx" });
      expect(res[0]).toHaveProperty("networkRx");
      expect(res[0]).not.toHaveProperty("cpu");
      expect(res[0].networkRx).toBe(200);
    });

    it("should project only networkTx metric when metric=networkTx", () => {
      const res = mapTimeSeries(mockPoints, { metric: "networkTx" });
      expect(res[0]).toHaveProperty("networkTx");
      expect(res[0]).not.toHaveProperty("cpu");
      expect(res[0].networkTx).toBe(100);
    });

    it("should return all telemetry fields when metric is omitted", () => {
      const res = mapTimeSeries(mockPoints, {});
      expect(res[0]).toHaveProperty("cpu");
      expect(res[0]).toHaveProperty("memory");
      expect(res[0]).toHaveProperty("networkRx");
      expect(res[0]).toHaveProperty("networkTx");
    });
  });

  describe("Fix 3: Strict Query Validation", () => {
    it("should validate positive int queries (limit)", () => {
      expect(parsePositiveIntQuery("10", "limit", 50).value).toBe(10);
      expect(parsePositiveIntQuery(undefined, "limit", 50).value).toBe(50);
      expect(parsePositiveIntQuery("5000", "limit", 50, 1000).value).toBe(1000); // Clamped

      expect(parsePositiveIntQuery("abc", "limit", 50).error).toBeDefined();
      expect(parsePositiveIntQuery("0", "limit", 50).error).toBeDefined();
      expect(parsePositiveIntQuery("-5", "limit", 50).error).toBeDefined();
    });

    it("should validate non-negative int queries (offset / cursor)", () => {
      expect(parseNonNegativeIntQuery("0", "offset", 0).value).toBe(0);
      expect(parseNonNegativeIntQuery("15", "offset", 0).value).toBe(15);
      expect(parseNonNegativeIntQuery(undefined, "offset", 0).value).toBe(0);

      expect(parseNonNegativeIntQuery("-1", "offset", 0).error).toBeDefined();
      expect(
        parseNonNegativeIntQuery("invalid", "offset", 0).error
      ).toBeDefined();
    });

    it("should validate window queries", () => {
      expect(parseWindowQuery("1m").value).toBe("1m");
      expect(parseWindowQuery("5m").value).toBe("5m");
      expect(parseWindowQuery("15m").value).toBe("15m");
      expect(parseWindowQuery("30m").value).toBe("30m");
      expect(parseWindowQuery("1h").value).toBe("1h");
      expect(parseWindowQuery(undefined).value).toBeUndefined();

      expect(parseWindowQuery("2h").error).toBeDefined();
      expect(parseWindowQuery("invalid").error).toBeDefined();
    });

    it("should validate metric queries", () => {
      expect(parseMetricQuery("cpu").value).toBe("cpu");
      expect(parseMetricQuery("memory").value).toBe("memory");
      expect(parseMetricQuery("networkRx").value).toBe("networkRx");
      expect(parseMetricQuery("networkTx").value).toBe("networkTx");
      expect(parseMetricQuery(undefined).value).toBeUndefined();

      expect(parseMetricQuery("latency").error).toBeDefined();
      expect(parseMetricQuery("rps").error).toBeDefined();
    });
  });

  describe("Infrastructure & Service Detail mapper", () => {
    const mockStatus = {
      timestamp: new Date().toISOString(),
      system_health_score: 95.0,
      active_warnings: 1,
      services: [
        {
          name: "payment-service",
          docker_status: "running",
          health_check: "healthy",
          cpu_percent: 1.5,
          memory_percent: 55.0,
          anomaly_score: 0.0,
          health_score: 95.0,
          dependency_states: { "postgres-db": "healthy" },
        },
        {
          name: "auth-service",
          docker_status: "running",
          health_check: "healthy",
          cpu_percent: 0.5,
          memory_percent: 85.0,
          anomaly_score: 10.0,
          health_score: 65.0,
          dependency_states: { redis: "healthy" },
        },
      ],
    };

    const mockRaw = {
      generated_at: new Date().toISOString(),
      containers: [
        {
          name: "payment-service",
          status: "running",
          health: "healthy",
          started_at: "2026-09-01T08:00:00Z",
          finished_at: null,
          exit_code: 0,
          cpu_percent: 1.5,
          memory_usage_bytes: 300000000,
          memory_limit_bytes: 500000000,
          memory_percent: 55.0,
          network_rx_bytes: 1000,
          network_tx_bytes: 2000,
          network_rx_rate: 150.2,
          network_tx_rate: 350.4,
          anomaly_score: 0.0,
          active_warnings: 0,
        },
      ],
    };

    it("should map infrastructure list correctly", () => {
      const list = mapInfrastructure(mockStatus);
      expect(list.length).toBe(2);
      expect(list[0].id).toBe("payment-service");
      expect(list[0].healthState).toBe("healthy");
      expect(list[1].healthState).toBe("degraded");
    });

    it("should return detailed service information for a known service", () => {
      const detail = mapInfrastructureDetail(
        mockStatus,
        mockRaw,
        "payment-service"
      );
      expect(detail).not.toBeNull();
      expect(detail?.id).toBe("payment-service");
      expect(detail?.networkRx).toBe(150.2);
      expect(detail?.networkTx).toBe(350.4);
      expect(detail?.startedAt).toBe("2026-09-01T08:00:00Z");
      expect(detail?.healthState).toBe("healthy");
    });

    it("should normalize service names with prefix when querying detail", () => {
      const detail = mapInfrastructureDetail(
        mockStatus,
        mockRaw,
        "tcp_aum-payment-service-1"
      );
      expect(detail).not.toBeNull();
      expect(detail?.id).toBe("payment-service");
    });

    it("should return null for unknown service", () => {
      const detail = mapInfrastructureDetail(
        mockStatus,
        mockRaw,
        "unknown-service"
      );
      expect(detail).toBeNull();
    });
  });

  describe("Incidents mapper", () => {
    const mockIncidentsData = {
      generated_at: new Date().toISOString(),
      incidents: [
        {
          earliest_ts: "2026-09-01T09:00:00Z",
          latest_ts: "2026-09-01T10:00:00Z",
          system_context: {
            objective: "Perform RCA",
            environment: "Docker",
            current_health_score: 80.0,
            active_warnings: 2,
          },
          incident_event: {
            incident_id: "postgres-db_84",
            target_service: "postgres-db",
            priority_score: 85.5,
            severity: "HIGH",
            occurrence_count: 12,
          },
          infrastructure_topology: {
            role: "database",
            downstream_dependencies: [],
            exposed_ports: ["5432:5432"],
          },
          service_health_status: {
            docker_status: "running",
            health_check: "healthy",
            dependency_states: {},
          },
          telemetry_evidence: {
            log_cluster_template: "FATAL: terminating connection",
            log_samples: [
              {
                timestamp: "2026-09-01T10:00:00Z",
                level: "ERROR",
                content: "FATAL terminating connection",
                trace_id: "trace_1",
                span_id: "span_1",
              },
            ],
            metrics_snapshot: [
              {
                timestamp: "2026-09-01T10:00:00Z",
                cpu_percent: 5.0,
                memory_usage_bytes: 200000000,
                memory_usage_percent: 40.0,
              },
            ],
          },
          injected_chaos_context: {
            active_infrastructure_mutations: "Paused container",
          },
        },
        {
          earliest_ts: "2026-09-01T08:00:00Z",
          latest_ts: "2026-09-01T08:30:00Z",
          incident_event: {
            incident_id: "api-gateway_37",
            target_service: "api-gateway",
            priority_score: 20.0,
            severity: "LOW",
            occurrence_count: 3,
          },
          telemetry_evidence: {
            log_cluster_template: "502 Bad Gateway",
            log_samples: [],
            metrics_snapshot: [],
          },
        },
      ],
    };

    it("should list incidents bounded and sorted newest first", () => {
      const res = mapIncidentList(mockIncidentsData, { limit: 10 });
      expect(res.total).toBe(2);
      expect(res.count).toBe(2);
      expect(res.data[0].id).toBe("postgres-db_84");
      expect(res.data[1].id).toBe("api-gateway_37");
    });

    it("should filter incidents by service and severity", () => {
      const filteredByService = mapIncidentList(mockIncidentsData, {
        service: "postgres-db",
      });
      expect(filteredByService.count).toBe(1);
      expect(filteredByService.data[0].targetService).toBe("postgres-db");

      const filteredBySeverity = mapIncidentList(mockIncidentsData, {
        severity: "LOW",
      });
      expect(filteredBySeverity.count).toBe(1);
      expect(filteredBySeverity.data[0].severity).toBe("LOW");
    });

    it("should paginate correctly with limit and offset", () => {
      const paged = mapIncidentList(mockIncidentsData, { limit: 1, offset: 0 });
      expect(paged.count).toBe(1);
      expect(paged.hasMore).toBe(true);
      expect(paged.nextOffset).toBe(1);
    });

    it("should map incident detail for a valid ID", () => {
      const detail = mapIncidentDetail(mockIncidentsData, "postgres-db_84");
      expect(detail).not.toBeNull();
      expect(detail?.id).toBe("postgres-db_84");
      expect(detail?.priorityScore).toBe(85.5);
      expect(detail?.telemetryEvidence.logSamples.length).toBe(1);
      expect(detail?.telemetryEvidence.logSamples[0].traceId).toBe("trace_1");
    });

    it("should return null for unknown incident detail ID", () => {
      const detail = mapIncidentDetail(mockIncidentsData, "non-existent-id");
      expect(detail).toBeNull();
    });

    it("should map incident evidence correctly", () => {
      const evidenceRes = mapIncidentEvidence(
        mockIncidentsData,
        "postgres-db_84"
      );
      expect(evidenceRes).not.toBeNull();
      expect(evidenceRes?.incidentId).toBe("postgres-db_84");
      expect(evidenceRes?.evidence.length).toBeGreaterThan(0);

      const types = evidenceRes?.evidence.map(e => e.type);
      expect(types).toContain("log_template");
      expect(types).toContain("log_sample");
      expect(types).toContain("metric_snapshot");
      expect(types).toContain("chaos_context");
    });

    it("should return null evidence for unknown incident ID", () => {
      const evidenceRes = mapIncidentEvidence(mockIncidentsData, "unknown-id");
      expect(evidenceRes).toBeNull();
    });
  });

  describe("System Snapshot mapper", () => {
    it("should aggregate all domains into a consistent snapshot using fallback semantics", () => {
      const statusData = {
        timestamp: new Date().toISOString(),
        system_health_score: 95.0,
        active_warnings: 0,
        services: [
          {
            name: "order-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 0.5,
            memory_percent: 40.0,
            anomaly_score: 0.0,
            health_score: 100.0,
            dependency_states: {},
          },
        ],
      };

      const statusBarData = {
        state: "SUCCEEDED",
        observed_at: "2026-09-01T10:02:44Z",
        run_id: "run_snap_proj",
        service_ready: true,
      };

      const snapshot = mapSystemSnapshot(
        statusData,
        null,
        statusBarData,
        null,
        null,
        null,
        null
      );

      expect(snapshot).toHaveProperty("laptop1");
      expect(snapshot).toHaveProperty("pipeline");
      expect(snapshot).toHaveProperty("summary");
      expect(snapshot).toHaveProperty("infrastructure");
      expect(snapshot).toHaveProperty("topology");
      expect(snapshot).toHaveProperty("telemetry");
      expect(snapshot).toHaveProperty("healthHistory");
      expect(snapshot).toHaveProperty("incidents");

      // Snapshot pipeline must reflect Fix 1: unsupported readiness fields are null
      expect(snapshot.pipeline.available).toBe(true);
      expect(snapshot.pipeline.source).toBe("status_projection");
      expect(snapshot.pipeline.phase2Ready).toBeNull();
      expect(snapshot.pipeline.readiness.contractsValid).toBeNull();
      expect(snapshot.pipeline.readiness.databaseReady).toBeNull();
      expect(snapshot.summary?.healthScore).toBe(95.0);
    });
  });
});
