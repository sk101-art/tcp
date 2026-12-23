import React, { useEffect, useState } from 'react';
import { Download, FileText, RefreshCw } from 'lucide-react';
import { formatMoney, formatMoneyRange } from '../lib/formatMoney';
import { AtelierButton, Badge, PageHeader, Panel, SegmentedControl, Well } from './atelier';

interface MonthlyReport {
  month: string;
  incidents: number;
  avgMTTR: number;
  actual_loss: number;
  actual_range: [number, number];
  savings: number;
  savings_range: [number, number];
  approval_wait_cost: number;
  top_services: Array<[string, number]>;
  currency: string;
  uptime: number;
}

export function ReportsAnalytics() {
  const [timeRange, setTimeRange] = useState<'3m' | '6m' | '12m'>('6m');
  const [reports, setReports] = useState<MonthlyReport[]>([]);
  const [liveRuns, setLiveRuns] = useState<any[]>([]);
  const [excludedCount, setExcludedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = async () => {
    setLoading(true);
    setError(null);
    const months = timeRange === '3m' ? 3 : timeRange === '6m' ? 6 : 12;
    try {
      const res = await fetch(`/api/business/monthly-summary?months=${months}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setReports(Array.isArray(data.summary) ? data.summary : []);
      setLiveRuns(Array.isArray(data.live_runs) ? data.live_runs : []);
      setExcludedCount(Number(data.excluded_replay_test_count || 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load business monthly summary');
      setReports([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReports();
  }, [timeRange]);

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        eyebrow="Analytics & Export"
        title="Reports"
        description="Monthly and per-incident financial impact aggregated from recorded live ledgers (Monte Carlo P10–P90 bands)."
        actions={
          <>
            <SegmentedControl<'3m' | '6m' | '12m'>
              value={timeRange}
              onChange={setTimeRange}
              options={[
                { value: '3m', label: '3 months' },
                { value: '6m', label: '6 months' },
                { value: '12m', label: '12 months' },
              ]}
            />
            <AtelierButton onClick={() => void loadReports()} size="sm">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </AtelierButton>
            <AtelierButton variant="primary" size="sm" onClick={() => window.open('/api/reports/export.pdf', '_blank')}>
              <FileText className="h-3.5 w-3.5" /> Export PDF
            </AtelierButton>
            <AtelierButton size="sm" onClick={() => window.open('/api/reports/export.json', '_blank')}>
              <Download className="h-3.5 w-3.5" /> Export JSON
            </AtelierButton>
          </>
        }
      />

      {excludedCount > 0 && (
        <div className="text-xs text-[var(--muted)]">
          Showing live production ledgers only ({excludedCount} replay/test run{excludedCount === 1 ? '' : 's'} excluded from totals).
        </div>
      )}

      {error && (
        <Panel className="border-[var(--err)]/40 bg-[var(--err-wash)] text-sm text-[var(--err)]">
          Reports backend unavailable: {error}
        </Panel>
      )}

      {loading ? (
        <Panel className="text-center text-sm text-[var(--muted)]">Loading monthly reports...</Panel>
      ) : reports.length === 0 ? (
        <Panel className="text-center text-sm text-[var(--muted)]">
          No live incident ledgers recorded yet. Run a scenario in Live Theater to generate a ledger.
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {reports.map((r) => (
            <Panel key={r.month} lift className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="atelier-serif text-3xl text-[var(--graphite)]">{r.month}</h2>
                <Badge tone="ok">{r.incidents} incident{r.incidents === 1 ? '' : 's'}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Well padding="sm">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    <span>Net savings</span>
                    <Badge tone="warn" title="Counterfactual manual MTTR is an assumption">assumed</Badge>
                  </div>
                  <div className="atelier-kpi-num mt-2 text-[var(--ok)]">
                    {formatMoney(r.savings, r.currency)}
                  </div>
                  <div className="atelier-mono mt-1 text-xs text-[var(--muted)]">
                    P10–P90: {formatMoneyRange(r.savings_range[0], r.savings_range[1], r.currency)}
                  </div>
                </Well>
                <Well padding="sm">
                  <div className="text-xs text-[var(--muted)]">Actual Auto-SRE loss</div>
                  <div className="atelier-kpi-num mt-2 text-[var(--graphite)]">
                    {formatMoney(r.actual_loss, r.currency)}
                  </div>
                  <div className="atelier-mono mt-1 text-xs text-[var(--muted)]">
                    Avg MTTR: {r.avgMTTR} min
                  </div>
                </Well>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
                <span>Approval wait cost: {formatMoney(r.approval_wait_cost, r.currency)}</span>
                <span>Uptime: {r.uptime}%</span>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {liveRuns.length > 0 && (
        <Panel>
          <h2 className="mb-3 text-base font-semibold text-[var(--graphite)]">Recorded Incident Ledgers</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--line)] text-xs uppercase text-[var(--muted)]">
                <tr>
                  <th className="py-2 pr-3">Run</th>
                  <th className="py-2 pr-3">Service</th>
                  <th className="py-2 pr-3 text-right">Duration</th>
                  <th className="py-2 pr-3 text-right">Actual Loss</th>
                  <th className="py-2 pr-3 text-right">Savings (assumed)</th>
                  <th className="py-2 text-right">Export</th>
                </tr>
              </thead>
              <tbody>
                {liveRuns.map((run) => (
                  <tr key={run.run_id} className="border-b border-[var(--line)] last:border-0 odd:bg-[var(--porcelain)]/60">
                    <td className="atelier-mono py-2.5 pr-3 text-xs text-[var(--cobalt-ink)]">{run.run_id}</td>
                    <td className="py-2.5 pr-3 font-medium">{run.target_service}</td>
                    <td className="atelier-mono py-2.5 pr-3 text-right">{Number(run.duration_minutes || 0).toFixed(2)}m</td>
                    <td className="atelier-mono py-2.5 pr-3 text-right">{formatMoney(Number(run.accumulated_loss?.value || 0), run.currency)}</td>
                    <td className="atelier-mono py-2.5 pr-3 text-right text-[var(--ok)]">{formatMoney(Number(run.savings?.value || 0), run.currency)}</td>
                    <td className="py-2.5 text-right">
                      <AtelierButton size="sm" onClick={() => window.open(`/api/reports/export.pdf?run_id=${encodeURIComponent(run.run_id)}`, '_blank')}>
                        PDF
                      </AtelierButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
