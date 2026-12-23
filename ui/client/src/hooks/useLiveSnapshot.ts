import { useEffect, useState } from 'react';

export interface SourceMeta {
  measured_at: string | null;
  age_seconds: number | null;
  stale: boolean;
  error?: string | null;
}

export interface ContainerHistoryPoint {
  ts: string;
  epoch: number;
  cpu_pct: number | null;
  mem_pct: number | null;
  p95_ms: number | null;
  err_rate: number | null;
}

export interface SnapshotContainer {
  name: string;
  health: string;
  docker_state?: string | null;
  docker_status?: string | null;
  cpu_pct: number | null;
  mem_pct: number | null;
  mem_used_mb?: number | null;
  mem_limit_mb?: number | null;
  net_io?: string | null;
  restarts?: number | null;
  actuator_status?: string | null;
  probe_latency_ms?: number | null;
  p95_ms?: number | null;
  err_rate?: number | null;
  measured_at?: string | null;
  stale?: boolean;
  history?: ContainerHistoryPoint[];
}

export interface LiveSnapshot {
  as_of: string;
  sources: Record<string, SourceMeta>;
  containers: SnapshotContainer[];
  actuators: Record<string, { status: string; probe_latency_ms: number | null; measured_at: string; stale?: boolean }>;
  prometheus: Record<string, { p95_ms?: number | null; err_rate?: number | null; measured_at?: string }>;
  ollama: {
    reachable: boolean;
    measured_at?: string;
    models: Array<{
      name: string;
      model: string;
      gpu_pct: number;
      cpu_pct: number;
      processor: string;
    }>;
  };
  nats: {
    connected: boolean;
    heartbeat_age_seconds: number | null;
    laptop2_healthy: boolean;
    measured_at?: string;
  };
  incidents: any[];
  top_incident: any | null;
  current_run: any;
}

export function useLiveSnapshot() {
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastReceivedMs, setLastReceivedMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;

    fetch('/api/live/snapshot')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!active) return;
        setSnapshot(data);
        setLastReceivedMs(Date.now());
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Live snapshot unavailable');
      });

    try {
      es = new EventSource('/api/live/stream');
      es.onmessage = (ev) => {
        if (!active || !ev.data) return;
        try {
          const msg = JSON.parse(ev.data);
          if ((msg.type === 'snapshot.full' || msg.type === 'snapshot.delta') && msg.snapshot) {
            setSnapshot(msg.snapshot);
            setLastReceivedMs(Date.now());
            setError(null);
          }
        } catch {
          // ignore malformed keepalive
        }
      };
      es.onerror = () => {
        // Keep last snapshot and let age_seconds mark stale after 15s
      };
    } catch {
      // EventSource not supported in some test envs
    }

    return () => {
      active = false;
      es?.close();
    };
  }, []);

  const ageSeconds = lastReceivedMs !== null ? Math.max(0, Math.floor((nowMs - lastReceivedMs) / 1000)) : null;
  const isStale = ageSeconds !== null && ageSeconds > 15;

  return { snapshot, error, ageSeconds, isStale };
}
