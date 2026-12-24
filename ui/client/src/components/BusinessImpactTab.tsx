import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { PageHeader, Panel, Well, Badge, StatusLED, StatusBadge, AtelierTable } from './atelier';
import { BUSINESS_SERVICES } from '../lib/businessHealth';
import { formatKpiMoney, formatMoney } from '../lib/formatMoney';

function normalizeOutcome(raw?: string | null, recovered?: boolean | null): 'RECOVERED' | 'FAILED' | 'VETOED' | 'REJECTED' | 'IN_PROGRESS' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'RECOVERED' || s === 'VERIFIED' || (s === 'COMPLETED' && recovered === true)) return 'RECOVERED';
  if (s === 'VETOED' || s === 'BLOCKED') return 'VETOED';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'IN_PROGRESS' || s === 'RUNNING' || s === 'PENDING') return 'IN_PROGRESS';
  return 'FAILED';
}

function fmtDuration(sec?: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return 'No data';
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

export const BusinessImpactTab: React.FC = () => {
  const [live, setLive] = useState<any>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);

  // What-if simulator state
  const [aov, setAov] = useState('75');
  const [conv, setConv] = useState('0.032');
  const [cartRec, setCartRec] = useState('0.20');
  const [manualMttr, setManualMttr] = useState('25');
  const [simResult, setSimResult] = useState<any>(null);
  const [simBusy, setSimBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [liveRes, runsRes] = await Promise.all([
        fetch('/api/business/live'),
        fetch('/api/business/runs?limit=50'),
      ]);
      if (!liveRes.ok) throw new Error(`Business engine returned ${liveRes.status}`);
      const liveData = await liveRes.json();
      setLive(liveData);
      if (runsRes.ok) {
        const rData = await runsRes.json();
        setRuns(Array.isArray(rData.runs) ? rData.runs : []);
      }
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Business engine offline');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const t = window.setInterval(() => {
      if (!document.hidden) void loadAll();
    }, 5000);
    return () => window.clearInterval(t);
  }, [loadAll]);

  const runWhatIf = async () => {
    setSimBusy(true);
    try {
      const res = await fetch('/api/business/what-if', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aov: Number(aov),
          conversion_rate: Number(conv),
          cart_recovery_rate: Number(cartRec),
          manual_mttr_minutes: Number(manualMttr),
        }),
      });
      if (res.ok) setSimResult(await res.json());
    } finally {
      setSimBusy(false);
    }
  };

  const currency = live?.currency || 'USD';
  const burnVal = Number(live?.burn_rate?.value || 0);
  const allServices: any[] = live?.services ? Object.values(live.services) : [];
  // Always show all 7 business services, in dependency order; a service missing
  // from the snapshot is shown as "No data" rather than silently dropped.
  const byName = new Map(allServices.map((s: any) => [String(s?.name || '').toLowerCase(), s]));
  const bizServices = Array.from(BUSINESS_SERVICES).map((name) => {
    const s: any = byName.get(name);
    if (!s) return { name, status: 'unknown', p95_ms: null, error_rate: null, revenue_per_min: null, missing: true };
    const down = ['down', 'unknown', 'stopped', 'exited'].includes(String(s.status || s.health || '').toLowerCase());
    // A down service has no traffic: its error rate is unknown, not 0%.
    return down ? { ...s, error_rate: null, p95_ms: null } : s;
  });

  const normalizedRuns = runs.map((r) => ({
    ...r,
    normOutcome: normalizeOutcome(r.outcome, r.recovered),
  }));
  const recoveredRuns = normalizedRuns.filter((r) => r.normOutcome === 'RECOVERED');
  const excludedCount = normalizedRuns.length - recoveredRuns.length;
  const total7dSavings = recoveredRuns.reduce((acc, r) => acc + Number(r.savings?.value ?? r.savings ?? 0), 0);
  const latestRecovered = recoveredRuns[0] || normalizedRuns[0] || null;

  return (
    <div className="space-y-6 pb-10 text-[#18212F]">
      <PageHeader
        eyebrow="UNDERSTAND"
        title="Business Impact"
        description="Live telemetry-driven burn rate, blast radius, and counterfactual savings with explicit provenance."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {live ? (
              <Badge tone={live.stale ? 'warn' : 'ok'}>
                <Activity className="w-3 h-3 mr-1 inline" />
                {live.stale ? 'Stale' : 'Live'}
              </Badge>
            ) : (
              <Badge tone="err">
                <AlertCircle className="w-3 h-3 mr-1 inline" />
                Engine offline
              </Badge>
            )}
            {live && (
              <button
                type="button"
                onClick={() => setPresetOpen((v) => !v)}
                className="rounded-full border border-[#D5DCE5] bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#3E4A5C] hover:bg-[#F2F5FA]"
              >
                Industry preset: {live.preset_label || 'SMB e-commerce'}
              </button>
            )}
            {live?.age_seconds != null && (
              <Badge tone="neutral">Updated {Math.round(live.age_seconds)}s ago</Badge>
            )}
            <Badge tone="neutral">{currency}</Badge>
            <button
              type="button"
              onClick={() => setMethodologyOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DCE5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#18212F] hover:bg-[#F2F5FA]"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Methodology
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DCE5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#18212F] hover:bg-[#F2F5FA]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {error && (
        <Panel className="border-[#A63D2A]/40 bg-[#FBE7E2] text-[#8E2F1F] text-sm">
          {error} — no numbers are invented when telemetry or the engine is unavailable.
        </Panel>
      )}

      {presetOpen && live && (
        <Panel className="flex items-start justify-between gap-4">
          <div className="space-y-1 text-sm text-[#3E4A5C]">
            <p className="font-semibold text-[#18212F]">Industry preset: {live.preset_label || 'SMB e-commerce'}</p>
            <p>{live.assumed_count ?? 17} assumed benchmark values are active alongside your live Prometheus telemetry.</p>
          </div>
          <button type="button" onClick={() => setPresetOpen(false)} className="text-[#5B6472] hover:text-[#18212F]">
            <X className="w-4 h-4" />
          </button>
        </Panel>
      )}

      {methodologyOpen && (
        <Panel className="flex items-start justify-between gap-4">
          <div className="space-y-1 text-sm text-[#3E4A5C]">
            <p className="font-semibold text-[#18212F]">Methodology</p>
            <p>Burn rate combines measured Prometheus request/error rates with business flow weights. Savings are computed only for RECOVERED runs using a 2,000-sample Monte Carlo P10–P90 band.</p>
          </div>
          <button type="button" onClick={() => setMethodologyOpen(false)} className="text-[#5B6472] hover:text-[#18212F]">
            <X className="w-4 h-4" />
          </button>
        </Panel>
      )}

      {/* Hero Status Panel */}
      <Panel className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <StatusLED tone={burnVal > 0 ? 'err' : 'ok'} pulse={burnVal > 0} />
          <div>
            <h2 className="text-2xl font-semibold text-[#18212F]">
              {burnVal > 0 ? `Degradation active · losing ${formatKpiMoney(burnVal, currency)}/min` : 'All business flows healthy'}
            </h2>
            <p className="text-sm text-[#5B6472] mt-0.5">Measured from Prometheus + container state</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className={`text-[48px] leading-none font-semibold tabular-nums ${burnVal > 0 ? 'text-[var(--err)]' : 'text-[#18212F]'}`}>
              {formatKpiMoney(burnVal, currency)}<span className="text-lg font-normal text-[#5B6472]">/min</span>
            </div>
          </div>
          <Badge tone="cobalt">MEASURED</Badge>
        </div>
      </Panel>

      {/* 7 Business Service Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {bizServices.map((svc: any) => {
          const st = String(svc.health || svc.status || 'healthy').toLowerCase();
          const tone = st === 'healthy' ? 'ok' : st === 'degraded' ? 'warn' : 'err';
          const noTraffic = svc.req_per_min_measured === 0 || svc.p95_ms == null;
          const revImpact = Number(svc.revenue_impact_per_min || 0);
          return (
            <Panel key={svc.name} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[16px] font-semibold text-[#18212F]">{svc.name}</span>
                <Badge tone={tone}>{st.toUpperCase()}</Badge>
              </div>
              <div className="space-y-1.5 text-sm text-[#3E4A5C]">
                <div className="flex justify-between">
                  <span>Latency p95</span>
                  <span title={noTraffic ? 'No traffic in last 5 min' : undefined} className={noTraffic ? 'text-[#5B6472]' : 'font-medium text-[#18212F]'}>
                    {noTraffic ? 'No data' : `${Math.round(svc.p95_ms)}ms`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Errors</span>
                  <span className={svc.error_rate == null ? 'text-[#5B6472]' : 'font-medium text-[#18212F]'}>
                    {svc.error_rate == null ? 'No data' : `${(Number(svc.error_rate) * 100).toFixed(1)}%`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Revenue impact</span>
                  <span className="font-medium text-[#18212F]">{formatKpiMoney(revImpact, currency)}/min</span>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>

      {/* Two-column row: Latest Incident Ledger + What-if Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold text-[#18212F]">
                Latest incident {latestRecovered?.run_id ? `· ${latestRecovered.run_id}` : ''}
              </h3>
              <p className="text-xs text-[#5B6472]">
                {latestRecovered ? `Duration ${fmtDuration(latestRecovered.mttr_seconds)}` : 'No recorded incidents yet'}
              </p>
            </div>
            {latestRecovered && <StatusBadge status={latestRecovered.normOutcome} />}
          </div>
          {latestRecovered ? (
            <div className="grid grid-cols-2 gap-3">
              <Well className="space-y-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B6472]">Actual loss</p>
                <p className="text-2xl font-semibold tabular-nums text-[#18212F]">
                  {formatKpiMoney(Number(latestRecovered.actual_loss?.value ?? latestRecovered.actual_loss ?? 0), currency)}
                </p>
              </Well>
              <Well className="space-y-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B6472]">Est. manual loss</p>
                <p className="text-2xl font-semibold tabular-nums text-[var(--warn)]">
                  {formatKpiMoney(Number(latestRecovered.manual_loss?.value ?? latestRecovered.manual_loss ?? 0), currency)}
                </p>
              </Well>
              <Well className="space-y-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B6472]">Savings</p>
                {latestRecovered.normOutcome === 'RECOVERED' ? (
                  <p className="text-2xl font-semibold tabular-nums text-[var(--ok)]">
                    {formatKpiMoney(Number(latestRecovered.savings?.value ?? latestRecovered.savings ?? 0), currency)}
                  </p>
                ) : (
                  <p className="text-sm text-[#5B6472]">No savings: run did not recover</p>
                )}
              </Well>
              <Well className="space-y-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B6472]">Approval wait cost</p>
                <p className="text-2xl font-semibold tabular-nums text-[#18212F]">
                  {formatMoney(Number(latestRecovered.approval_wait_cost ?? 0), currency)}
                </p>
              </Well>
            </div>
          ) : (
            <Well className="text-sm text-[#5B6472]">
              No recorded incidents yet. Run a fault from Fault Lab to see live ledger calculations.
            </Well>
          )}
        </Panel>

        <Panel className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#3D5BBF]" />
              <h3 className="text-lg font-semibold text-[#18212F]">What-if simulator</h3>
            </div>
            <Badge tone="warn">Not saved</Badge>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[#3E4A5C]">Average order value ({currency})</span>
              <input
                type="number"
                value={aov}
                onChange={(e) => setAov(e.target.value)}
                className="w-full h-10 rounded-lg border border-[#C7D1DD] bg-[#FFFFFF] px-3 text-sm text-[#18212F]"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[#3E4A5C]">Checkout conversion (0–1)</span>
              <input
                type="number"
                step="0.005"
                value={conv}
                onChange={(e) => setConv(e.target.value)}
                className="w-full h-10 rounded-lg border border-[#C7D1DD] bg-[#FFFFFF] px-3 text-sm text-[#18212F]"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[#3E4A5C]">Cart recovery (0–1)</span>
              <input
                type="number"
                step="0.05"
                value={cartRec}
                onChange={(e) => setCartRec(e.target.value)}
                className="w-full h-10 rounded-lg border border-[#C7D1DD] bg-[#FFFFFF] px-3 text-sm text-[#18212F]"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-[#3E4A5C]">Manual MTTR (min)</span>
              <input
                type="number"
                value={manualMttr}
                onChange={(e) => setManualMttr(e.target.value)}
                className="w-full h-10 rounded-lg border border-[#C7D1DD] bg-[#FFFFFF] px-3 text-sm text-[#18212F]"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={simBusy}
              onClick={() => void runWhatIf()}
              className="px-4 py-2 rounded-lg bg-[#3D5BBF] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50"
            >
              {simBusy ? 'Simulating…' : 'Run simulation'}
            </button>
          </div>
          {simResult && (
            <Well className="text-sm text-[#18212F]">
              Simulated savings: <span className="font-semibold text-[var(--ok)]">{formatKpiMoney(Number(simResult.savings?.value ?? simResult.savings ?? 0), currency)}</span>
            </Well>
          )}
        </Panel>
      </div>

      {/* Incident Impact History */}
      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-[#18212F]">Incident impact history</h3>
          <span className="text-sm text-[#3E4A5C]">
            7-day savings <strong className="text-[var(--ok)]">{formatKpiMoney(total7dSavings, currency)}</strong> across {recoveredRuns.length} recovered runs · {excludedCount} excluded
          </span>
        </div>
        <AtelierTable headers={['Run', 'Service', 'Duration', 'Actual loss', 'Savings', 'Outcome']}>
          {normalizedRuns.slice(0, 10).map((r) => (
            <tr key={r.run_id} className="hover:bg-[#F2F5FA]">
              <td className="px-4 py-2.5 font-mono text-[13px] text-[#3D5BBF]">{r.run_id}</td>
              <td className="px-4 py-2.5 text-[#3E4A5C]">{r.target_service || r.service || 'order-service'}</td>
              <td className="px-4 py-2.5 text-[#3E4A5C]">{fmtDuration(r.mttr_seconds)}</td>
              <td className="px-4 py-2.5 text-[#3E4A5C]">{formatKpiMoney(Number(r.actual_loss?.value ?? r.actual_loss ?? 0), currency)}</td>
              <td className="px-4 py-2.5 text-[#3E4A5C]" title={r.normOutcome !== 'RECOVERED' ? 'No savings: run did not recover' : undefined}>
                {r.normOutcome === 'RECOVERED' ? formatKpiMoney(Number(r.savings?.value ?? r.savings ?? 0), currency) : '—'}
              </td>
              <td className="px-4 py-2.5"><StatusBadge status={r.normOutcome} /></td>
            </tr>
          ))}
        </AtelierTable>
      </Panel>
    </div>
  );
};
