import React, { useEffect, useState } from 'react';
import { AlertCircle, Lock, RefreshCw, Shield } from 'lucide-react';

interface PolicyConfig {
  auto_execute?: {
    required_tier?: string;
    min_confidence?: number;
    require_shadow_verified?: boolean;
    require_no_veto?: boolean;
    require_allowlisted_plan?: boolean;
  };
  rl_advisory_can_override_policy?: boolean;
  allowed_actions?: string[];
  allowed_targets?: string[];
  recovery?: {
    timeout_seconds?: number;
    poll_interval_seconds?: number;
  };
}

interface PolicyDecisionEntry {
  timestamp: string;
  run_id?: string | null;
  action_id?: string | null;
  payload?: {
    decision?: string;
    confidence?: number;
    shadow_status?: string;
    reasons?: string[];
  };
}

export function PolicyManagement() {
  const [config, setConfig] = useState<PolicyConfig | null>(null);
  const [decisions, setDecisions] = useState<PolicyDecisionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPolicy = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/policy');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setConfig(data.config || null);
      setDecisions(Array.isArray(data.decisions) ? data.decisions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policy configuration');
      setConfig(null);
      setDecisions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPolicy();
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line-1)] pb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Shield className="w-6 h-6 text-[var(--ok)]" />
          <div>
            <h1 className="text-3xl font-bold text-[var(--ink-1)] tracking-tight">Policy Gate & Allowlist</h1>
            <p className="text-sm text-[var(--ink-2)]">
              Read-only view of `config/policy.yaml` and real policy gate decisions
            </p>
          </div>
        </div>
        <button
          onClick={() => void loadPolicy()}
          className="px-3 py-2 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] hover:bg-[var(--surface-1)] text-sm flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--err)] flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <div>
            <p className="font-semibold">Policy service unavailable</p>
            <p className="text-xs text-[var(--err)]/80">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-8 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)]">
          Loading policy configuration...
        </div>
      ) : (
        <>
          {config && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-3">
                <div className="flex items-center gap-2 text-[var(--ink-1)] font-semibold">
                  <Lock className="w-4 h-4 text-[var(--cobalt)]" />
                  Auto-Execute Gate
                </div>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <dt className="text-[var(--ink-2)]">Required Tier</dt>
                  <dd className="font-mono text-[var(--ink-1)]">{config.auto_execute?.required_tier || 'N/A'}</dd>
                  <dt className="text-[var(--ink-2)]">Min Confidence</dt>
                  <dd className="font-mono text-[var(--ink-1)]">{config.auto_execute?.min_confidence ?? 'N/A'}%</dd>
                  <dt className="text-[var(--ink-2)]">Require Shadow Verified</dt>
                  <dd className="font-mono text-[var(--ink-1)]">{String(config.auto_execute?.require_shadow_verified ?? true)}</dd>
                  <dt className="text-[var(--ink-2)]">Require No Veto</dt>
                  <dd className="font-mono text-[var(--ink-1)]">{String(config.auto_execute?.require_no_veto ?? true)}</dd>
                  <dt className="text-[var(--ink-2)]">RL Override</dt>
                  <dd className="font-mono text-[var(--ink-1)]">{String(config.rl_advisory_can_override_policy ?? false)}</dd>
                </dl>
              </div>

              <div className="p-5 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-3">
                <div className="text-[var(--ink-1)] font-semibold">Allowlisted Actions & Targets</div>
                <div className="space-y-2 text-xs">
                  <div>
                    <p className="text-[var(--ink-2)] mb-1">Allowed Actions</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(config.allowed_actions || []).map((a) => (
                        <span key={a} className="px-2 py-0.5 rounded bg-[var(--ok-wash)] text-[var(--ok)] font-mono">
                          {a}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[var(--ink-2)] mb-1">Allowed Targets</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(config.allowed_targets || []).map((t) => (
                        <span key={t} className="px-2 py-0.5 rounded bg-[var(--surface-1)] text-[var(--ink-1)] font-mono">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink-1)]">Recent Policy Decisions</h2>
            {decisions.length === 0 ? (
              <div className="p-6 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)] text-sm">
                No policy decisions recorded yet.
              </div>
            ) : (
              <div className="space-y-2">
                {decisions.map((d, idx) => (
                  <div
                    key={`${d.timestamp}-${idx}`}
                    className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-[var(--cobalt-bg)] text-[var(--cobalt)] font-semibold">
                          {d.payload?.decision || 'UNKNOWN'}
                        </span>
                        {d.action_id && <span className="text-[var(--ink-1)]">{d.action_id}</span>}
                        {d.payload?.confidence !== undefined && (
                          <span className="text-[var(--ink-2)]">conf: {d.payload.confidence}%</span>
                        )}
                        {d.payload?.shadow_status && (
                          <span className="text-[var(--ink-2)]">shadow: {d.payload.shadow_status}</span>
                        )}
                      </div>
                      <span className="text-zinc-500">{d.timestamp}</span>
                    </div>
                    {Array.isArray(d.payload?.reasons) && d.payload.reasons.length > 0 && (
                      <ul className="text-xs text-[var(--ink-2)] list-disc list-inside">
                        {d.payload.reasons.map((r, rIdx) => (
                          <li key={rIdx}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
