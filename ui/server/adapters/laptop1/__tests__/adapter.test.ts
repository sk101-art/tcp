import { describe, it, expect } from "vitest";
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

describe("Laptop 1 Adapter Test Suite (Phase 2.2 Correctness & Regression)", () => {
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

  describe("1. Restored Health Classification (90 / 50 / 50)", () => {
    it("should classify score 90 as healthy", () => {
      const status = {
        timestamp: new Date().toISOString(),
        system_health_score: 90,
        active_warnings: 0,
        services: [
          {
            name: "api-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 1.0,
            memory_percent: 50.0,
            anomaly_score: 0.0,
            health_score: 90,
            dependency_states: {},
          },
        ],
      };

      const summary = mapSystemSummary(status);
      expect(summary?.healthyServiceCount).toBe(1);
      expect(summary?.degradedServiceCount).toBe(0);
      expect(summary?.unhealthyServiceCount).toBe(0);

      const infra = mapInfrastructure(status);
      expect(infra[0].healthState).toBe("healthy");

      const detail = mapInfrastructureDetail(status, null, "api-service");
      expect(detail?.healthState).toBe("healthy");

      const topo = mapTopology({ services: { "api-service": {} } }, status);
      expect(topo.nodes[0].status).toBe("healthy");
    });

    it("should classify score 89 as degraded", () => {
      const status = {
        timestamp: new Date().toISOString(),
        system_health_score: 89,
        active_warnings: 1,
        services: [
          {
            name: "api-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 2.0,
            memory_percent: 60.0,
            anomaly_score: 5.0,
            health_score: 89,
            dependency_states: {},
          },
        ],
      };

      const summary = mapSystemSummary(status);
      expect(summary?.healthyServiceCount).toBe(0);
      expect(summary?.degradedServiceCount).toBe(1);
      expect(summary?.unhealthyServiceCount).toBe(0);

      const infra = mapInfrastructure(status);
      expect(infra[0].healthState).toBe("degraded");

      const detail = mapInfrastructureDetail(status, null, "api-service");
      expect(detail?.healthState).toBe("degraded");

      const topo = mapTopology({ services: { "api-service": {} } }, status);
      expect(topo.nodes[0].status).toBe("degraded");
    });

    it("should classify score 49 as unhealthy", () => {
      const status = {
        timestamp: new Date().toISOString(),
        system_health_score: 49,
        active_warnings: 3,
        services: [
          {
            name: "api-service",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 5.0,
            memory_percent: 90.0,
            anomaly_score: 20.0,
            health_score: 49,
            dependency_states: {},
          },
        ],
      };

      const summary = mapSystemSummary(status);
      expect(summary?.healthyServiceCount).toBe(0);
      expect(summary?.degradedServiceCount).toBe(0);
      expect(summary?.unhealthyServiceCount).toBe(1);

      const infra = mapInfrastructure(status);
      expect(infra[0].healthState).toBe("unhealthy");

      const detail = mapInfrastructureDetail(status, null, "api-service");
      expect(detail?.healthState).toBe("unhealthy");

      const topo = mapTopology({ services: { "api-service": {} } }, status);
      expect(topo.nodes[0].status).toBe("unhealthy");
    });

    it("should classify non-running or stopped containers as unhealthy even if previous score was 100", () => {
      const status = {
        timestamp: new Date().toISOString(),
        system_health_score: 50,
        active_warnings: 1,
        services: [
          {
            name: "db-service",
            docker_status: "exited",
            health_check: "unhealthy",
            cpu_percent: 0.0,
            memory_percent: 0.0,
            anomaly_score: 0.0,
            health_score: 100,
            dependency_states: {},
          },
        ],
      };

      const summary = mapSystemSummary(status);
      expect(summary?.healthyServiceCount).toBe(0);
      expect(summary?.unhealthyServiceCount).toBe(1);

      const infra = mapInfrastructure(status);
      expect(infra[0].healthState).toBe("unhealthy");

      const detail = mapInfrastructureDetail(status, null, "db-service");
      expect(detail?.healthState).toBe("unhealthy");

      const topo = mapTopology({ services: { "db-service": {} } }, status);
      expect(topo.nodes[0].status).toBe("unhealthy");
    });
  });

  describe("2. Missing Telemetry Null Semantics", () => {
    it("should return null for missing network rates and exit codes in service detail", () => {
      const status = {
        timestamp: new Date().toISOString(),
        system_health_score: 95,
        active_warnings: 0,
        services: [
          {
            name: "service-a",
            docker_status: "running",
            health_check: "healthy",
            cpu_percent: 1.0,
            memory_percent: 40.0,
            anomaly_score: 0.0,
            health_score: 95,
            dependency_states: {},
          },
        ],
      };

      const detailWithoutRaw = mapInfrastructureDetail(status, null, "service-a");
      expect(detailWithoutRaw?.networkRx).toBeNull();
      expect(detailWithoutRaw?.networkTx).toBeNull();
      expect(detailWithoutRaw?.exitCode).toBeNull();
      expect(detailWithoutRaw?.startedAt).toBeNull();
    });

    it("should return null metrics for topology nodes without live status", () => {
      const canonical = {
        services: {
          "catalog-service": {
            labels: ["architecture.role=catalog"],
          },
        },
      };

      const emptyStatus = {
        timestamp: new Date().toISOString(),
        system_health_score: 100,
        active_warnings: 0,
        services: [],
      };

      const topo = mapTopology(canonical, emptyStatus);
      expect(topo.nodes.length).toBe(1);
      const node = topo.nodes[0];
      expect(node.id).toBe("catalog-service");
      expect(node.status).toBe("unknown");
      expect(node.healthScore).toBeNull();
      expect(node.cpu).toBeNull();
      expect(node.mem).toBeNull();
      expect(node.anomalyScore).toBeNull();
    });
  });

  describe("3. Pipeline Fallback Liveness", () => {
    it("should return alive=null for status projection fallback (cannot prove live process)", () => {
      const statusBarData = {
        state: "SUCCEEDED",
        observed_at: "2026-09-01T10:02:44Z",
        run_id: "run_proj_123",
        service_ready: true,
      };

      const res = mapPipelineResponse(null, statusBarData);
      expect(res.available).toBe(true);
      expect(res.source).toBe("status_projection");
      expect(res.alive).toBeNull();
      expect(res.ready).toBe(true);
      expect(res.phase2Ready).toBeNull();
      expect(res.lastRunId).toBe("run_proj_123");
      expect(res.lastRunStatus).toBe("SUCCEEDED");
      expect(res.lastRunFinishedAt).toBe("2026-09-01T10:02:44Z");
      expect(res.readiness.contractsValid).toBeNull();
      expect(res.readiness.databaseReady).toBeNull();
    });

    it("should map integration data alive and ready when loopback service is online", () => {
      const integrationData = {
        alive: true,
        ready: true,
        phase2Ready: true,
        lastRunId: "run_live",
        lastRunStatus: "SUCCEEDED",
        lastRunFinishedAt: "2026-09-01T10:00:00Z",
        runStatusCounts: { SUCCEEDED: 1 },
        queueDepth: 0,
        contractsValid: true,
        phase2FrozenFilesValid: true,
        databaseReady: true,
        chromaReady: true,
        embeddingModelWarm: true,
        latestResultCount: 10,
        uptimeSeconds: 500,
        checkedAt: new Date().toISOString(),
        status: "ready",
        phase2Tag: "v1.0.0",
        phase2Commit: "cffb15e",
      };

      const res = mapPipelineResponse(integrationData, null);
      expect(res.available).toBe(true);
      expect(res.alive).toBe(true);
      expect(res.ready).toBe(true);
      expect(res.source).toBe("integration_api");
    });
  });

  describe("4. Health Endpoint Availability Semantics", () => {
    it("Scenario A: frontend data fresh + pipeline offline => available=true, pipeline.alive=false", () => {
      const statusData = {
        timestamp: new Date().toISOString(),
        system_health_score: 100,
        active_warnings: 0,
        services: [],
      };
      const res = mapHealthResponse(statusData, null);
      expect(res.available).toBe(true);
      expect(res.frontendData.available).toBe(true);
      expect(res.frontendData.freshness).toBe("fresh");
      expect(res.pipeline.available).toBe(false);
      expect(res.pipeline.alive).toBeNull();
    });

    it("Scenario B: frontend data stale + pipeline online => available=true, freshness=stale", () => {
      const staleTime = new Date(Date.now() - 60000).toISOString();
      const statusData = {
        timestamp: staleTime,
        system_health_score: 95,
        active_warnings: 0,
        services: [],
      };
      const integrationData = {
        alive: true,
        ready: true,
        phase2Ready: true,
      };
      const res = mapHealthResponse(statusData, integrationData);
      expect(res.available).toBe(true);
      expect(res.frontendData.available).toBe(true);
      expect(res.frontendData.freshness).toBe("stale");
      expect(res.pipeline.available).toBe(true);
      expect(res.pipeline.alive).toBe(true);
    });

    it("Scenario C: both unavailable => available=false", () => {
      const res = mapHealthResponse(null, null);
      expect(res.available).toBe(false);
      expect(res.frontendData.available).toBe(false);
      expect(res.pipeline.available).toBe(false);
    });

    it("Scenario D: both available => available=true", () => {
      const statusData = {
        timestamp: new Date().toISOString(),
        system_health_score: 100,
        active_warnings: 0,
        services: [],
      };
      const integrationData = {
        alive: true,
        ready: true,
        phase2Ready: true,
      };
      const res = mapHealthResponse(statusData, integrationData);
      expect(res.available).toBe(true);
      expect(res.frontendData.available).toBe(true);
      expect(res.pipeline.available).toBe(true);
    });
  });

  describe("5. Timeseries Window Reference & Metric Projections", () => {
    const baseTime = 1700000000000;
    const mockPoints = [
      {
        timestamp: new Date(baseTime - 20 * 60 * 1000).toISOString(),
        container: "service-x",
        cpu_percent: 10.0,
        memory_percent: 50.0,
        network_tx: 100,
        network_rx: 200,
      },
      {
        timestamp: new Date(baseTime - 3 * 60 * 1000).toISOString(),
        container: "service-x",
        cpu_percent: 20.0,
        memory_percent: 60.0,
        network_tx: 150,
        network_rx: 250,
      },
      {
        timestamp: new Date(baseTime).toISOString(),
        container: "service-x",
        cpu_percent: 30.0,
        memory_percent: 70.0,
        network_tx: 200,
        network_rx: 300,
      },
    ];

    it("should use dataset newest timestamp as reference for window=5m", () => {
      const res = mapTimeSeries(mockPoints, { window: "5m" });
      expect(res.length).toBe(2);
      expect(res[0].cpu).toBe(20.0);
      expect(res[1].cpu).toBe(30.0);
    });

    it("should project only CPU metric when metric=cpu", () => {
      const res = mapTimeSeries(mockPoints, { metric: "cpu" });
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

    it("should project only networkRx when metric=networkRx", () => {
      const res = mapTimeSeries(mockPoints, { metric: "networkRx" });
      expect(res[0]).toHaveProperty("networkRx");
      expect(res[0]).not.toHaveProperty("cpu");
      expect(res[0].networkRx).toBe(200);
    });

    it("should project only networkTx when metric=networkTx", () => {
      const res = mapTimeSeries(mockPoints, { metric: "networkTx" });
      expect(res[0]).toHaveProperty("networkTx");
      expect(res[0]).not.toHaveProperty("cpu");
      expect(res[0].networkTx).toBe(100);
    });
  });

  describe("6. Strict Query Parameter Validation", () => {
    it("should validate positive int queries (limit)", () => {
      expect(parsePositiveIntQuery("10", "limit", 50).value).toBe(10);
      expect(parsePositiveIntQuery(undefined, "limit", 50).value).toBe(50);
      expect(parsePositiveIntQuery("5000", "limit", 50, 1000).value).toBe(1000);

      expect(parsePositiveIntQuery("abc", "limit", 50).error).toBeDefined();
      expect(parsePositiveIntQuery("0", "limit", 50).error).toBeDefined();
      expect(parsePositiveIntQuery("-5", "limit", 50).error).toBeDefined();
    });

    it("should validate non-negative int queries (offset / cursor)", () => {
      expect(parseNonNegativeIntQuery("0", "offset", 0).value).toBe(0);
      expect(parseNonNegativeIntQuery("15", "offset", 0).value).toBe(15);
      expect(parseNonNegativeIntQuery(undefined, "offset", 0).value).toBe(0);

      expect(parseNonNegativeIntQuery("-1", "offset", 0).error).toBeDefined();
      expect(parseNonNegativeIntQuery("invalid", "offset", 0).error).toBeDefined();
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

  describe("7. Incidents & Detail & Evidence", () => {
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
      ],
    };

    it("should list and detail incidents correctly", () => {
      const list = mapIncidentList(mockIncidentsData, { limit: 10 });
      expect(list.count).toBe(1);
      expect(list.data[0].id).toBe("postgres-db_84");

      const detail = mapIncidentDetail(mockIncidentsData, "postgres-db_84");
      expect(detail).not.toBeNull();
      expect(detail?.id).toBe("postgres-db_84");

      const evidence = mapIncidentEvidence(mockIncidentsData, "postgres-db_84");
      expect(evidence).not.toBeNull();
      expect(evidence?.count).toBeGreaterThan(0);
    });
  });

  describe("8. System Snapshot Aggregation", () => {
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

      expect(snapshot.pipeline.available).toBe(true);
      expect(snapshot.pipeline.source).toBe("status_projection");
      expect(snapshot.pipeline.alive).toBeNull();
      expect(snapshot.pipeline.phase2Ready).toBeNull();
      expect(snapshot.pipeline.readiness.contractsValid).toBeNull();
      expect(snapshot.pipeline.readiness.databaseReady).toBeNull();
      expect(snapshot.summary?.healthScore).toBe(95.0);
    });
  });
});
