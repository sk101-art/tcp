export interface Laptop1Status {
  timestamp: string;
  system_health_score: number;
  active_warnings: number;
  services: Array<{
    name: string;
    docker_status: string;
    health_check: string;
    cpu_percent: number;
    memory_percent: number;
    anomaly_score: number;
    health_score: number;
    dependency_states: Record<string, string>;
  }>;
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
  services: Record<string, {
    depends_on?: string[] | Record<string, any>;
    labels?: string[] | Record<string, string>;
    [key: string]: any;
  }>;
}
