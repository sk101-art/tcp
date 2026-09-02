import { Laptop1Status, CanonicalTopology, TimeSeriesPoint, AnalyticsData } from "./schemas";
import { calculateFreshness, FreshnessStatus } from "./freshness";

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
  const freshness = generatedAt ? calculateFreshness(generatedAt) : "stale";
  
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

export function mapSystemSummary(status: Laptop1Status | null) {
  if (!status) return null;
  
  const healthyCount = status.services.filter(s => s.health_score >= 90).length;
  const degradedCount = status.services.filter(s => s.health_score >= 50 && s.health_score < 90).length;
  const unhealthyCount = status.services.filter(s => s.health_score < 50).length;

  return {
    healthScore: status.system_health_score,
    activeWarnings: status.active_warnings,
    serviceCount: status.services.length,
    healthyServiceCount: healthyCount,
    degradedServiceCount: degradedCount,
    unhealthyServiceCount: unhealthyCount,
    sourceTimestamp: status.timestamp,
    freshness: calculateFreshness(status.timestamp)
  };
}

export function mapInfrastructure(status: Laptop1Status | null) {
  if (!status) return [];
  
  return status.services.map(s => {
    let healthState = 'unavailable';
    if (s.docker_status !== 'running') {
      healthState = 'unavailable';
    } else if (s.health_score >= 90) {
      healthState = 'healthy';
    } else if (s.health_score >= 50) {
      healthState = 'degraded';
    } else {
      healthState = 'unhealthy';
    }

    return {
      id: s.name,
      name: s.name,
      dockerStatus: s.docker_status,
      healthCheck: s.health_check,
      healthScore: s.health_score,
      cpu: s.cpu_percent,
      memory: s.memory_percent,
      anomalyScore: s.anomaly_score,
      healthState,
      dependencyStates: s.dependency_states
    };
  });
}

function normalizeServiceName(name: string): string {
  // Sometimes containers might be prefixed or suffixed, though typically they match.
  // We'll trust exact matches for now, or strip 'tcp_aum-' prefixes if any exist.
  return name.replace(/^tcp_aum-/, '').replace(/-1$/, '');
}

export function mapTopology(canonical: CanonicalTopology | null, status: Laptop1Status | null) {
  if (!canonical || !canonical.services) return { nodes: [], edges: [], meta: {} };

  const nodes: any[] = [];
  const edges: any[] = [];
  const statusMap = new Map<string, any>();
  
  if (status && status.services) {
    for (const s of status.services) {
      statusMap.set(normalizeServiceName(s.name), s);
    }
  }

  for (const [serviceName, serviceConfig] of Object.entries(canonical.services)) {
    const normalizedName = normalizeServiceName(serviceName);
    const liveStatus = statusMap.get(normalizedName);
    
    let healthState = 'unavailable';
    if (liveStatus) {
      if (liveStatus.docker_status !== 'running') {
        healthState = 'unavailable';
      } else if (liveStatus.health_score >= 90) {
        healthState = 'healthy';
      } else if (liveStatus.health_score >= 50) {
        healthState = 'warning'; // UI expects 'warning' or 'degraded'
      } else {
        healthState = 'critical';
      }
    }

    // Role from labels
    let type = 'service';
    if (serviceConfig.labels) {
      if (Array.isArray(serviceConfig.labels)) {
        const roleLabel = serviceConfig.labels.find((l: string) => l.startsWith('ara.topology.role='));
        if (roleLabel) type = roleLabel.split('=')[1];
      } else {
        type = (serviceConfig.labels as any)['ara.topology.role'] || 'service';
      }
    }

    nodes.push({
      id: normalizedName,
      name: normalizedName,
      type,
      status: healthState, // UI maps this directly
      healthScore: liveStatus?.health_score ?? null,
      cpu: liveStatus ? \\%\ : '—',
      mem: liveStatus ? \\%\ : '—',
      latency: '—', // Laptop 1 doesn't provide edge latency universally
      errors: '—',
      anomalyScore: liveStatus?.anomaly_score ?? null
    });

    // Parse edges from depends_on
    if (serviceConfig.depends_on) {
      let deps: string[] = [];
      if (Array.isArray(serviceConfig.depends_on)) {
        deps = serviceConfig.depends_on;
      } else {
        deps = Object.keys(serviceConfig.depends_on);
      }

      for (const target of deps) {
        const normalizedTarget = normalizeServiceName(target);
        const depState = liveStatus?.dependency_states?.[normalizedTarget] || 'unknown';
        
        edges.push({
          source: normalizedName,
          target: normalizedTarget,
          status: depState === 'healthy' ? 'healthy' : (depState === 'unknown' ? 'unknown' : 'degraded')
        });
      }
    }
  }

  return { nodes, edges, meta: { source: 'docker-compose' } };
}

export function mapTimeSeries(data: TimeSeriesPoint[] | null, filters: { window?: string, service?: string, metric?: string, limit?: number }) {
  if (!data) return [];
  
  let filtered = data;
  if (filters.service) {
    filtered = filtered.filter(d => d.container === filters.service);
  }
  
  // Naive window filter assuming time is sorted or we just take the last N items.
  // The actual JSON is large, we should return bounded points.
  if (filters.limit) {
    filtered = filtered.slice(-filters.limit);
  } else {
    // Default limit
    filtered = filtered.slice(-100);
  }
  
  return filtered.map(d => ({
    timestamp: d.timestamp,
    container: d.container,
    cpu: d.cpu_percent,
    memory: d.memory_percent,
    networkTx: d.network_tx,
    networkRx: d.network_rx
  }));
}

export function mapHealthHistory(data: AnalyticsData | null) {
  if (!data) return [];
  return data.health_history.slice(-100).map(h => ({
    timestamp: h.timestamp,
    score: h.score
  }));
}
