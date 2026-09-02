import {
  Laptop1Status,
  CanonicalTopology,
  TimeSeriesPoint,
  AnalyticsData,
  RawTelemetryData,
  ProcessedIncidentsData,
  ProcessedIncidentItem,
  StatusBarPipelineData,
} from "./schemas";
import { calculateFreshness, FreshnessStatus } from "./freshness";
import { IntegrationPipelineDetails, IntegrationHealth } from "./client";
import { SupportedWindow, SupportedMetric } from "./validation";

export interface UiHealthResponse {
  available: boolean;
  frontendData: {
    available: boolean;
    freshness: FreshnessStatus;
    generatedAt: string | null;
  };
  pipeline: {
    available: boolean;
    alive: boolean | null;
    ready: boolean | null;
    phase2Ready: boolean | null;
  };
  stream?: {
    available: boolean;
    clientCount: number;
    gatewayInstanceId: string;
  };
  meta: {
    servedAt: string;
  };
}

export function mapHealthResponse(
  statusData: Laptop1Status | null,
  integrationData: IntegrationHealth | null
): UiHealthResponse {
  const servedAt = new Date().toISOString();

  const frontendDataAvailable = statusData !== null;
  const generatedAt = statusData ? statusData.timestamp : null;
  const freshness = generatedAt
    ? calculateFreshness(generatedAt, "operational")
    : "stale";

  const pipelineAvailable =
    integrationData !== null && integrationData.alive !== false;
  const alive = integrationData ? integrationData.alive : null;
  const ready = integrationData ? integrationData.ready : null;
  const phase2Ready = integrationData ? integrationData.phase2Ready : null;

  // Overall available means the gateway has at least one authoritative Laptop 1 source available
  const overallAvailable =
    frontendDataAvailable ||
    (integrationData !== null && integrationData.alive === true);

  return {
    available: overallAvailable,
    frontendData: {
      available: frontendDataAvailable,
      freshness,
      generatedAt,
    },
    pipeline: {
      available: pipelineAvailable,
      alive,
      ready,
      phase2Ready,
    },
    meta: {
      servedAt,
    },
  };
}

export interface UiPipelineResponse {
  available: boolean;
  alive: boolean | null;
  ready: boolean | null;
  phase2Ready: boolean | null;
  lastRunId: string | null;
  lastRunStatus: string | null;
  lastRunFinishedAt: string | null;
  runStatusCounts: Record<string, number>;
  queueDepth: number;
  readiness: {
    status: string;
    contractsValid: boolean | null;
    phase2FrozenFilesValid: boolean | null;
    databaseReady: boolean | null;
    chromaReady: boolean | null;
    embeddingModelWarm: boolean | null;
    phase2Tag?: string | null;
    phase2Commit?: string | null;
  };
  latestResultCount: number | null;
  source: "integration_api" | "status_projection" | "none";
  generatedAt: string | null;
  servedAt: string;
  freshness: FreshnessStatus;
}

