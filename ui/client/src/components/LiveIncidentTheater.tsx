import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  XCircle,
  Clock,
  Cpu,
} from 'lucide-react';
import { toast } from 'sonner';
import { SimulatedBadge } from './SimulatedBadge';

const SHADOW_STAGES = [
  'attestation',
  'fault_setup',
  'before_observations',
  'execution',
  'after_observations',
  'verification',
  'rollback',
  'cleanup',
] as const;

interface StreamEventItem {
  stream_type?: string;
  seq?: number;
  timestamp?: string;
  agent?: string;
  iteration?: number;
  root_cause?: string;
  component?: string;
  confidence?: number;
  latency_s?: number;
  stage?: string;
  status?: string;
  reason_code?: string;
}

interface ActionRecord {
  decision?: {
    decision: 'AUTO' | 'NEEDS_APPROVAL' | 'BLOCKED';
    reasons: string[];
    action_id: string;
    approval_status: string;
    shadow_status?: string;
    tier?: string;
    confidence?: number;
    veto?: boolean;
  };
  execution?: {
    status?: string;
    steps?: Array<Record<string, any>>;
  } | null;
  recovery?: {
    status?: string;
    mttr_seconds?: number | null;
    reason?: string;
    before?: Record<string, any>;
    after?: Record<string, any>;
  } | null;
}

interface CurrentRunResponse {
  run_id: string | null;
  incident_id?: string | null;
  correlation_id?: string | null;
  state: string;
  simulated?: boolean;
  stream_publish_failures?: number;
  stream_events?: StreamEventItem[];
  latest_action?: ActionRecord | null;
}

