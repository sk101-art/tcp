const INTEGRATION_URL =
  process.env.LAPTOP1_INTEGRATION_URL || "http://127.0.0.1:8102";
const ENGINE_API_URL =
  process.env.ENGINE_API_URL || "http://127.0.0.1:8100";

export interface EngineRunSnapshot {
  run_id: string | null;
  incident_id: string | null;
  correlation_id?: string | null;
  state: string;
  simulated?: boolean;
  stream_publish_failures?: number;
  stream_events?: Array<Record<string, any>>;
  result?: { simulated?: boolean; stream_publish_failures?: number } | null;
}

export async function fetchCurrentEngineRun(): Promise<EngineRunSnapshot | null> {
  try {
    const res = await fetch(`${ENGINE_API_URL}/api/runs/current`, {
      signal: AbortSignal.timeout(1000),
    });
    if (!res.ok) return null;
    return (await res.json()) as EngineRunSnapshot;
  } catch {
    return null;
  }
}

export interface IntegrationHealth {
  alive: boolean;
  ready: boolean;
  phase2Ready: boolean;
}

export interface IntegrationPipelineDetails {
  alive: boolean;
  ready: boolean;
  phase2Ready: boolean;
  lastRunId: string | null;
  lastRunStatus: string | null;
  lastRunFinishedAt: string | null;
  runStatusCounts: Record<string, number>;
  queueDepth: number;
  contractsValid: boolean;
  phase2FrozenFilesValid: boolean;
  databaseReady: boolean;
  chromaReady: boolean;
  embeddingModelWarm: boolean;
  latestResultCount: number | null;
  uptimeSeconds: number;
  checkedAt: string;
  status: string;
  phase2Tag: string | null;
  phase2Commit: string | null;
}

export async function fetchIntegrationHealth(): Promise<IntegrationHealth | null> {
  let alive = false;
  let ready = false;
  let phase2Ready = false;

  try {
    const healthzRes = await fetch(`${INTEGRATION_URL}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    if (healthzRes.ok) {
      alive = true;
    }

    const readyzRes = await fetch(`${INTEGRATION_URL}/readyz`, {
      signal: AbortSignal.timeout(2000),
    });

    if (readyzRes.ok || readyzRes.status === 503) {
      try {
        const readyData = await readyzRes.json();
        if (readyData.status === "ready") {
          ready = true;
        }
        if (readyData.phase2_frozen_files_valid && readyData.chroma_ready) {
          phase2Ready = true;
        }
      } catch (e) {
        // Ignored
      }
    }

    return { alive, ready, phase2Ready };
  } catch (error) {
    return null;
  }
}

export async function fetchIntegrationPipeline(): Promise<IntegrationPipelineDetails | null> {
  let alive = false;
  let ready = false;
  let phase2Ready = false;
  let lastRunId: string | null = null;
  let lastRunStatus: string | null = null;
  let lastRunFinishedAt: string | null = null;
  let runStatusCounts: Record<string, number> = {};
  let queueDepth = 0;
  let contractsValid = false;
  let phase2FrozenFilesValid = false;
  let databaseReady = false;
  let chromaReady = false;
  let embeddingModelWarm = false;
  let latestResultCount: number | null = null;
  let uptimeSeconds = 0;
  let checkedAt = new Date().toISOString();
  let status = "not_ready";
  let phase2Tag: string | null = null;
  let phase2Commit: string | null = null;

  try {
    // 1. Check healthz for liveness
    const healthzRes = await fetch(`${INTEGRATION_URL}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    if (healthzRes.ok) {
      alive = true;
    } else {
      return null;
    }

    // 2. Fetch /readyz
    try {
      const readyzRes = await fetch(`${INTEGRATION_URL}/readyz`, {
        signal: AbortSignal.timeout(2000),
      });
      if (readyzRes.ok || readyzRes.status === 503) {
        const readyData = await readyzRes.json();
        status = readyData.status || "not_ready";
        ready = readyData.status === "ready";
        phase2Tag = readyData.phase2_tag ?? null;
        phase2Commit = readyData.phase2_commit ?? null;
        phase2FrozenFilesValid = Boolean(readyData.phase2_frozen_files_valid);
        contractsValid = Boolean(readyData.contracts_valid);
        databaseReady = Boolean(readyData.database_ready);
        chromaReady = Boolean(readyData.chroma_ready);
        embeddingModelWarm = Boolean(readyData.embedding_model_warm);
        queueDepth =
          typeof readyData.queue_depth === "number" ? readyData.queue_depth : 0;
        phase2Ready =
          phase2FrozenFilesValid && chromaReady && embeddingModelWarm;
      }
    } catch (e) {
      // Ignored
    }

    // 3. Fetch /health
    try {
      const healthRes = await fetch(`${INTEGRATION_URL}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (healthRes.ok) {
        const healthData = await healthRes.json();
        if (healthData.last_run_id) lastRunId = healthData.last_run_id;
        if (healthData.last_run_status)
          lastRunStatus = healthData.last_run_status;
        if (healthData.last_run_finished_at)
          lastRunFinishedAt = healthData.last_run_finished_at;
        if (typeof healthData.uptime_seconds === "number")
          uptimeSeconds = healthData.uptime_seconds;
        if (healthData.checked_at) checkedAt = healthData.checked_at;
        if (typeof healthData.pending_runs === "number" && queueDepth === 0) {
          queueDepth = healthData.pending_runs;
        }
      }
    } catch (e) {
      // Ignored
    }

    // 4. Fetch /status
    try {
      const statusRes = await fetch(`${INTEGRATION_URL}/status`, {
        signal: AbortSignal.timeout(2000),
      });
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        if (!lastRunId && statusData.last_run_id)
          lastRunId = statusData.last_run_id;
        if (!lastRunStatus && statusData.last_run_status)
          lastRunStatus = statusData.last_run_status;
        if (statusData.run_status_counts)
          runStatusCounts = statusData.run_status_counts;
      }
    } catch (e) {
      // Ignored
    }

    // 5. Query last job result count if run_id is known
    if (lastRunId) {
      try {
        const jobRes = await fetch(
          `${INTEGRATION_URL}/internal/v1/jobs/${lastRunId}`,
          {
            signal: AbortSignal.timeout(2000),
          }
        );
        if (jobRes.ok) {
          const jobData = await jobRes.json();
          if (typeof jobData.result_count === "number") {
            latestResultCount = jobData.result_count;
          }
        }
      } catch (e) {
        // Ignored
      }
    }

    return {
      alive,
      ready,
      phase2Ready,
      lastRunId,
      lastRunStatus,
      lastRunFinishedAt,
      runStatusCounts,
      queueDepth,
      contractsValid,
      phase2FrozenFilesValid,
      databaseReady,
      chromaReady,
      embeddingModelWarm,
      latestResultCount,
      uptimeSeconds,
      checkedAt,
      status,
      phase2Tag,
      phase2Commit,
    };
  } catch (error) {
    return null;
  }
}