export function mapPipelineResponse(
  integrationData: IntegrationPipelineDetails | null,
  statusBarData: StatusBarPipelineData | null
): UiPipelineResponse {
  const servedAt = new Date().toISOString();

  if (integrationData) {
    const generatedAt = integrationData.checkedAt || null;
    const freshness = calculateFreshness(generatedAt, "operational");

    return {
      available: true,
      alive: integrationData.alive,
      ready: integrationData.ready,
      phase2Ready: integrationData.phase2Ready,
      lastRunId: integrationData.lastRunId,
      lastRunStatus: integrationData.lastRunStatus,
      lastRunFinishedAt: integrationData.lastRunFinishedAt,
      runStatusCounts: integrationData.runStatusCounts || {},
      queueDepth: integrationData.queueDepth || 0,
      readiness: {
        status: integrationData.status,
        contractsValid: integrationData.contractsValid,
        phase2FrozenFilesValid: integrationData.phase2FrozenFilesValid,
        databaseReady: integrationData.databaseReady,
        chromaReady: integrationData.chromaReady,
        embeddingModelWarm: integrationData.embeddingModelWarm,
        phase2Tag: integrationData.phase2Tag,
        phase2Commit: integrationData.phase2Commit,
      },
      latestResultCount: integrationData.latestResultCount,
      source: "integration_api" as const,
      generatedAt,
      servedAt,
      freshness,
    };
  }

  // Fallback to runtime/status_bar/pipeline/current.json if available
  // FIX 1 & 3: Status projection cannot prove process liveness or subsystem readiness.
  // alive = null, phase2Ready = null, unsupported readiness = null.
  if (statusBarData) {
    const generatedAt = statusBarData.observed_at || null;
    const freshness = calculateFreshness(generatedAt, "operational");
    const isServiceReady =
      typeof statusBarData.service_ready === "boolean"
        ? statusBarData.service_ready
        : null;

    return {
      available: true,
      alive: null, // Projection cannot prove currently running process
      ready: isServiceReady,
      phase2Ready: null, // Cannot prove Phase 2 subsystem isolation
      lastRunId: statusBarData.run_id || null,
      lastRunStatus: statusBarData.state || null,
      lastRunFinishedAt:
        statusBarData.state === "SUCCEEDED" ? generatedAt : null,
      runStatusCounts: statusBarData.state
        ? { [statusBarData.state]: 1 }
        : {},
      queueDepth: 0,
      readiness: {
        status:
          isServiceReady === true
            ? "ready"
            : statusBarData.state || "unknown",
        contractsValid: null,
        phase2FrozenFilesValid: null,
        databaseReady: null,
        chromaReady: null,
        embeddingModelWarm: null,
        phase2Tag: null,
        phase2Commit: null,
      },
      latestResultCount: null,
      source: "status_projection" as const,
      generatedAt,
      servedAt,
      freshness,
    };
  }

  // Integration offline and no fallback projection
  return {
    available: false,
    alive: false,
    ready: false,
    phase2Ready: false,
    lastRunId: null,
    lastRunStatus: null,
    lastRunFinishedAt: null,
    runStatusCounts: {},
    queueDepth: 0,
    readiness: {
      status: "unavailable",
      contractsValid: false,
      phase2FrozenFilesValid: false,
      databaseReady: false,
      chromaReady: false,
      embeddingModelWarm: false,
    },
    latestResultCount: null,
    source: "none" as const,
    generatedAt: null,
    servedAt,
    freshness: "stale" as const,
  };
}

export function mapSystemSummary(data: Laptop1Status | null) {
  if (!data) {
    return null;
  }

  const services = data.services || [];
  let healthy = 0;
  let degraded = 0;
  let unhealthy = 0;

  for (const s of services) {
    const isRunning = s.docker_status === "running";
    const isHealthyCheck = s.health_check === "healthy";
    const score = s.health_score;

    // Preserved gateway classification:
    // healthy: isRunning && isHealthyCheck && score >= 90
    // degraded: isRunning && score >= 50 (< 90 or failing health check)
    // unhealthy: score < 50 OR !isRunning
    if (isRunning && isHealthyCheck && score >= 90) {
      healthy++;
    } else if (isRunning && score >= 50) {
      degraded++;
    } else {
      unhealthy++;
    }
  }

  const freshness = calculateFreshness(data.timestamp, "operational");

  return {
    healthScore: data.system_health_score,
    activeWarnings: data.active_warnings,
    serviceCount: services.length,
    healthyServiceCount: healthy,
    degradedServiceCount: degraded,
    unhealthyServiceCount: unhealthy,
    sourceTimestamp: data.timestamp,
    freshness,
  };
}

export function normalizeServiceName(rawName: string): string {
  let name = rawName.trim();
  if (name.startsWith("tcp_aum-")) {
    name = name.slice("tcp_aum-".length);
  }
  if (name.endsWith("-1")) {
    name = name.slice(0, -2);
  }
  return name;
}

