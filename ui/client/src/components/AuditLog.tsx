import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Search,
  Shield,
} from 'lucide-react';

interface BackendAuditEntry {
  timestamp: string;
  event_type: string;
  run_id?: string | null;
  correlation_id?: string | null;
  action_id?: string | null;
  replayed?: boolean;
  payload?: Record<string, unknown>;
}

export function AuditLog() {
  const [entries, setEntries] = useState<BackendAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>('all');

  const loadAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/audit?limit=200');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit log');
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAudit();
  }, []);

  const eventTypes = useMemo(() => {
    const types = new Set<string>();
    entries.forEach((e) => {
      if (e.event_type) types.add(e.event_type);
    });
    return Array.from(types).sort();
  }, [entries]);

  const filtered = useMemo(() => {
    return entries.filter((entry) => {
      if (filterType !== 'all' && entry.event_type !== filterType) {
        return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        entry.event_type.toLowerCase().includes(q) ||
        (entry.run_id || '').toLowerCase().includes(q) ||
        (entry.action_id || '').toLowerCase().includes(q) ||
        JSON.stringify(entry.payload || {}).toLowerCase().includes(q)
      );
    });
  }, [entries, filterType, searchTerm]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autosre-audit-${new Date().toISOString().slice(0, 19)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line-1)] pb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Shield className="w-6 h-6 text-[var(--cobalt)]" />
          <div>
            <h1 className="text-3xl font-bold text-[var(--ink-1)] tracking-tight">Audit Log</h1>
            <p className="text-sm text-[var(--ink-2)]">
              Immutable policy, approval, execution, and recovery audit trail from `runtime/audit/*.jsonl`
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void loadAudit()}
            className="px-3 py-2 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] hover:bg-[var(--surface-1)] text-sm flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={exportJson}
            disabled={filtered.length === 0}
            className="px-3 py-2 rounded-lg bg-[var(--cobalt-bg)] hover:bg-[var(--cobalt-bg)] disabled:opacity-70 disabled:cursor-not-allowed text-[var(--cobalt-ink)] font-medium text-sm flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export JSON
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--err)] flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <div>
            <p className="font-semibold">Audit store unavailable</p>
            <p className="text-xs text-[var(--err)]/80">{error}</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search event type, run ID, action ID, payload..."
            className="w-full pl-9 pr-3 py-2 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg text-sm text-[var(--ink-1)] placeholder-zinc-500 focus:outline-none focus:border-[var(--cobalt)]"
          />
        </div>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-2 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg text-sm text-[var(--ink-1)]"
        >
          <option value="all">All Event Types ({entries.length})</option>
          {eventTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="p-8 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)]">
          Loading audit events...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-center text-[var(--ink-2)]">
          No audit events recorded yet. Run an incident or scenario in Live Incident Theater to populate the audit trail.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry, idx) => {
            const isFailure =
              entry.event_type.includes('failed') ||
              entry.event_type.includes('reject') ||
              (entry.payload && entry.payload.decision === 'BLOCKED');
            return (
              <div
                key={`${entry.timestamp}-${entry.event_type}-${idx}`}
                className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isFailure ? (
                      <AlertCircle className="w-4 h-4 text-[var(--err)]" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />
                    )}
                    <span className="font-mono text-sm font-semibold text-[var(--ink-1)]">
                      {entry.event_type}
                    </span>
                    {entry.run_id && (
                      <span className="text-xs px-2 py-0.5 rounded bg-[var(--surface-1)] text-[var(--ink-2)] font-mono">
                        run: {entry.run_id}
                      </span>
                    )}
                    {entry.action_id && (
                      <span className="text-xs px-2 py-0.5 rounded bg-[var(--cobalt-bg)] text-[var(--cobalt)] font-mono">
                        action: {entry.action_id}
                      </span>
                    )}
                    {entry.replayed && (
                      <span className="text-xs px-2 py-0.5 rounded bg-[var(--warn-wash)] border border-amber-400/50 text-[var(--warn)] font-mono font-bold">
                        REPLAYED
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500 font-mono">
                    <Clock className="w-3.5 h-3.5" />
                    {entry.timestamp}
                  </div>
                </div>
                {entry.payload && Object.keys(entry.payload).length > 0 && (
                  <pre className="text-xs font-mono text-[var(--ink-2)] bg-[var(--surface-2)] p-2.5 rounded-lg overflow-x-auto">
                    {JSON.stringify(entry.payload, null, 2)}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
