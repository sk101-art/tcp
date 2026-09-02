import { Laptop1Status } from "./schemas";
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