export function mapInfrastructure(statusData: Laptop1Status | null) {
  if (!statusData || !Array.isArray(statusData.services)) {
    return [];
  }

  return statusData.services.map(s => {
    const normName = normalizeServiceName(s.name);
    const isRunning = s.docker_status === "running";
    const isHealthyCheck = s.health_check === "healthy";
    const score = s.health_score;

    let healthState = "unhealthy";
    if (isRunning && isHealthyCheck && score >= 90) {
      healthState = "healthy";
    } else if (isRunning && score >= 50) {
      healthState = "degraded";
    }

    const normDeps: Record<string, string> = {};
    if (s.dependency_states) {
      for (const [dep, state] of Object.entries(s.dependency_states)) {
        normDeps[normalizeServiceName(dep)] = state;
      }
    }

    return {
      id: normName,
      name: normName,
      dockerStatus: s.docker_status,
      healthCheck: s.health_check,
      healthScore: s.health_score,
      cpu: s.cpu_percent,
      memory: s.memory_percent,
      anomalyScore: s.anomaly_score,
      healthState,
      dependencyStates: normDeps,
    };
  });
}

export function mapInfrastructureDetail(
  status: Laptop1Status | null,
  rawTelemetry: RawTelemetryData | null,
  serviceId: string
) {
  if (!status || !Array.isArray(status.services)) {
    return null;
  }

  const normalizedQueryId = normalizeServiceName(serviceId);

  const service = status.services.find(
    s =>
      normalizeServiceName(s.name) === normalizedQueryId || s.name === serviceId
  );

  if (!service) {
    return null;
  }

  const rawContainer = rawTelemetry?.containers?.find(
    c =>
      normalizeServiceName(c.name) === normalizedQueryId ||
      c.name === service.name
  );

  const isRunning = service.docker_status === "running";
  const isHealthyCheck = service.health_check === "healthy";
  const score = service.health_score;

  let healthState = "unhealthy";
  if (isRunning && isHealthyCheck && score >= 90) {
    healthState = "healthy";
  } else if (isRunning && score >= 50) {
    healthState = "degraded";
  }

  const normDeps: Record<string, string> = {};
  if (service.dependency_states) {
    for (const [dep, state] of Object.entries(service.dependency_states)) {
      normDeps[normalizeServiceName(dep)] = state;
    }
  }

  const freshness = calculateFreshness(status.timestamp, "operational");

  return {
    id: normalizedQueryId,
    name: normalizedQueryId,
    dockerStatus: service.docker_status,
    healthCheck: service.health_check,
    healthState,
    healthScore: service.health_score,
    cpuPercent: service.cpu_percent,
    memoryPercent: service.memory_percent,
    anomalyScore: service.anomaly_score,
    networkRx:
      typeof rawContainer?.network_rx_rate === "number"
        ? rawContainer.network_rx_rate
        : null,
    networkTx:
      typeof rawContainer?.network_tx_rate === "number"
        ? rawContainer.network_tx_rate
        : null,
    startedAt: rawContainer?.started_at ?? null,
    exitCode:
      typeof rawContainer?.exit_code === "number"
        ? rawContainer.exit_code
        : null,
    dependencyStates: normDeps,
    lastUpdated: status.timestamp,
    freshness,
  };
}

