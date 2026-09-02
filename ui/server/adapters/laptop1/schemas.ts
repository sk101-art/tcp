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
