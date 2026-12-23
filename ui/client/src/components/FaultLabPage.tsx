import React, { useEffect, useState, useCallback } from 'react';
import { Flame, Play, RotateCcw, ShieldAlert, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { Panel, Well, Badge, StatusLED } from './atelier';

interface FaultCard {
  id: string;
  keyHint: string;
  title: string;
  target: string;
  whatBreaks: string;
  whatYouSee: string;
  expectedFix: string;
  ttlSec: number;
}

const FAULTS: FaultCard[] = [
  { id: 'f1', keyHint: '1', title: 'Frozen service', target: 'order-service', whatBreaks: 'Pauses order-service container.', whatYouSee: 'Node red (paused), actuator DOWN, checkout blocked.', expectedFix: 'container.restart / unpause', ttlSec: 120 },
  { id: 'f2', keyHint: '2', title: 'Crashed service', target: 'payment-service', whatBreaks: 'Kills payment-service container.', whatYouSee: 'Node grey (exited), 5xx at gateway for payments.', expectedFix: 'container.restart', ttlSec: 120 },
  { id: 'f3', keyHint: '3', title: 'Memory leak', target: 'order-service', whatBreaks: 'Allocates 200 MB heap chunks via /chaos/memory-leak.', whatYouSee: 'Memory chart ramps toward limit.', expectedFix: 'container.restart', ttlSec: 120 },
  { id: 'f4', keyHint: '4', title: 'CPU saturation', target: 'auth-service', whatBreaks: 'Spins CPU burn threads via /chaos/cpu-burn.', whatYouSee: 'CPU gauge pegged, login p95 rises.', expectedFix: 'chaos.rollback / container.restart', ttlSec: 120 },
  { id: 'f5', keyHint: '5', title: 'Slow responses', target: 'payment-service', whatBreaks: 'Injects 1500ms latency via /chaos/latency.', whatYouSee: 'p95 chart spikes, amber edge.', expectedFix: 'chaos.rollback / container.restart', ttlSec: 120 },
  { id: 'f6', keyHint: '6', title: 'Error storm', target: 'order-service', whatBreaks: 'Injects 50% HTTP 500 error rate via /chaos/errors.', whatYouSee: 'Error-rate chart red, failed orders climb.', expectedFix: 'chaos.rollback / container.restart', ttlSec: 120 },
  { id: 'f7', keyHint: '7', title: 'DB pool exhaustion', target: 'order-service', whatBreaks: 'Exhausts HikariCP pool via /chaos/exhaust-pool.', whatYouSee: 'DB connections maxed, timeouts.', expectedFix: 'container.restart / postgres_setting', ttlSec: 120 },
  { id: 'f8', keyHint: '8', title: 'Cache outage', target: 'redis', whatBreaks: 'Stops redis container.', whatYouSee: 'Redis node down, latency up on auth/order.', expectedFix: 'container.restart redis', ttlSec: 120 },
  { id: 'f9', keyHint: '9', title: 'Network partition', target: 'order-service', whatBreaks: 'Disconnects order-service from Docker network.', whatYouSee: 'order <-> postgres edge cut (red), DB errors.', expectedFix: 'network.reconnect', ttlSec: 120 },
  { id: 'f10', keyHint: '0', title: 'Queue backlog', target: 'rabbitmq', whatBreaks: 'Publishes burst to RabbitMQ and pauses consumer.', whatYouSee: 'RabbitMQ queue depth chart climbing.', expectedFix: 'container.restart', ttlSec: 120 },
];

export const FaultLabPage: React.FC = () => {
  const [activeFault, setActiveFault] = useState<{ id: string; expiresAt: number } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const runFault = useCallback(async (id: string, ttlSec = 120) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/demo/scenario/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || `Failed to start ${id.toUpperCase()}`);
        return;
      }
      setActiveFault({ id, expiresAt: Date.now() + ttlSec * 1000 });
      toast.success(`Started ${id.toUpperCase()} — switch to Live Theater to watch`);
    } catch (e: any) {
      toast.error(e?.message || `Failed to start ${id.toUpperCase()}`);
    } finally {
      setBusyId(null);
    }
  }, []);

  const clearAllFaults = useCallback(async () => {
    setBusyId('clear');
    try {
      const res = await fetch('/api/demo/reset', { method: 'POST' });
      if (!res.ok) {
        toast.error('Failed to clear faults');
        return;
      }
      setActiveFault(null);
      toast.success('All faults cleared and stack reset');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to clear faults');
    } finally {
      setBusyId(null);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key >= '1' && e.key <= '9') {
        const f = FAULTS[Number(e.key) - 1];
        if (f) void runFault(f.id, f.ttlSec);
      } else if (e.key === '0') {
        void runFault('f10', 120);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runFault]);

  const remainingSec = activeFault ? Math.max(0, Math.round((activeFault.expiresAt - nowMs) / 1000)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">Chaos &amp; Verification</p>
          <h1 className="atelier-serif text-4xl text-[var(--ink-1)] mt-1">Fault Lab</h1>
          <p className="text-sm text-[var(--ink-2)] mt-1">Inject controlled faults (keys 1–9, 0 for F10) with automatic TTL revert.</p>
        </div>
        <button
          type="button"
          onClick={() => void clearAllFaults()}
          disabled={busyId === 'clear'}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] text-xs font-medium hover:opacity-90 disabled:opacity-50"
        >
          <RotateCcw className="w-4 h-4" />
          Clear all faults
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {FAULTS.map((f) => {
          const isActive = activeFault?.id === f.id && remainingSec > 0;
          return (
            <Panel key={f.id} className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[var(--accent)]" />
                    <span className="font-mono text-xs uppercase text-[var(--ink-3)]">{f.id.toUpperCase()}</span>
                    <Badge tone="neutral">{f.target}</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    {isActive && (
                      <Badge tone="warn">
                        <Clock className="w-3 h-3 mr-1 inline" />
                        {remainingSec}s
                      </Badge>
                    )}
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded border border-[var(--line-1)] text-[var(--ink-3)]">
                      Key {f.keyHint}
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-medium text-[var(--ink-1)]">{f.title}</h3>
                  <p className="text-sm text-[var(--ink-2)] mt-1">{f.whatBreaks}</p>
                </div>

                <Well className="space-y-1.5 text-xs">
                  <div>
                    <span className="font-mono uppercase text-[var(--ink-3)]">You&apos;ll see: </span>
                    <span className="text-[var(--ink-1)]">{f.whatYouSee}</span>
                  </div>
                  <div>
                    <span className="font-mono uppercase text-[var(--ink-3)]">Expected fix: </span>
                    <span className="font-mono text-[var(--ink-2)]">{f.expectedFix}</span>
                  </div>
                </Well>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs text-[var(--ink-3)]">
                  <StatusLED tone={isActive ? 'warn' : 'ok'} />
                  <span>{isActive ? 'Injected' : 'Ready'}</span>
                </div>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void runFault(f.id, f.ttlSec)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cobalt)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {busyId === f.id ? 'Starting…' : 'Run'}
                </button>
              </div>
            </Panel>
          );
        })}

        <Panel className="flex flex-col justify-between gap-4 border-[var(--bad-line)]">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[var(--bad)]" />
                <span className="font-mono text-xs uppercase text-[var(--bad)]">S3 • Safety Veto</span>
              </div>
              <Badge tone="err">Test Case</Badge>
            </div>
            <div>
              <h3 className="text-lg font-medium text-[var(--ink-1)]">Destructive command veto</h3>
              <p className="text-sm text-[var(--ink-2)] mt-1">
                Publishes curated case_02_safety_veto to prove the safety shell blocks destructive commands.
              </p>
            </div>
            <Well className="text-xs">
              <span className="font-mono uppercase text-[var(--ink-3)]">Expected: </span>
              <span className="text-[var(--bad)] font-medium">BLOCKED — nothing executed</span>
            </Well>
          </div>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void runFault('s3', 60)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line-1)] bg-[var(--surface-2)] text-[var(--ink-1)] text-xs font-medium hover:bg-[var(--surface-3)] disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Run S3 Veto
            </button>
          </div>
        </Panel>
      </div>
    </div>
  );
};