export function mapTopology(
  canonical: CanonicalTopology | null,
  liveData: Laptop1Status | null
) {
  if (!canonical || !canonical.services) {
    return { nodes: [], edges: [], meta: { source: "none" } };
  }

  const liveMap = new Map<string, any>();
  if (liveData && liveData.services) {
    for (const s of liveData.services) {
      liveMap.set(normalizeServiceName(s.name), s);
    }
  }

  const nodes = [];
  const edges = [];

  for (const [serviceName, def] of Object.entries(canonical.services)) {
    const normalizedName = normalizeServiceName(serviceName);
    const liveStatus = liveMap.get(normalizedName);

    let status = "unknown";
    let healthScore: number | null = null;
    let cpu: number | null = null;
    let mem: number | null = null;
    let anomalyScore: number | null = null;

    if (liveStatus) {
      const isRunning = liveStatus.docker_status === "running";
      const isHealthyCheck = liveStatus.health_check === "healthy";
      healthScore =
        typeof liveStatus.health_score === "number"
          ? liveStatus.health_score
          : null;

      if (isRunning && isHealthyCheck && (healthScore ?? 0) >= 90) {
        status = "healthy";
      } else if (isRunning && (healthScore ?? 0) >= 50) {
        status = "degraded";
      } else {
        status = "unhealthy";
      }

      cpu =
        typeof liveStatus.cpu_percent === "number"
          ? liveStatus.cpu_percent
          : null;
      mem =
        typeof liveStatus.memory_percent === "number"
          ? liveStatus.memory_percent
          : null;
      anomalyScore =
        typeof liveStatus.anomaly_score === "number"
          ? liveStatus.anomaly_score
          : null;
    }

    let role = "microservice";
    if (def.labels) {
      if (Array.isArray(def.labels)) {
        for (const l of def.labels) {
          if (l.startsWith("architecture.role=")) {
            role = l.split("=")[1];
          }
        }
      } else if (typeof def.labels === "object") {
        if (def.labels["architecture.role"]) {
          role = def.labels["architecture.role"];
        }
      }
    }

    nodes.push({
      id: normalizedName,
      name: normalizedName,
      type: role,
      status,
      healthScore,
      cpu,
      mem,
      anomalyScore,
    });

    if (def.depends_on) {
      let targets: string[] = [];
      if (Array.isArray(def.depends_on)) {
        targets = def.depends_on;
      } else if (typeof def.depends_on === "object") {
        targets = Object.keys(def.depends_on);
      }

      for (const target of targets) {
        const normalizedTarget = normalizeServiceName(target);
        const depState =
          liveStatus?.dependency_states?.[normalizedTarget] || "unknown";

        edges.push({
          source: normalizedName,
          target: normalizedTarget,
          status:
            depState === "healthy"
              ? "healthy"
              : depState === "unknown"
                ? "unknown"
                : "degraded",
        });
      }
    }
  }

  return { nodes, edges, meta: { source: "docker-compose" } };
}

const WINDOW_DURATIONS: Record<SupportedWindow, number> = {
  "1m": 60 * 1000,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "30m": 30 * 60 * 1000,
  "1h": 60 * 60 * 1000,
};

export function mapTimeSeries(
  data: TimeSeriesPoint[] | null,
  filters: {
    window?: SupportedWindow;
    service?: string;
    metric?: SupportedMetric;
    limit?: number;
  }
) {
  if (!data || !Array.isArray(data)) return [];

  let filtered = [...data];

  // 1. Service Filter
  if (filters.service) {
    const norm = normalizeServiceName(filters.service);
    filtered = filtered.filter(
      d =>
        normalizeServiceName(d.container) === norm ||
        d.container === filters.service
    );
  }

  // 2. Window Filter (using dataset newest timestamp as reference)
  if (filters.window && WINDOW_DURATIONS[filters.window]) {
    const windowDurationMs = WINDOW_DURATIONS[filters.window];
    let maxTs = 0;
    for (const d of filtered) {
      const t = new Date(d.timestamp).getTime();
      if (!isNaN(t) && t > maxTs) {
        maxTs = t;
      }
    }

    if (maxTs > 0) {
      filtered = filtered.filter(d => {
        const ptTime = new Date(d.timestamp).getTime();
        return !isNaN(ptTime) && maxTs - ptTime <= windowDurationMs;
      });
    }
  }

  // 3. Limit Bounding
  const limit = Math.min(Math.max(filters.limit || 100, 1), 1000);
  filtered = filtered.slice(-limit);

  // 4. Metric Projection
  return filtered.map(d => {
    const base = {
      timestamp: d.timestamp,
      container: normalizeServiceName(d.container),
    };

    if (filters.metric === "cpu") {
      return { ...base, cpu: d.cpu_percent };
    }
    if (filters.metric === "memory") {
      return { ...base, memory: d.memory_percent };
    }
    if (filters.metric === "networkRx") {
      return { ...base, networkRx: d.network_rx };
    }
    if (filters.metric === "networkTx") {
      return { ...base, networkTx: d.network_tx };
    }

    return {
      ...base,
      cpu: d.cpu_percent,
      memory: d.memory_percent,
      networkTx: d.network_tx,
      networkRx: d.network_rx,
    };
  });
}

export function mapHealthHistory(
  data: AnalyticsData | null,
  limit: number = 100
) {
  if (!data) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  return data.health_history.slice(-safeLimit).map(h => ({
    timestamp: h.timestamp,
    score: h.score,
  }));
}

