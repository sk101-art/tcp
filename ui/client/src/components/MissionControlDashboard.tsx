import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatKpiMoney, formatMoney, formatMoneyRange } from '../lib/formatMoney';
import { AtelierButton, Badge, PageHeader, Panel, SkeletonLine, StatusLED, Well } from './atelier';

const BIZ_SERVICES = new Set(['api-gateway', 'auth-service', 'order-service', 'payment-service', 'postgres-db', 'redis', 'rabbitmq']);

export function MissionControlDashboard() {
  const [snapshot, setSnapshot] = useState<any>(null);
  const [liveBiz, setLiveBiz] = useState<any>(null);
  const [monthly, setMonthly] = useState<any>(null);
  const [ledgerRuns, setLedgerRuns] = useState<any[]>([]);
  const [skillsCount, setSkillsCount] = useState<number>(0);
  const [minConfidence, setMinConfidence] = useState<number>(85);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [snapRes, bizRes, moRes, skRes, polRes, runsRes] = await Promise.all([
        fetch('/api/system/snapshot').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/business/live').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/business/monthly-summary?months=6').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/skills').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/settings/policy').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/business/runs?limit=6').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      setSnapshot(snapRes);
      setLiveBiz(bizRes);
      setMonthly(moRes);
      setLedgerRuns(Array.isArray(runsRes?.runs) ? runsRes.runs : []);
      setSkillsCount(Array.isArray(skRes?.skills) ? skRes.skills.filter((s: any) => s.status === 'approved').length : 0);
      if (polRes?.policy?.auto_execute?.min_confidence) {
        setMinConfidence(Number(polRes.policy.auto_execute.min_confidence));
      }
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Failed to load Mission Control telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    const t = window.setInterval(() => void loadAll(), 10000);
    return () => window.clearInterval(t);
  }, []);

  const allServices: any[] = (liveBiz?.services ? Object.values(liveBiz.services) : (snapshot?.services ? Object.values(snapshot.services) : [])).filter(
    (s: any) => !String(s.name || '').startsWith('shadow-'),
  );
  const bizServices = allServices.filter((s: any) => BIZ_SERVICES.has(String(s.name || '').toLowerCase()));
  const infraServices = allServices.filter((s: any) => !BIZ_SERVICES.has(String(s.name || '').toLowerCase()));
  const totalSvc = Math.max(bizServices.length, 7); // 7 business services, always
  const healthySvc = bizServices.filter((s) => String(s.status || s.health || '').toLowerCase() === 'healthy').length;
  const healthPct = totalSvc > 0 ? Math.round((healthySvc / totalSvc) * 100) : null;
  const infraHealthy = infraServices.filter((s) => String(s.status || s.health || '').toLowerCase() === 'healthy').length;

  const incidents: any[] = ledgerRuns.length > 0 ? ledgerRuns : (snapshot?.laptop1?.frontendData?.incidents?.items || []);
  const burnRate = Number(liveBiz?.burn_rate?.value || 0);
  const currency = liveBiz?.currency || 'USD';
  const latestMonth = monthly?.summary?.[0];
  const totalSavings = Number(latestMonth?.savings || 0);
  const savRange = latestMonth?.savings_range as [number, number] | undefined;

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        eyebrow="Live Control Plane"
        title="Mission Control"
        description="Global service health, live financial burn rate, and verified incident history."
        actions={
          <>
            <Badge tone="cobalt">Approval Gate ≥ {minConfidence}%</Badge>
            <Badge tone={liveBiz ? 'ok' : 'warn'}>
              <StatusLED tone={liveBiz ? 'ok' : 'warn'} />
              {liveBiz ? 'Impact Engine: Live' : 'Impact Engine: Offline'}
            </Badge>
            <AtelierButton size="sm" onClick={() => void loadAll()}>
              <RefreshCw className="h-3.5 w-3.5" /> Sync
            </AtelierButton>
          </>
        }
      />

      {error && (
        <Panel className="border-[var(--err)]/40 bg-[var(--err-wash)] text-sm text-[var(--err)]">
          {error}
        </Panel>
      )}

      {loading && !snapshot ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Panel key={i}>
              <SkeletonLine className="h-4 w-28" />
              <SkeletonLine className="mt-4 h-12 w-36" />
            </Panel>
          ))}
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {/* Health */}
          <Panel lift>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--muted)]">
              <span>Service Health</span>
              <StatusLED tone={totalSvc > 0 && healthySvc === totalSvc ? 'ok' : 'warn'} pulse={healthySvc < totalSvc} />
            </div>
            <Well className="mt-3" padding="sm">
              <div className="atelier-kpi-num text-[var(--graphite)]">
                {healthPct !== null ? `${healthPct}%` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {totalSvc > 0 ? `${healthySvc} of ${totalSvc} healthy` : 'Waiting for snapshot'}
                {infraServices.length > 0 && ` · Infra: ${infraHealthy}/${infraServices.length} healthy`}
              </div>
            </Well>
          </Panel>

          {/* Burn Rate */}
          <Panel lift>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--muted)]">
              <span>Live Burn Rate</span>
              <Badge tone={burnRate > 0 ? 'err' : 'ok'}>{burnRate > 0 ? 'Active' : 'Healthy'}</Badge>
            </div>
            <Well className="mt-3" padding="sm">
              <div className={`atelier-kpi-num ${burnRate > 0 ? 'text-[var(--err)]' : 'text-[var(--graphite)]'}`}>
                {formatKpiMoney(burnRate, currency)}
                <span className="ml-1 text-sm font-normal text-[var(--muted)]">/min</span>
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {liveBiz?.burn_rate?.low != null && burnRate > 0
                  ? `P10–P90: ${formatMoneyRange(liveBiz.burn_rate.low, liveBiz.burn_rate.high, currency)}/min`
                  : 'All business flows nominal'}
              </div>
            </Well>
          </Panel>

          {/* Projected Savings */}
          <Panel lift>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--muted)]">
              <span>Cost Avoided</span>
              <Badge tone="warn" title="Counterfactual manual MTTR is an assumption (Monte Carlo P10–P90)">
                assumed
              </Badge>
            </div>
            <Well className="mt-3" padding="sm">
              <div className="atelier-kpi-num text-[var(--ok)]">
                {formatKpiMoney(totalSavings, currency)}
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {savRange ? `P10–P90: ${formatMoneyRange(savRange[0], savRange[1], currency)}` : 'No ledgers recorded yet'}
              </div>
            </Well>
          </Panel>

          {/* Skills & Incidents */}
          <Panel lift>
            <div className="flex items-center justify-between text-xs font-medium text-[var(--muted)]">
              <span>Learned Skills</span>
              <Badge tone="cobalt">{incidents.length} recent</Badge>
            </div>
            <Well className="mt-3" padding="sm">
              <div className="atelier-kpi-num text-[var(--graphite)]">{skillsCount}</div>
              <div className="mt-1 text-xs text-[var(--muted)]">Approved remediation skills</div>
            </Well>
          </Panel>
        </div>
      )}

      {/* Recent Incidents */}
      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--graphite)]">Recent Incident Cycles</h2>
          <span className="text-xs text-[var(--muted)]">{incidents.length} recorded</span>
        </div>
        {incidents.length === 0 ? (
          <Well className="text-center text-xs text-[var(--muted)]">
            No recent incidents recorded in the active snapshot.
          </Well>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--line)] text-xs uppercase text-[var(--muted)]">
                <tr>
                  <th className="py-2 pr-3">Incident ID</th>
                  <th className="py-2 pr-3">Service</th>
                  <th className="py-2 pr-3">Summary</th>
                  <th className="py-2 text-right">Severity</th>
                </tr>
              </thead>
              <tbody>
                {incidents.slice(0, 6).map((inc, idx) => {
                  // One outcome vocabulary everywhere; savings only for runs that recovered.
                  const raw = String(inc.outcome_class || inc.outcome || inc.severity || '').toUpperCase();
                  const sev =
                    raw === 'RECOVERED' || raw === 'VERIFIED' || (raw === 'COMPLETED' && inc.recovered !== false)
                      ? 'RECOVERED'
                      : raw === 'VETOED' || raw === 'BLOCKED'
                      ? 'VETOED'
                      : ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'REJECTED', 'IN_PROGRESS'].includes(raw)
                      ? raw
                      : 'FAILED';
                  const tone = sev === 'CRITICAL' || sev === 'HIGH' || sev === 'FAILED' ? 'err' : sev === 'MEDIUM' || sev === 'VETOED' || sev === 'IN_PROGRESS' ? 'warn' : 'ok';
                  const idStr = inc.run_id || inc.incident_id || inc.id;
                  const svcStr = inc.target_service || inc.service || '—';
                  const mins = inc.duration_minutes != null ? Number(inc.duration_minutes) : null;
                  const dur = mins != null ? `${Math.floor(mins)}m ${String(Math.round((mins % 1) * 60)).padStart(2, '0')}s` : null;
                  const money =
                    sev === 'RECOVERED' && inc.savings?.value != null
                      ? `saved ${formatMoney(Number(inc.savings.value), inc.currency)}`
                      : sev === 'RECOVERED'
                      ? 'recovered'
                      : 'no savings: did not recover';
                  const sumStr = inc.summary || inc.anomaly || (dur ? `${dur} · ${money}` : '—');
                  return (
                    <tr key={idStr || idx} className="border-b border-[var(--line)] last:border-0 odd:bg-[var(--porcelain)]/60">
                      <td className="atelier-mono py-2.5 pr-3 text-xs text-[var(--cobalt-ink)]">
                        {idStr}
                      </td>
                      <td className="py-2.5 pr-3 font-medium">{svcStr}</td>
                      <td className="py-2.5 pr-3 text-xs text-[var(--muted)]">{sumStr}</td>
                      <td className="py-2.5 text-right">
                        <Badge tone={tone}>{sev}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