export const LiveIncidentTheater: React.FC = () => {
  const [engineOffline, setEngineOffline] = useState(false);
  const [runData, setRunData] = useState<CurrentRunResponse | null>(null);
  const [engineStatus, setEngineStatus] = useState<Record<string, any> | null>(null);
  const [auditEntries, setAuditEntries] = useState<Array<Record<string, any>>>([]);
  const [liveEvents, setLiveEvents] = useState<StreamEventItem[]>([]);
  const [incidentIdInput, setIncidentIdInput] = useState('order-service_51');
  const [chaosScenarioInput, setChaosScenarioInput] = useState('pause_container');
  const [busyAction, setBusyAction] = useState(false);

  const fetchState = useCallback(async () => {
    try {
      const [runRes, statusRes] = await Promise.all([
        fetch('/api/runs/current'),
        fetch('/api/engine/status'),
      ]);
      if (!runRes.ok && !statusRes.ok) {
        setEngineOffline(true);
        return;
      }
      setEngineOffline(false);
      if (runRes.ok) {
        const rd = (await runRes.json()) as CurrentRunResponse;
        setRunData(rd);
        if (Array.isArray(rd.stream_events)) {
          setLiveEvents(rd.stream_events);
        }
        if (rd.run_id) {
          const auditRes = await fetch(`/api/runs/${encodeURIComponent(rd.run_id)}/audit`);
          if (auditRes.ok) {
            const ad = await auditRes.json();
            setAuditEntries(Array.isArray(ad.entries) ? ad.entries : []);
          }
        } else {
          setAuditEntries([]);
        }
      }
      if (statusRes.ok) {
        setEngineStatus(await statusRes.json());
      }
    } catch {
      setEngineOffline(true);
    }
  }, []);

  useEffect(() => {
    fetchState();
    const timer = window.setInterval(fetchState, 2000);
    return () => window.clearInterval(timer);
  }, [fetchState]);

  useEffect(() => {
    const es = new EventSource('/api/laptop1/events');
    const onStream = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        const payload = parsed?.payload as StreamEventItem | undefined;
        if (!payload) return;
        setLiveEvents((prev) => {
          const seq = payload.seq;
          if (seq !== undefined && prev.some((p) => p.seq === seq && p.stream_type === payload.stream_type)) {
            return prev;
          }
          return [...prev, payload];
        });
      } catch {
        // ignore malformed SSE frame
      }
    };
    es.addEventListener('phase3.debate.turn', onStream as EventListener);
    es.addEventListener('phase4.stage', onStream as EventListener);
    return () => es.close();
  }, []);

  const debateTurns = useMemo(
    () => liveEvents.filter((e) => e.stream_type !== 'phase4_stage' && (e.agent || e.stream_type === 'agent_turn')),
    [liveEvents]
  );

  const stageMap = useMemo(() => {
    const map: Record<string, StreamEventItem> = {};
    for (const ev of liveEvents) {
      if (ev.stream_type === 'phase4_stage' && ev.stage) {
        map[ev.stage] = ev;
      }
    }
    return map;
  }, [liveEvents]);

  const handleEngineControl = async (endpoint: string, body?: Record<string, unknown>) => {
    setBusyAction(true);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Request failed (${res.status})`);
      } else {
        toast.success(`Engine: ${data.status || 'OK'}`);
        if (endpoint.includes('reset')) {
          setLiveEvents([]);
          setAuditEntries([]);
        }
      }
      await fetchState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Engine unreachable');
    } finally {
      setBusyAction(false);
    }
  };

  const handleActionDecision = async (actionId: string, verb: 'approve' | 'reject') => {
    setBusyAction(true);
    try {
      const res = await fetch(`/api/actions/${encodeURIComponent(actionId)}/${verb}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operator: 'ui-operator' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Action ${verb} failed (${res.status})`);
      } else {
        toast.success(`Action ${actionId}: ${data.status}`);
      }
      await fetchState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action request failed');
    } finally {
      setBusyAction(false);
    }
  };

  const action = runData?.latest_action;
  const decision = action?.decision;
  const recovery = action?.recovery;
  const streamFailures = Number(runData?.stream_publish_failures || 0);

  return (
    <div className="space-y-6 p-4 text-zinc-100" data-testid="live-incident-theater">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            Live Incident Theater
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              {runData?.state || engineStatus?.state || (engineOffline ? 'OFFLINE' : 'IDLE')}
            </span>
            <SimulatedBadge simulated={Boolean(runData?.simulated)} />
            {streamFailures > 0 && (
              <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40">
                live stream incomplete — {streamFailures} events lost
              </span>
            )}
          </h1>
          <p className="text-xs font-mono text-zinc-400 mt-1">
            Run: {runData?.run_id || 'none'} • Incident: {runData?.incident_id || 'none'} • NATS: {engineStatus?.nats_status || 'UNKNOWN'} • L2 Healthy: {String(Boolean(engineStatus?.laptop2_healthy))}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={incidentIdInput}
            onChange={(e) => setIncidentIdInput(e.target.value)}
            placeholder="Incident ID"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 w-36"
          />
          <input
            value={chaosScenarioInput}
            onChange={(e) => setChaosScenarioInput(e.target.value)}
            placeholder="Chaos scenario"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 w-36"
          />
          <button
            disabled={busyAction || engineOffline}
            onClick={() =>
              handleEngineControl('/api/engine/start', {
                incident_id: incidentIdInput,
                chaos_scenario: chaosScenarioInput,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-black text-xs font-bold hover:bg-cyan-400 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> Start
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => handleEngineControl('/api/engine/stop')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold hover:bg-zinc-700 disabled:opacity-50"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => handleEngineControl('/api/demo/reset')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold hover:bg-zinc-700 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>
      </div>

      {engineOffline && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs font-mono text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          Engine control plane is offline (`127.0.0.1:8100`). Start `server/app.py` to stream real runs.
        </div>
      )}

      {/* Phase 3 Live Debate Turns + Phase 4 Shadow Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-cyan-300">
            <Cpu className="w-4 h-4" /> Phase 3 Live Debate Turns ({debateTurns.length})
          </h2>
          {debateTurns.length === 0 ? (
            <p className="text-xs font-mono text-zinc-500">Waiting for live `phase3.debate.turn` SSE events…</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {debateTurns.map((turn, idx) => (
                <div key={`${turn.seq ?? idx}-${turn.agent}`} className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-cyan-400 uppercase">
                      {turn.agent || 'agent'} {turn.iteration ? `(Iter ${turn.iteration})` : ''}
                    </span>
                    <span className="text-zinc-400">
                      {turn.component || '—'} • conf {turn.confidence ?? '—'} • {turn.latency_s ?? '—'}s
                    </span>
                  </div>
                  {turn.root_cause && <p className="text-zinc-300">{turn.root_cause}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-emerald-300">
            <Activity className="w-4 h-4" /> Phase 4 Shadow Sandbox Stages
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {SHADOW_STAGES.map((stageName) => {
              const ev = stageMap[stageName];
              const st = ev?.status || 'PENDING';
              const badgeColor =
                st === 'PASSED' || st === 'ATTESTED' || st === 'SUCCESS' || st === 'COMPLETED' || st === 'CAPTURED' || st === 'INJECTED'
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                  : st === 'FAILED'
                  ? 'border-rose-500/40 bg-rose-950/30 text-rose-300'
                  : st === 'NOT_APPLICABLE' || st === 'NOT_RUN'
                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                  : 'border-zinc-800 bg-zinc-950/60 text-zinc-400';
              return (
                <div key={stageName} className={`rounded-lg border px-3 py-2 text-xs font-mono ${badgeColor}`}>
                  <div className="font-bold">{stageName}</div>
                  <div className="text-[11px] opacity-90">{st}{ev?.reason_code ? ` (${ev.reason_code})` : ''}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* WP4 Policy Gate, Approvals, Recovery & Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-amber-300">
            <ShieldAlert className="w-4 h-4" /> Policy Gate & Operator Approval
          </h2>
          {!decision ? (
            <p className="text-xs font-mono text-zinc-500">No policy decision recorded for the current run yet.</p>
          ) : (
            <div className="space-y-3 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="font-bold">Decision: {decision.decision}</span>
                <span className="text-zinc-400">
                  {decision.action_id} •{' '}
                  {decision.decision === 'NEEDS_APPROVAL' && decision.approval_status === 'PENDING_APPROVAL'
                    ? 'Human approval required'
                    : decision.approval_status}
                </span>
              </div>
              <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                {decision.reasons.map((r, i) => (
                  <li key={i} className={r.startsWith('VETO:') ? 'text-rose-300 font-bold' : ''}>
                    {r}
                  </li>
                ))}
              </ul>
              {decision.decision === 'NEEDS_APPROVAL' && decision.approval_status === 'PENDING_APPROVAL' && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    disabled={busyAction}
                    onClick={() => handleActionDecision(decision.action_id, 'approve')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Execute
                  </button>
                  <button
                    disabled={busyAction}
                    onClick={() => handleActionDecision(decision.action_id, 'reject')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold hover:bg-rose-500/30 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-cyan-300">
            <Clock className="w-4 h-4" /> Recovery Verification & MTTR
          </h2>
          {!recovery ? (
            <p className="text-xs font-mono text-zinc-500">No live recovery verification recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="font-bold">Status: {recovery.status}</span>
                <span className="text-cyan-300">
                  MTTR: {recovery.mttr_seconds != null ? `${recovery.mttr_seconds}s` : 'N/A'}
                </span>
              </div>
              {recovery.reason && <p className="text-amber-300">{recovery.reason}</p>}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded bg-zinc-950 p-2 border border-zinc-800">
                  <div className="text-zinc-400 font-bold mb-1">Before</div>
                  <pre className="whitespace-pre-wrap break-all text-zinc-300">{JSON.stringify(recovery.before || {}, null, 2)}</pre>
                </div>
                <div className="rounded bg-zinc-950 p-2 border border-zinc-800">
                  <div className="text-zinc-400 font-bold mb-1">After</div>
                  <pre className="whitespace-pre-wrap break-all text-zinc-300">{JSON.stringify(recovery.after || {}, null, 2)}</pre>
                </div>
              </div>
            </div>
          )}
          {auditEntries.length > 0 && (
            <div className="text-[11px] font-mono text-zinc-400 pt-2 border-t border-zinc-800">
              Audit trail: {auditEntries.length} entries recorded for this run.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