export interface IncidentListQuery {
  limit?: number;
  offset?: number;
  cursor?: number;
  service?: string;
  severity?: string;
  status?: string;
  since?: string;
}

export function mapIncidentList(
  data: ProcessedIncidentsData | null,
  query: IncidentListQuery = {},
  sourceFile: string = "processed_incidents.json"
) {
  const servedAt = new Date().toISOString();

  if (!data || !Array.isArray(data.incidents)) {
    return {
      data: [],
      total: 0,
      count: 0,
      limit: query.limit || 50,
      offset: query.offset || 0,
      hasMore: false,
      nextOffset: null,
      source: sourceFile,
      generatedAt: null,
      servedAt,
      freshness: "stale" as const,
    };
  }

  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");

  let filtered = [...data.incidents];

  if (query.service) {
    const norm = normalizeServiceName(query.service);
    filtered = filtered.filter(
      i =>
        normalizeServiceName(i.incident_event.target_service) === norm ||
        i.incident_event.target_service === query.service
    );
  }

  if (query.severity) {
    const targetSev = query.severity.toUpperCase();
    filtered = filtered.filter(
      i => i.incident_event.severity.toUpperCase() === targetSev
    );
  }

  if (query.since) {
    const sinceTime = new Date(query.since).getTime();
    if (!isNaN(sinceTime)) {
      filtered = filtered.filter(i => {
        const itemTime = new Date(
          i.latest_ts || i.earliest_ts || ""
        ).getTime();
        return !isNaN(itemTime) && itemTime >= sinceTime;
      });
    }
  }

  // Sort newest first
  filtered.sort((a, b) => {
    const timeA = new Date(a.latest_ts || a.earliest_ts || 0).getTime();
    const timeB = new Date(b.latest_ts || b.earliest_ts || 0).getTime();
    return timeB - timeA;
  });

  const total = filtered.length;
  const limit = Math.min(Math.max(query.limit || 50, 1), 200);
  const start =
    typeof query.cursor === "number" ? query.cursor : query.offset || 0;
  const end = start + limit;
  const paged = filtered.slice(start, end);

  const mappedData = paged.map(i => {
    const ev = i.incident_event;
    const targetService = normalizeServiceName(ev.target_service);
    const incidentId =
      ev.incident_id || `${targetService}_${(i.earliest_ts || "").slice(-8)}`;

    return {
      id: incidentId,
      targetService,
      severity: ev.severity,
      priorityScore: ev.priority_score,
      occurrenceCount: ev.occurrence_count,
      earliestTimestamp: i.earliest_ts || null,
      latestTimestamp: i.latest_ts || null,
      logClusterTemplate: i.telemetry_evidence?.log_cluster_template || "",
      serviceHealth: {
        dockerStatus: i.service_health_status?.docker_status || "unknown",
        healthCheck: i.service_health_status?.health_check || "unknown",
        dependencyStates: i.service_health_status?.dependency_states || {},
      },
      logSampleCount: i.telemetry_evidence?.log_samples?.length || 0,
      metricsSnapshotCount: i.telemetry_evidence?.metrics_snapshot?.length || 0,
    };
  });

  const hasMore = end < total;
  const nextOffset = hasMore ? end : null;

  return {
    data: mappedData,
    total,
    count: mappedData.length,
    limit,
    offset: start,
    hasMore,
    nextOffset,
    source: sourceFile,
    generatedAt,
    servedAt,
    freshness,
  };
}

