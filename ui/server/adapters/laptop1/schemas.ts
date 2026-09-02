export interface ServiceStatus {
  name: string;
  docker_status: string;
  health_check: string;
  cpu_percent: number;
  memory_percent: number;
  anomaly_score: number;
  health_score: number;
  dependency_states: Record<string, string>;
}

export interface Laptop1Status {
  timestamp: string;
  system_health_score: number;
  active_warnings: number;
  services: ServiceStatus[];
}

export function parseLaptop1Status(data: string): Laptop1Status | null {
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.timestamp || !Array.isArray(parsed.services)) return null;
    return parsed as Laptop1Status;
  } catch (error) {
    return null;
  }
}

export interface RawTelemetryContainer {
  name: string;
  status: string;
  health: string;
  started_at: string | null;
  finished_at: string | null;
  exit_code: number;
  cpu_percent: number;
  memory_usage_bytes: number;
  memory_limit_bytes: number;
  memory_percent: number;
  network_rx_bytes: number;
  network_tx_bytes: number;
  network_rx_rate: number;
  network_tx_rate: number;
  anomaly_score: number;
  active_warnings: number;
}

export interface RawTelemetryData {
  generated_at: string;
  containers: RawTelemetryContainer[];
}

export function parseRawTelemetry(data: string): RawTelemetryData | null {
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.generated_at || !Array.isArray(parsed.containers)) return null;
    return parsed as RawTelemetryData;
  } catch (error) {
    return null;
  }
}

export interface TimeSeriesPoint {
  timestamp: string;
  container: string;
  cpu_percent: number;
  memory_percent: number;
  network_tx: number;
  network_rx: number;
}

export function parseTimeSeries(data: string): TimeSeriesPoint[] | null {
  try {
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return null;
    return parsed;
  } catch (error) {
    return null;
  }
}

export interface AnalyticsData {
  generated_at: string;
  system_health_score: number;
  active_warnings: number;
  health_history: Array<{
    timestamp: string;
    score: number;
  }>;
}

export function parseAnalytics(data: string): AnalyticsData | null {
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    if (!Array.isArray(parsed.health_history)) return null;
    return parsed as AnalyticsData;
  } catch (error) {
    return null;
  }
}

export interface CanonicalTopology {
  services: Record<
    string,
    {
      depends_on?: string[] | Record<string, any>;
      labels?: string[] | Record<string, string>;
      [key: string]: any;
    }
  >;
}

export interface LogSample {
  timestamp: string;
  level: string;
  content: string;
  trace_id?: string | null;
  span_id?: string | null;
}

export interface MetricsSnapshot {
  timestamp: string;
  cpu_percent: number;
  memory_usage_bytes?: number;
  memory_usage_percent?: number;
  memory_percent?: number;
}

export interface TelemetryEvidence {
  log_cluster_template: string;
  log_samples: LogSample[];
  metrics_snapshot: MetricsSnapshot[];
}

export interface IncidentEvent {
  incident_id: string;
  target_service: string;
  priority_score: number;
  severity: string;
  occurrence_count: number;
}

export interface InfrastructureTopology {
  role?: string;
  downstream_dependencies?: string[];
  exposed_ports?: string[];
}

export interface ServiceHealthStatus {
  docker_status?: string;
  health_check?: string;
  dependency_states?: Record<string, any>;
}

export interface SystemContext {
  objective?: string;
  environment?: string;
  current_health_score?: number;
  active_warnings?: number;
  [key: string]: any;
}

export interface InjectedChaosContext {
  active_infrastructure_mutations?: string;
}

export interface ProcessedIncidentItem {
  earliest_ts?: string;
  latest_ts?: string;
  system_context?: SystemContext;
  incident_event: IncidentEvent;
  infrastructure_topology?: InfrastructureTopology;
  service_health_status?: ServiceHealthStatus;
  telemetry_evidence: TelemetryEvidence;
  injected_chaos_context?: InjectedChaosContext;
}

export interface ProcessedIncidentsData {
  generated_at: string;
  incidents: ProcessedIncidentItem[];
}

export function parseProcessedIncidents(
  data: string
): ProcessedIncidentsData | null {
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    if (!Array.isArray(parsed.incidents)) return null;
    return {
      generated_at: parsed.generated_at || new Date().toISOString(),
      incidents: parsed.incidents,
    };
  } catch (error) {
    return null;
  }
}

export interface IntegrationReadyzData {
  status: string;
  phase2_tag?: string | null;
  phase2_commit?: string | null;
  phase2_frozen_files_valid?: boolean;
  contracts_valid?: boolean;
  database_ready?: boolean;
  chroma_ready?: boolean;
  embedding_model_warm?: boolean;
  queue_depth?: number;
}

export interface IntegrationStatusData {
  service?: string;
  phase2_ready?: boolean;
  last_run_id?: string | null;
  last_run_status?: string | null;
  run_status_counts?: Record<string, number>;
}

export interface IntegrationHealthData {
  service?: string;
  healthy?: boolean;
  last_run_id?: string | null;
  last_run_status?: string | null;
  last_run_finished_at?: string | null;
  phase2_ready?: boolean;
  pending_runs?: number;
  uptime_seconds?: number;
  checked_at?: string;
}

export interface StatusBarPipelineData {
  schema_version?: string;
  revision?: number;
  scope?: string;
  state: string;
  progress_percent?: number;
  run_id?: string | null;
  observed_at: string;
  service_ready?: boolean;
  components?: Array<{
    component: string;
    state: string;
    path: string;
  }>;
}

export function parseStatusBarPipeline(
  data: string
): StatusBarPipelineData | null {
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.state || !parsed.observed_at) return null;
    return parsed as StatusBarPipelineData;
  } catch (error) {
    return null;
  }
}
