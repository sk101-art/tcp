const INTEGRATION_URL = process.env.LAPTOP1_INTEGRATION_URL || "http://127.0.0.1:8102";

export interface IntegrationHealth {
  alive: boolean;
  ready: boolean;
  phase2Ready: boolean;
}

export async function fetchIntegrationHealth(): Promise<IntegrationHealth | null> {
  let alive = false;
  let ready = false;
  let phase2Ready = false;

  try {
    // Check healthz for liveness
    const healthzRes = await fetch(`${INTEGRATION_URL}/healthz`, {
      signal: AbortSignal.timeout(2000), // 2 second timeout
    });
    if (healthzRes.ok) {
      alive = true;
    }

    // Check readyz for readiness
    const readyzRes = await fetch(`${INTEGRATION_URL}/readyz`, {
      signal: AbortSignal.timeout(2000),
    });
    
    // It might return 503 if not ready, but we should parse the JSON to get specifics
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