export function mapIncidentDetail(
  data: ProcessedIncidentsData | null,
  incidentId: string
) {
  if (!data || !Array.isArray(data.incidents)) {
    return null;
  }

  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");
  const servedAt = new Date().toISOString();

  const incident = data.incidents.find(i => {
    const ev = i.incident_event;
    if (ev.incident_id === incidentId) return true;
    const targetService = normalizeServiceName(ev.target_service);
    const derived = `${targetService}_${(i.earliest_ts || "").slice(-8)}`;
    return derived === incidentId;
  });

  if (!incident) {
    return null;
  }

  const ev = incident.incident_event;
  const targetService = normalizeServiceName(ev.target_service);
  const targetId =
    ev.incident_id ||
    `${targetService}_${(incident.earliest_ts || "").slice(-8)}`;

  return {
    id: targetId,
    targetService,
    severity: ev.severity,
    priorityScore: ev.priority_score,
    occurrenceCount: ev.occurrence_count,
    earliestTimestamp: incident.earliest_ts || null,
    latestTimestamp: incident.latest_ts || null,
    systemContext: {
      objective: incident.system_context?.objective || null,
      environment: incident.system_context?.environment || null,
      currentHealthScore: incident.system_context?.current_health_score ?? null,
      activeWarnings: incident.system_context?.active_warnings ?? 0,
    },
    infrastructureTopology: {
      role: incident.infrastructure_topology?.role || null,
      downstreamDependencies:
        incident.infrastructure_topology?.downstream_dependencies || [],
      exposedPorts: incident.infrastructure_topology?.exposed_ports || [],
    },
    serviceHealthStatus: {
      dockerStatus: incident.service_health_status?.docker_status || "unknown",
      healthCheck: incident.service_health_status?.health_check || "unknown",
      dependencyStates: incident.service_health_status?.dependency_states || {},
    },
    telemetryEvidence: {
      logClusterTemplate:
        incident.telemetry_evidence?.log_cluster_template || "",
      logSamples: (incident.telemetry_evidence?.log_samples || []).map(s => ({
        timestamp: s.timestamp,
        level: s.level,
        content: s.content,
        traceId: s.trace_id || null,
        spanId: s.span_id || null,
      })),
      metricsSnapshot: (
        incident.telemetry_evidence?.metrics_snapshot || []
      ).map(m => ({
        timestamp: m.timestamp,
        cpuPercent: m.cpu_percent,
        memoryUsageBytes: m.memory_usage_bytes ?? null,
        memoryUsagePercent: m.memory_usage_percent ?? m.memory_percent ?? null,
      })),
    },
    injectedChaosContext: {
      activeInfrastructureMutations:
        incident.injected_chaos_context?.active_infrastructure_mutations || "",
    },
    source: "processed_incidents.json",
    generatedAt,
    servedAt,
    freshness,
  };
}

export function mapIncidentEvidence(
  data: ProcessedIncidentsData | null,
  incidentId: string
) {
  if (!data || !Array.isArray(data.incidents)) {
    return null;
  }

  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");
  const servedAt = new Date().toISOString();

  const incident = data.incidents.find(i => {
    const ev = i.incident_event;
    if (ev.incident_id === incidentId) return true;
    const targetService = normalizeServiceName(ev.target_service);
    const derived = `${targetService}_${(i.earliest_ts || "").slice(-8)}`;
    return derived === incidentId;
  });

  if (!incident) {
    return null;
  }

  const ev = incident.incident_event;
  const targetService = normalizeServiceName(ev.target_service);
  const targetId =
    ev.incident_id ||
    `${targetService}_${(incident.earliest_ts || "").slice(-8)}`;

  const evidenceList: any[] = [];

  if (incident.telemetry_evidence?.log_cluster_template) {
    evidenceList.push({
      evidenceId: `ev_tmpl_${targetId}`,
      type: "log_template",
      timestamp: incident.latest_ts || null,
      service: targetService,
      summary: `Mined Log Cluster Template: ${incident.telemetry_evidence.log_cluster_template.slice(0, 80)}`,
      value: incident.telemetry_evidence.log_cluster_template,
      source: "phase1_processor (Drain3)",
      metadata: {
        occurrenceCount: ev.occurrence_count,
        severity: ev.severity,
        priorityScore: ev.priority_score,
      },
    });
  }

  if (Array.isArray(incident.telemetry_evidence?.log_samples)) {
    incident.telemetry_evidence.log_samples.forEach((sample, idx) => {
      evidenceList.push({
        evidenceId: `ev_log_${targetId}_${idx}`,
        type: "log_sample",
        timestamp: sample.timestamp,
        service: targetService,
        summary: `Log [${sample.level}] from ${targetService}`,
        value: sample.content,
        source: "continuous_telemetry.py",
        metadata: {
          level: sample.level,
          traceId: sample.trace_id || null,
          spanId: sample.span_id || null,
        },
      });
    });
  }

  if (Array.isArray(incident.telemetry_evidence?.metrics_snapshot)) {
    incident.telemetry_evidence.metrics_snapshot.forEach((metric, idx) => {
      evidenceList.push({
        evidenceId: `ev_metric_${targetId}_${idx}`,
        type: "metric_snapshot",
        timestamp: metric.timestamp,
        service: targetService,
        summary: `Metric snapshot for ${targetService}: CPU ${metric.cpu_percent}%, Memory ${metric.memory_usage_percent ?? metric.memory_percent ?? 0}%`,
        value: {
          cpuPercent: metric.cpu_percent,
          memoryUsageBytes: metric.memory_usage_bytes ?? null,
          memoryUsagePercent:
            metric.memory_usage_percent ?? metric.memory_percent ?? null,
        },
        source: "continuous_telemetry.py",
        metadata: {},
      });
    });
  }

  if (incident.injected_chaos_context?.active_infrastructure_mutations) {
    evidenceList.push({
      evidenceId: `ev_chaos_${targetId}`,
      type: "chaos_context",
      timestamp: incident.latest_ts || null,
      service: targetService,
      summary: "Correlated Active Chaos Injection Mutation",
      value: incident.injected_chaos_context.active_infrastructure_mutations,
      source: "chaos_orchestrator.py",
      metadata: {},
    });
  }

  return {
    incidentId: targetId,
    evidence: evidenceList,
    count: evidenceList.length,
    source: "processed_incidents.json",
    generatedAt,
    servedAt,
    freshness,
  };
}

