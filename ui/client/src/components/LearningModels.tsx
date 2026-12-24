import React, { useEffect, useState } from 'react';
import { AlertCircle, Brain, RefreshCw, ShieldCheck } from 'lucide-react';

interface RlAdvisoryEntry {
  timestamp: string;
  run_id?: string | null;
  correlation_id?: string | null;
  action_id?: string | null;
  decision?: string | null;
  advisory: Record<string, unknown>;
}

export function LearningModels() {
  const [advisories, setAdvisories] = useState<RlAdvisoryEntry[]>([]);
  const [canOverride, setCanOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/rl/summary');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setCanOverride(Boolean(data.rl_advisory_can_override_policy));
      setAdvisories(Array.isArray(data.advisories) ? data.advisories : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load RL advisory summary');
      setAdvisories([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line-1)] pb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Brain className="w-6 h-6 text-purple-400" />
          <div>
            <h1 className="text-3xl font-bold text-[var(--ink-1)] tracking-tight">RL Advisory & Learning</h1>
            <p className="text-sm text-[var(--ink-2)]">
              Live RL advisory telemetry logged alongside policy decisions (strictly informational)
            </p>
          </div>
        </div>
        <button
          onClick={() => void loadSummary()}
          className="px-3 py-2 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] hover:bg-[var(--surface-1)] text-sm flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-[var(--ok)]" />
          <div>
            <p className="text-sm font-semibold text-[var(--ink-1)]">
              Policy Override Guard: {canOverride ? 'Enabled' : 'Disabled (Advisory-Only)'}
            </p>
            <p className="text-xs text-[var(--ink-2)]">
              Configured by `rl_advisory_can_override_policy` in `config/policy.yaml`. RL recommendations never bypass the safety or policy gate.
            </p>
          </div>
        </div>
        <span className="text-xs font-mono px-2.5 py-1 rounded bg-[var(--surface-1)] text-[var(--ink-2)]">
          {advisories.length} logged advisories
        </span>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--err)] flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <div>
            <p className="font-semibold">RL summary unavailable</p>
            <p className="text-xs text-[var(--err)]/80">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-8 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)]">
          Loading RL advisory telemetry...
        </div>
      ) : advisories.length === 0 ? (
        <div className="p-8 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)]">
          No RL advisory episodes recorded yet. Advisory telemetry appears here after Phase 3/4 runs complete.
        </div>
      ) : (
        <div className="space-y-3">
          {advisories.map((item, idx) => (
            <div
              key={`${item.timestamp}-${idx}`}
              className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-300">
                    {item.decision || 'POLICY'}
                  </span>
                  {item.run_id && <span className="text-[var(--ink-2)]">run: {item.run_id}</span>}
                  {item.action_id && <span className="text-[var(--cobalt)]">action: {item.action_id}</span>}
                </div>
                <span className="text-zinc-500">{item.timestamp}</span>
              </div>
              <pre className="text-xs font-mono text-[var(--ink-2)] bg-[var(--surface-2)] p-3 rounded-lg overflow-x-auto">
                {JSON.stringify(item.advisory, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
