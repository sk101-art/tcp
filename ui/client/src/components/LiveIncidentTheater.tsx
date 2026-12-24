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
import { ReplayBadge } from './ReplayBadge';
import { FreshnessBadge } from './FreshnessBadge';
import { useLiveSnapshot } from '../hooks/useLiveSnapshot';
import { OperationStatusBar } from './OperationStatusBar';
import { mapEventToOperation } from '../theater/operationMap';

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
  replayed?: boolean;
  stream_publish_failures?: number;
  stream_events?: StreamEventItem[];
  latest_action?: ActionRecord | null;
  skill_match?: {
    tier?: string;
    match?: Record<string, any> | null;
  } | null;
}

function LiveTheaterFreshness() {
  const { snapshot, ageSeconds, isStale } = useLiveSnapshot();
  return <FreshnessBadge measuredAt={snapshot?.as_of} ageSeconds={ageSeconds} stale={isStale} />;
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
  const [replayToggle, setReplayToggle] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(2);
  const [offlineReplayPrompt, setOfflineReplayPrompt] = useState<string | null>(null);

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
          setLiveEvents(
            rd.stream_events.map((ev: any) =>
              ev && typeof ev.payload === 'object' && ev.payload !== null
                ? { ...ev.payload, timestamp: ev.timestamp || ev.payload.timestamp }
                : ev
            )
          );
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

  const handleSkillChoice = async (choice: 'apply_known_fix' | 'quick_sandbox_check' | 'run_full_analysis') => {
    if (!runData?.run_id) return;
    setBusyAction(true);
    try {
      await fetch(`/api/runs/${encodeURIComponent(runData.run_id)}/skill-choice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice }),
      });
      await fetchState();
    } finally {
      setBusyAction(false);
    }
  };

  const skillMatchEvent: any =
    runData?.skill_match?.match
      ? {
          tier: runData.skill_match.tier,
          score: runData.skill_match.match.match_score,
          skill: runData.skill_match.match,
        }
      : [...liveEvents].reverse().find((ev: any) => ev?.tier && ev?.skill?.skill_id);
  const showSkillMatchBanner =
    runData?.state === 'SKILL_MATCH_PENDING' && Boolean(skillMatchEvent?.skill?.skill_id);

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

  const startReplayScenario = async (scenarioId: string) => {
    setBusyAction(true);
    setOfflineReplayPrompt(null);
    try {
      const res = await fetch(`/api/replay/start?speed=${encodeURIComponent(String(replaySpeed))}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario_id: scenarioId, speed: replaySpeed }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Replay ${scenarioId} failed (${res.status})`);
      } else {
        setLiveEvents([]);
        setAuditEntries([]);
        toast.info(`Replaying golden recording ${scenarioId.toUpperCase()} (${replaySpeed}x)`);
      }
      await fetchState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Replay endpoint unreachable');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunScenario = async (scenarioId: string) => {
    const isReplayActive = replayToggle || engineStatus?.demo_mode === 'replay';
    if (isReplayActive) {
      await startReplayScenario(scenarioId);
      return;
    }
    const l2Down = !engineStatus?.laptop2_healthy || engineStatus?.nats_status !== 'CONNECTED';
    if (l2Down) {
      setOfflineReplayPrompt(scenarioId);
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Scenario ${scenarioId} failed (${res.status})`);
      } else {
        setLiveEvents([]);
        setAuditEntries([]);
        toast.success(`Scenario ${scenarioId.toUpperCase()} started (${data.run_id})`);
      }
      await fetchState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Scenario runner unreachable');
    } finally {
      setBusyAction(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '1' && !busyAction && !engineOffline) void handleRunScenario('s1');
      if (e.key === '2' && !busyAction && !engineOffline) void handleRunScenario('s2');
      if (e.key === '3' && !busyAction && !engineOffline) void handleRunScenario('s3');
      if (
        (e.key === 'a' || e.key === 'A') &&
        decision?.decision === 'NEEDS_APPROVAL' &&
        decision?.approval_status === 'PENDING_APPROVAL' &&
        !busyAction
      ) {
        void handleActionDecision(decision.action_id, 'approve');
      }
      if (
        (e.key === 'r' || e.key === 'R') &&
        decision?.decision === 'NEEDS_APPROVAL' &&
        decision?.approval_status === 'PENDING_APPROVAL' &&
        !busyAction
      ) {
        void handleActionDecision(decision.action_id, 'reject');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busyAction, engineOffline, decision?.action_id, decision?.decision, decision?.approval_status]);

  return (
    <div className="space-y-6 p-4 text-[var(--ink-1)]" data-testid="live-incident-theater">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--line-1)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            Live Incident Theater
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-[var(--cobalt-bg)] text-[var(--cobalt)] border border-[var(--cobalt)]">
              {runData?.state || engineStatus?.state || (engineOffline ? 'OFFLINE' : 'IDLE')}
            </span>
            <SimulatedBadge simulated={Boolean(runData?.simulated)} />
            <ReplayBadge replayed={Boolean(runData?.replayed || engineStatus?.replayed || replayToggle)} />
            <LiveTheaterFreshness />
            {streamFailures > 0 && (
              <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-[var(--warn-wash)] text-[var(--warn)] border border-amber-500/40">
                live stream incomplete — {streamFailures} events lost
              </span>
            )}
          </h1>
          <p className="text-xs font-mono text-[var(--ink-2)] mt-1">
            Run: {runData?.run_id || 'none'} • Incident: {runData?.incident_id || 'none'} • NATS: {engineStatus?.nats_status || 'UNKNOWN'} • L2 Healthy: {String(Boolean(engineStatus?.laptop2_healthy))}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={incidentIdInput}
            onChange={(e) => setIncidentIdInput(e.target.value)}
            placeholder="Incident ID"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] w-36"
          />
          <input
            value={chaosScenarioInput}
            onChange={(e) => setChaosScenarioInput(e.target.value)}
            placeholder="Chaos scenario"
            className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] w-36"
          />
          <button
            disabled={busyAction || engineOffline}
            onClick={() =>
              handleEngineControl('/api/engine/start', {
                incident_id: incidentIdInput,
                chaos_scenario: chaosScenarioInput,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cobalt-bg)] text-black text-xs font-bold hover:bg-[var(--cobalt-bg)] disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> Start
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => handleEngineControl('/api/engine/stop')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] text-xs font-bold hover:bg-zinc-700 disabled:opacity-50"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => handleEngineControl('/api/demo/reset')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] text-xs font-bold hover:bg-zinc-700 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => handleEngineControl('/api/chaos/recover-all')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--err-wash)] border border-[var(--bad-line)] text-[var(--err)] text-xs font-bold hover:bg-[var(--err-wash)] disabled:opacity-50"
          >
            Recover All
          </button>
        </div>
      </div>

      {/* Fault Lab & Safety Scenario Bar */}
      <div className="rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] p-3 flex flex-wrap items-center justify-between gap-2 shadow-[var(--shadow-1)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono uppercase tracking-wider text-[var(--ink-3)] mr-1">Run scenario:</span>
          <select
            aria-label="Select scenario"
            disabled={busyAction || engineOffline}
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                void handleRunScenario(e.target.value);
                e.target.value = '';
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] text-[var(--ink-1)] text-xs font-medium"
          >
            <option value="" disabled>Choose fault (f1–f10) or s3 veto…</option>
            <option value="f1">F1: Frozen service (order-service)</option>
            <option value="f2">F2: Crashed service (payment-service)</option>
            <option value="f3">F3: Memory leak (order-service)</option>
            <option value="f4">F4: CPU saturation (auth-service)</option>
            <option value="f5">F5: Slow responses (payment-service)</option>
            <option value="f6">F6: Error storm (order-service)</option>
            <option value="f7">F7: DB pool exhaustion (order-service)</option>
            <option value="f8">F8: Cache outage (redis)</option>
            <option value="f9">F9: Network partition (order-service)</option>
            <option value="f10">F10: Queue backlog (rabbitmq)</option>
            <option value="s3">S3: Safety veto (test case)</option>
          </select>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => void handleRunScenario('f1')}
            className="px-3 py-1.5 rounded-lg bg-[var(--cobalt)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
          >
            [1] F1: Frozen order-service
          </button>
          <button
            disabled={busyAction || engineOffline}
            onClick={() => void handleRunScenario('s3')}
            className="px-3 py-1.5 rounded-lg bg-[var(--warn-wash)] border border-amber-500/40 text-amber-800 text-xs font-medium hover:bg-[var(--warn-wash)] disabled:opacity-50"
          >
            [3] S3: Safety veto
          </button>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setReplayToggle((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${
              replayToggle || engineStatus?.demo_mode === 'replay'
                ? 'bg-[var(--warn-wash)] border-amber-400 text-[var(--warn)]'
                : 'bg-[var(--surface-2)] border-[var(--line-1)] text-[var(--ink-2)] hover:text-[var(--ink-1)]'
            }`}
          >
            Replay Mode: {replayToggle || engineStatus?.demo_mode === 'replay' ? 'ON' : 'OFF'}
          </button>
          <select
            aria-label="Replay speed"
            value={replaySpeed}
            onChange={(e) => setReplaySpeed(Number(e.target.value))}
            className="px-2 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] text-xs font-mono text-[var(--ink-2)]"
          >
            <option value={1}>1x</option>
            <option value={2}>2x</option>
          </select>
          <span className="text-[11px] font-mono text-zinc-500">Keys: 1/2/3 run • A approve • R reject</span>
        </div>
      </div>

      <OperationStatusBar
        op={mapEventToOperation(
          runData?.state ?? 'IDLE',
          liveEvents.map((e: StreamEventItem) => ({ subject: e.stream_type, payload: e as any })),
          decision?.decision === 'NEEDS_APPROVAL' && decision?.approval_status === 'PENDING_APPROVAL',
        )}
      />

      {offlineReplayPrompt && (
        <div
          role="dialog"
          aria-label="Offline Replay Confirmation"
          className="rounded-xl border-2 border-amber-400 bg-[var(--warn-wash)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="text-xs font-mono text-amber-100">
            <p className="font-bold text-[var(--warn)] text-sm">
              Laptop 2 / Ollama is offline — cannot run live scenario {offlineReplayPrompt.toUpperCase()}
            </p>
            <p>Would you like to replay the golden recording for {offlineReplayPrompt.toUpperCase()} instead?</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setReplayToggle(true);
                void startReplayScenario(offlineReplayPrompt);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-xs font-bold hover:bg-amber-300"
            >
              Replay Golden Recording ({replaySpeed}x)
            </button>
            <button
              onClick={() => setOfflineReplayPrompt(null)}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--line-1)] text-[var(--ink-1)] text-xs font-bold hover:bg-zinc-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showSkillMatchBanner && skillMatchEvent && (
        <div className="rounded-xl border-2 border-[var(--cobalt)] bg-[var(--cobalt-bg)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[var(--cobalt)]">
              Known Skill Match ({skillMatchEvent.tier} • {Math.round(Number(skillMatchEvent.score || 0) * 100)}%) —{' '}
              {skillMatchEvent.skill.title}
              {skillMatchEvent.skill.retargeted_from && (
                <span className="ml-2 px-2 py-0.5 rounded bg-[var(--warn-wash)] border border-amber-400/50 text-[var(--warn)] text-[10px]">
                  re-targeted from {skillMatchEvent.skill.retargeted_from}
                </span>
              )}
            </div>
            <div className="text-xs font-mono text-[var(--cobalt)]/80">
              Uses: {skillMatchEvent.skill.uses ?? 0} • Successes: {skillMatchEvent.skill.successes ?? 0} • Mean MTTR:{' '}
              {skillMatchEvent.skill.mean_mttr_s != null ? `${skillMatchEvent.skill.mean_mttr_s}s` : 'N/A'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              disabled={busyAction}
              onClick={() => void handleSkillChoice('apply_known_fix')}
              className="px-3 py-1.5 rounded-lg bg-[var(--cobalt-bg)] text-black text-xs font-bold hover:bg-[var(--cobalt-bg)] disabled:opacity-50"
            >
              Apply known fix
            </button>
            <button
              disabled={busyAction}
              onClick={() => void handleSkillChoice('quick_sandbox_check')}
              className="px-3 py-1.5 rounded-lg bg-emerald-400 text-black text-xs font-bold hover:bg-emerald-300 disabled:opacity-50"
            >
              Quick sandbox check
            </button>
            <button
              disabled={busyAction}
              onClick={() => void handleSkillChoice('run_full_analysis')}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)] border border-zinc-600 text-[var(--ink-1)] text-xs font-bold hover:bg-zinc-700 disabled:opacity-50"
            >
              Run full analysis
            </button>
          </div>
        </div>
      )}

      {/* Prominent Human Approval Banner */}
      {decision?.decision === 'NEEDS_APPROVAL' && decision?.approval_status === 'PENDING_APPROVAL' && (
        <div className="rounded-xl border-2 border-amber-400 bg-[var(--warn-wash)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[var(--warn)]">
              Human Approval Required — {decision.action_id}
            </div>
            <div className="text-xs font-mono text-amber-100/80">
              {decision.reasons[0] || 'Remediation plan is ready and waiting for operator sign-off.'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              disabled={busyAction}
              onClick={() => void handleActionDecision(decision.action_id, 'approve')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--ok)] text-white text-sm font-semibold shadow-[var(--shadow-1)] hover:brightness-110 disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" /> Approve & Execute (A)
            </button>
            <button
              disabled={busyAction}
              onClick={() => void handleActionDecision(decision.action_id, 'reject')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--err-wash)] border border-rose-400/50 text-[var(--err)] text-xs font-bold hover:bg-rose-500/35 disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" /> Reject (R)
            </button>
          </div>
        </div>
      )}

      {engineOffline && (
        <div className="rounded-xl border border-rose-500/40 bg-[var(--err-wash)] p-4 text-xs font-mono text-[var(--err)] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--err)] shrink-0" />
          Engine control plane is offline (`127.0.0.1:8100`). Start `server/app.py` to stream real runs.
        </div>
      )}

      {/* Phase 3 Live Debate Turns + Phase 4 Shadow Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-[var(--cobalt)]">
            <Cpu className="w-4 h-4" /> Phase 3 Live Debate Turns ({debateTurns.length})
          </h2>
          {debateTurns.length === 0 ? (
            <p className="text-xs font-mono text-zinc-500">Waiting for live `phase3.debate.turn` SSE events…</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {debateTurns.map((turn, idx) => (
                <div key={`${turn.seq ?? idx}-${turn.agent}`} className="rounded-lg border border-[var(--line-1)] bg-[var(--surface-2)] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-[var(--cobalt)] uppercase">
                      {turn.agent || 'agent'} {turn.iteration ? `(Iter ${turn.iteration})` : ''}
                    </span>
                    <span className="text-[var(--ink-2)]">
                      {turn.component || '—'} • conf {turn.confidence ?? '—'} • {turn.latency_s ?? '—'}s
                    </span>
                  </div>
                  {turn.root_cause && <p className="text-[var(--ink-2)]">{turn.root_cause}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-[var(--ok)]">
            <Activity className="w-4 h-4" /> Phase 4 Shadow Sandbox Stages
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {SHADOW_STAGES.map((stageName) => {
              const ev = stageMap[stageName];
              const st = ev?.status || 'PENDING';
              const badgeColor =
                st === 'PASSED' || st === 'ATTESTED' || st === 'SUCCESS' || st === 'COMPLETED' || st === 'CAPTURED' || st === 'INJECTED'
                  ? 'border-[var(--ok)]/25 bg-[var(--ok-wash)] text-[var(--ok)]'
                  : st === 'FAILED'
                  ? 'border-[var(--bad-line)] bg-[var(--err-wash)] text-[var(--err)]'
                  : st === 'NOT_APPLICABLE' || st === 'NOT_RUN'
                  ? 'border-[var(--warn)]/25 bg-[var(--warn-wash)] text-[var(--warn)]'
                  : 'border-[var(--line-1)] bg-[var(--surface-2)] text-[var(--ink-2)]';
              return (
                <div key={stageName} className={`rounded-xl border px-3 py-2 text-xs ${badgeColor}`}>
                  <div className="font-semibold text-[13px]">{stageName.replace(/_/g, ' ')}</div>
                  <div className="text-[11px] font-mono">{st}{ev?.reason_code ? ` (${ev.reason_code})` : ''}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* WP4 Policy Gate, Approvals, Recovery & Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-[var(--warn)]">
            <ShieldAlert className="w-4 h-4" /> Policy Gate & Operator Approval
          </h2>
          {!decision ? (
            <p className="text-xs font-mono text-zinc-500">No policy decision recorded for the current run yet.</p>
          ) : (
            <div className="space-y-3 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="font-bold">Decision: {decision.decision}</span>
                <span className="text-[var(--ink-2)]">
                  {decision.action_id} •{' '}
                  {decision.decision === 'NEEDS_APPROVAL' && decision.approval_status === 'PENDING_APPROVAL'
                    ? 'Human approval required'
                    : decision.approval_status}
                </span>
              </div>
              <ul className="space-y-1 text-[var(--ink-2)] list-disc pl-4">
                {decision.reasons.map((r, i) => (
                  <li key={i} className={r.startsWith('VETO:') ? 'text-[var(--err)] font-bold' : ''}>
                    {r}
                  </li>
                ))}
              </ul>
              {decision.decision === 'NEEDS_APPROVAL' && decision.approval_status === 'PENDING_APPROVAL' && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    disabled={busyAction}
                    onClick={() => handleActionDecision(decision.action_id, 'approve')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ok)] text-white font-semibold hover:brightness-110 disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Execute
                  </button>
                  <button
                    disabled={busyAction}
                    onClick={() => handleActionDecision(decision.action_id, 'reject')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--err-wash)] border border-[var(--bad-line)] text-[var(--err)] font-bold hover:bg-[var(--err-wash)] disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2 text-[var(--cobalt)]">
            <Clock className="w-4 h-4" /> Recovery Verification & MTTR
          </h2>
          {!recovery ? (
            <p className="text-xs font-mono text-zinc-500">No live recovery verification recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="font-bold">Status: {recovery.status}</span>
                <span className="text-[var(--cobalt)]">
                  MTTR: {recovery.mttr_seconds != null ? `${recovery.mttr_seconds}s` : 'N/A'}
                </span>
              </div>
              {recovery.reason && <p className="text-[var(--warn)]">{recovery.reason}</p>}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded bg-[var(--surface-2)] p-2 border border-[var(--line-1)]">
                  <div className="text-[var(--ink-2)] font-bold mb-1">Before</div>
                  <pre className="whitespace-pre-wrap break-all text-[var(--ink-2)]">{JSON.stringify(recovery.before || {}, null, 2)}</pre>
                </div>
                <div className="rounded bg-[var(--surface-2)] p-2 border border-[var(--line-1)]">
                  <div className="text-[var(--ink-2)] font-bold mb-1">After</div>
                  <pre className="whitespace-pre-wrap break-all text-[var(--ink-2)]">{JSON.stringify(recovery.after || {}, null, 2)}</pre>
                </div>
              </div>
            </div>
          )}
          {auditEntries.length > 0 && (
            <div className="text-[11px] font-mono text-[var(--ink-2)] pt-2 border-t border-[var(--line-1)]">
              Audit trail: {auditEntries.length} entries recorded for this run.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