export function mapSystemSnapshot(
  statusData: Laptop1Status | null,
  integrationData: IntegrationPipelineDetails | null,
  statusBarData: StatusBarPipelineData | null,
  topologyCanonical: CanonicalTopology | null,
  timeSeriesData: TimeSeriesPoint[] | null,
  analyticsData: AnalyticsData | null,
  incidentsData: ProcessedIncidentsData | null
) {
  const servedAt = new Date().toISOString();

  // 1. Health
  const laptop1Health = mapHealthResponse(
    statusData,
    integrationData
      ? {
          alive: integrationData.alive,
          ready: integrationData.ready,
          phase2Ready: integrationData.phase2Ready,
        }
      : null
  );

  // 2. Pipeline
  const pipeline = mapPipelineResponse(integrationData, statusBarData);

  // 3. System Summary
  const summary = mapSystemSummary(statusData);

  // 4. Infrastructure
  const infrastructure = mapInfrastructure(statusData);

  // 5. Topology
  const topology = mapTopology(topologyCanonical, statusData);

  // 6. Telemetry latest summary
  let telemetryLatest: any[] = [];
  if (timeSeriesData && timeSeriesData.length > 0) {
    const containerMap = new Map<string, TimeSeriesPoint>();
    for (const pt of timeSeriesData) {
      containerMap.set(normalizeServiceName(pt.container), pt);
    }
    telemetryLatest = Array.from(containerMap.values()).map(pt => ({
      container: normalizeServiceName(pt.container),
      timestamp: pt.timestamp,
      cpu: pt.cpu_percent,
      memory: pt.memory_percent,
      networkTx: pt.network_tx,
      networkRx: pt.network_rx,
    }));
  }

  // 7. Bounded health history (latest 50)
  const healthHistory = mapHealthHistory(analyticsData, 50);

  // 8. Incidents summary (bounded top 5)
  const incidentsList = mapIncidentList(incidentsData, {
    limit: 5,
    offset: 0,
  });

  return {
    laptop1: laptop1Health,
    pipeline,
    summary,
    infrastructure,
    topology,
    telemetry: {
      latest: telemetryLatest,
      summary: {
        pointCount: timeSeriesData?.length || 0,
        containerCount: telemetryLatest.length,
      },
    },
    healthHistory,
    incidents: {
      totalCount: incidentsList.total,
      activeCount: incidentsList.data.filter(
        i => i.severity === "CRITICAL" || i.severity === "HIGH"
      ).length,
      recent: incidentsList.data,
    },
    meta: {
      servedAt,
      version: "1.0.0",
    },
  };
}
