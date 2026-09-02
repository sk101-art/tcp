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
import { IntegrationPipelineDetails } from "./client";

export interface UiHealthResponse {
  available: boolean;
  frontendData: {
    available: boolean;
    freshness: FreshnessStatus;
    generatedAt: string | null;
  };
  pipeline: {
    available: boolean;
    alive: boolean;
    ready: boolean;
    phase2Ready: boolean;
  };
  meta: {
    servedAt: string;
  };
}

export function mapHealthResponse(
  statusData: Laptop1Status | null,
  integrationData: any
): UiHealthResponse {
  const servedAt = new Date().toISOString();

  const frontendDataAvailable = statusData !== null;
  const generatedAt = statusData ? statusData.timestamp : null;
  const freshness = generatedAt
    ? calculateFreshness(generatedAt, "operational")
    : "stale";

  const pipelineAvailable = integrationData !== null;
  const alive = integrationData?.alive ?? false;
  const ready = integrationData?.ready ?? false;
  const phase2Ready = integrationData?.phase2Ready ?? false;

  const overallAvailable = frontendDataAvailable || pipelineAvailable;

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

export function mapPipelineResponse(
  integrationData: IntegrationPipelineDetails | null,
  statusBarData: StatusBarPipelineData | null
) {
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
  if (statusBarData) {
    const generatedAt = statusBarData.observed_at || null;
    const freshness = calculateFreshness(generatedAt, "operational");
    const isReady = statusBarData.service_ready === true;

    return {
      available: true,
      alive: true,
      ready: isReady,
      phase2Ready:
        statusBarData.state === "SUCCEEDED" ||
        statusBarData.state === "RUNNING",
      lastRunId: statusBarData.run_id || null,
      lastRunStatus: statusBarData.state || null,
      lastRunFinishedAt: null,
      runStatusCounts: {},
      queueDepth: 0,
      readiness: {
        status: statusBarData.state || "unknown",
        contractsValid: true,
        phase2FrozenFilesValid: true,
        databaseReady: true,
        chromaReady: true,
        embeddingModelWarm: true,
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
      phase2Tag: null,
      phase2Commit: null,
    },
    latestResultCount: null,
    source: "none" as const,
    generatedAt: null,
    servedAt,
    freshness: "stale" as FreshnessStatus,
  };
}

export function mapSystemSummary(status: Laptop1Status | null) {
  if (!status) return null;

  const healthyCount = status.services.filter(s => s.health_score >= 90).length;
  const degradedCount = status.services.filter(
    s => s.health_score >= 50 && s.health_score < 90
  ).length;
  const unhealthyCount = status.services.filter(
    s => s.health_score < 50
  ).length;

  return {
    healthScore: status.system_health_score,
    activeWarnings: status.active_warnings,
    serviceCount: status.services.length,
    healthyServiceCount: healthyCount,
    degradedServiceCount: degradedCount,
    unhealthyServiceCount: unhealthyCount,
    sourceTimestamp: status.timestamp,
    freshness: calculateFreshness(status.timestamp, "operational"),
  };
}

export function normalizeServiceName(name: string): string {
  return name.replace(/^tcp_aum-/, "").replace(/-1$/, "");
}

export function mapInfrastructure(status: Laptop1Status | null) {
  if (!status) return [];

  return status.services.map(s => {
    let healthState = "unavailable";
    if (s.docker_status !== "running") {
      healthState = "unavailable";
    } else if (s.health_score >= 90) {
      healthState = "healthy";
    } else if (s.health_score >= 50) {
      healthState = "degraded";
    } else {
      healthState = "unhealthy";
    }

    return {
      id: normalizeServiceName(s.name),
      name: s.name,
      dockerStatus: s.docker_status,
      healthCheck: s.health_check,
      healthScore: s.health_score,
      cpu: s.cpu_percent,
      memory: s.memory_percent,
      anomalyScore: s.anomaly_score,
      healthState,
      dependencyStates: s.dependency_states,
    };
  });
}

export function mapInfrastructureDetail(
  status: Laptop1Status | null,
  rawTelemetry: RawTelemetryData | null,
  serviceId: string
) {
  if (!status || !status.services) return null;

  const targetNorm = normalizeServiceName(serviceId).toLowerCase();

  // Match by normalized ID or exact name
  const service = status.services.find(
    s =>
      normalizeServiceName(s.name).toLowerCase() === targetNorm ||
      s.name.toLowerCase() === targetNorm
  );

  if (!service) return null;

  const rawContainer = rawTelemetry?.containers?.find(
    c =>
      normalizeServiceName(c.name).toLowerCase() === targetNorm ||
      c.name.toLowerCase() === targetNorm
  );

  let healthState: "healthy" | "degraded" | "unhealthy" | "unavailable" =
    "unavailable";
  if (service.docker_status !== "running") {
    healthState = "unavailable";
  } else if (service.health_score >= 90) {
    healthState = "healthy";
  } else if (service.health_score >= 50) {
    healthState = "degraded";
  } else {
    healthState = "unhealthy";
  }

  const generatedAt = status.timestamp || rawTelemetry?.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "operational");

  return {
    id: normalizeServiceName(service.name),
    name: service.name,
    dockerStatus: service.docker_status,
    healthCheck: service.health_check,
    healthState,
    healthScore: service.health_score,
    cpuPercent: service.cpu_percent,
    memoryPercent: service.memory_percent,
    anomalyScore: service.anomaly_score,
    networkRx: rawContainer?.network_rx_rate ?? null,
    networkTx: rawContainer?.network_tx_rate ?? null,
    startedAt: rawContainer?.started_at ?? null,
    exitCode: rawContainer?.exit_code ?? null,
    dependencyStates: service.dependency_states || {},
    lastUpdated: generatedAt || new Date().toISOString(),
    freshness,
  };
}

export function mapTopology(
  canonical: CanonicalTopology | null,
  status: Laptop1Status | null
) {
  if (!canonical || !canonical.services)
    return { nodes: [], edges: [], meta: {} };

  const nodes: any[] = [];
  const edges: any[] = [];
  const statusMap = new Map<string, any>();

  if (status && status.services) {
    for (const s of status.services) {
      statusMap.set(normalizeServiceName(s.name), s);
    }
  }

  for (const [serviceName, serviceConfig] of Object.entries(
    canonical.services
  )) {
    const normalizedName = normalizeServiceName(serviceName);
    const liveStatus = statusMap.get(normalizedName);

    let healthState = "unavailable";
    if (liveStatus) {
      if (liveStatus.docker_status !== "running") {
        healthState = "unavailable";
      } else if (liveStatus.health_score >= 90) {
        healthState = "healthy";
      } else if (liveStatus.health_score >= 50) {
        healthState = "warning";
      } else {
        healthState = "critical";
      }
    }

    let type = "service";
    if (serviceConfig.labels) {
      if (Array.isArray(serviceConfig.labels)) {
        const roleLabel = serviceConfig.labels.find((l: string) =>
          l.startsWith("ara.topology.role=")
        );
        if (roleLabel) type = roleLabel.split("=")[1];
      } else {
        type = (serviceConfig.labels as any)["ara.topology.role"] || "service";
      }
    }

    nodes.push({
      id: normalizedName,
      name: normalizedName,
      type,
      status: healthState,
      healthScore: liveStatus?.health_score ?? null,
      cpu: liveStatus ? `${liveStatus.cpu_percent}%` : "—",
      mem: liveStatus ? `${liveStatus.memory_percent}%` : "—",
      latency: "—",
      errors: "—",
      anomalyScore: liveStatus?.anomaly_score ?? null,
    });

    if (serviceConfig.depends_on) {
      let deps: string[] = [];
      if (Array.isArray(serviceConfig.depends_on)) {
        deps = serviceConfig.depends_on;
      } else {
        deps = Object.keys(serviceConfig.depends_on);
      }

      for (const target of deps) {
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

export function mapTimeSeries(
  data: TimeSeriesPoint[] | null,
  filters: {
    window?: string;
    service?: string;
    metric?: string;
    limit?: number;
  }
) {
  if (!data) return [];

  let filtered = data;
  if (filters.service) {
    const norm = normalizeServiceName(filters.service);
    filtered = filtered.filter(
      d =>
        normalizeServiceName(d.container) === norm ||
        d.container === filters.service
    );
  }

  const limit = Math.min(Math.max(filters.limit || 100, 1), 1000);
  filtered = filtered.slice(-limit);

  return filtered.map(d => ({
    timestamp: d.timestamp,
    container: normalizeServiceName(d.container),
    cpu: d.cpu_percent,
    memory: d.memory_percent,
    networkTx: d.network_tx,
    networkRx: d.network_rx,
  }));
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

// Helper to derive stable ID if missing (preserves canonical if present)
function getStableIncidentId(item: ProcessedIncidentItem): string {
  if (item.incident_event?.incident_id) {
    return item.incident_event.incident_id;
  }
  const target = item.incident_event?.target_service || "unknown";
  const tmpl = item.telemetry_evidence?.log_cluster_template || "";
  let hash = 0;
  for (let i = 0; i < tmpl.length; i++) {
    hash = (hash << 5) - hash + tmpl.charCodeAt(i);
    hash |= 0;
  }
  const hex = Math.abs(hash).toString(16);
  return `${target}_${hex}`;
}

export function mapIncidentList(
  data: ProcessedIncidentsData | null,
  query: {
    limit?: number;
    offset?: number;
    cursor?: string | number;
    service?: string;
    severity?: string;
    status?: string;
    since?: string;
  }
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
      source: "processed_incidents.json",
      generatedAt: null,
      servedAt,
      freshness: "stale" as FreshnessStatus,
    };
  }

  let filtered = [...data.incidents];

  if (query.service) {
    const norm = normalizeServiceName(query.service).toLowerCase();
    filtered = filtered.filter(
      i =>
        normalizeServiceName(
          i.incident_event?.target_service || ""
        ).toLowerCase() === norm ||
        (i.incident_event?.target_service || "").toLowerCase() === norm
    );
  }

  if (query.severity) {
    const sev = query.severity.toUpperCase();
    filtered = filtered.filter(
      i => (i.incident_event?.severity || "").toUpperCase() === sev
    );
  }

  if (query.status) {
    const st = query.status.toLowerCase();
    filtered = filtered.filter(
      i =>
        (i.service_health_status?.docker_status || "").toLowerCase() === st ||
        (i.service_health_status?.health_check || "").toLowerCase() === st
    );
  }

  if (query.since) {
    const sinceTime = new Date(query.since).getTime();
    if (!isNaN(sinceTime)) {
      filtered = filtered.filter(i => {
        const ts = i.latest_ts || i.earliest_ts;
        if (!ts) return true;
        return new Date(ts).getTime() >= sinceTime;
      });
    }
  }

  // Sort newest first by latest_ts or earliest_ts
  filtered.sort((a, b) => {
    const timeA = new Date(a.latest_ts || a.earliest_ts || 0).getTime();
    const timeB = new Date(b.latest_ts || b.earliest_ts || 0).getTime();
    return timeB - timeA;
  });

  const total = filtered.length;
  const limit = Math.min(Math.max(query.limit || 50, 1), 200);
  const offset = Math.max(
    typeof query.cursor === "number" ? query.cursor : query.offset || 0,
    0
  );

  const paged = filtered.slice(offset, offset + limit);
  const hasMore = offset + limit < total;
  const nextOffset = hasMore ? offset + limit : null;

  const mappedItems = paged.map(i => {
    const id = getStableIncidentId(i);
    return {
      id,
      targetService: normalizeServiceName(
        i.incident_event?.target_service || "unknown"
      ),
      severity: i.incident_event?.severity || "LOW",
      priorityScore: i.incident_event?.priority_score || 0,
      occurrenceCount: i.incident_event?.occurrence_count || 1,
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

  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");

  return {
    data: mappedItems,
    total,
    count: mappedItems.length,
    limit,
    offset,
    hasMore,
    nextOffset,
    source: "processed_incidents.json",
    generatedAt,
    servedAt,
    freshness,
  };
}

export function mapIncidentDetail(
  data: ProcessedIncidentsData | null,
  incidentId: string
) {
  if (!data || !Array.isArray(data.incidents)) return null;

  const targetId = incidentId.trim();
  const incident = data.incidents.find(i => {
    const id = getStableIncidentId(i);
    return id === targetId;
  });

  if (!incident) return null;

  const servedAt = new Date().toISOString();
  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");

  return {
    id: getStableIncidentId(incident),
    targetService: normalizeServiceName(
      incident.incident_event?.target_service || "unknown"
    ),
    severity: incident.incident_event?.severity || "LOW",
    priorityScore: incident.incident_event?.priority_score || 0,
    occurrenceCount: incident.incident_event?.occurrence_count || 1,
    earliestTimestamp: incident.earliest_ts || null,
    latestTimestamp: incident.latest_ts || null,
    systemContext: incident.system_context
      ? {
          objective: incident.system_context.objective || null,
          environment: incident.system_context.environment || null,
          currentHealthScore:
            incident.system_context.current_health_score ?? null,
          activeWarnings: incident.system_context.active_warnings ?? null,
        }
      : null,
    infrastructureTopology: incident.infrastructure_topology
      ? {
          role: incident.infrastructure_topology.role || null,
          downstreamDependencies: (
            incident.infrastructure_topology.downstream_dependencies || []
          ).map(normalizeServiceName),
          exposedPorts: incident.infrastructure_topology.exposed_ports || [],
        }
      : null,
    serviceHealthStatus: incident.service_health_status
      ? {
          dockerStatus:
            incident.service_health_status.docker_status || "unknown",
          healthCheck: incident.service_health_status.health_check || "unknown",
          dependencyStates:
            incident.service_health_status.dependency_states || {},
        }
      : null,
    telemetryEvidence: {
      logClusterTemplate:
        incident.telemetry_evidence?.log_cluster_template || "",
      logSamples: (incident.telemetry_evidence?.log_samples || []).map(s => ({
        timestamp: s.timestamp,
        level: s.level,
        content: s.content,
        traceId: s.trace_id ?? null,
        spanId: s.span_id ?? null,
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
    injectedChaosContext: incident.injected_chaos_context
      ? {
          activeInfrastructureMutations:
            incident.injected_chaos_context.active_infrastructure_mutations ||
            "",
        }
      : null,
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
  if (!data || !Array.isArray(data.incidents)) return null;

  const targetId = incidentId.trim();
  const incident = data.incidents.find(i => {
    const id = getStableIncidentId(i);
    return id === targetId;
  });

  if (!incident) return null;

  const servedAt = new Date().toISOString();
  const generatedAt = data.generated_at || null;
  const freshness = calculateFreshness(generatedAt, "batch");
  const targetService = normalizeServiceName(
    incident.incident_event?.target_service || "unknown"
  );

  const evidenceList: Array<{
    evidenceId: string;
    type: "log_template" | "log_sample" | "metric_snapshot" | "chaos_context";
    timestamp: string | null;
    service: string;
    summary: string;
    value: any;
    source: string;
    metadata: Record<string, any>;
  }> = [];

  // 1. Log Cluster Template evidence
  if (incident.telemetry_evidence?.log_cluster_template) {
    evidenceList.push({
      evidenceId: `ev_tmpl_${targetId}`,
      type: "log_template",
      timestamp: incident.latest_ts || incident.earliest_ts || null,
      service: targetService,
      summary: `Mined Log Cluster Template: ${incident.telemetry_evidence.log_cluster_template.slice(0, 100)}...`,
      value: incident.telemetry_evidence.log_cluster_template,
      source: "phase1_processor (Drain3)",
      metadata: {
        occurrenceCount: incident.incident_event?.occurrence_count || 1,
        severity: incident.incident_event?.severity || "LOW",
        priorityScore: incident.incident_event?.priority_score || 0,
      },
    });
  }

  // 2. Log Samples evidence
  if (Array.isArray(incident.telemetry_evidence?.log_samples)) {
    incident.telemetry_evidence.log_samples.forEach((sample, idx) => {
      evidenceList.push({
        evidenceId: `ev_log_${targetId}_${idx}`,
        type: "log_sample",
        timestamp: sample.timestamp || null,
        service: targetService,
        summary: `Log [${sample.level}] from ${targetService}`,
        value: sample.content,
        source: "continuous_telemetry.py",
        metadata: {
          level: sample.level,
          traceId: sample.trace_id ?? null,
          spanId: sample.span_id ?? null,
        },
      });
    });
  }

  // 3. Metrics Snapshot evidence
  if (Array.isArray(incident.telemetry_evidence?.metrics_snapshot)) {
    incident.telemetry_evidence.metrics_snapshot.forEach((metric, idx) => {
      evidenceList.push({
        evidenceId: `ev_metric_${targetId}_${idx}`,
        type: "metric_snapshot",
        timestamp: metric.timestamp || null,
        service: targetService,
        summary: `Metric snapshot for ${targetService}: CPU ${metric.cpu_percent}%, Memory ${metric.memory_usage_percent ?? metric.memory_percent ?? "—"}%`,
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

  // 4. Injected Chaos Context evidence if present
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
  const laptop1Health = mapHealthResponse(statusData, integrationData);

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
    // Get latest point per container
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
  const incidentsList = mapIncidentList(incidentsData, { limit: 5, offset: 0 });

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
