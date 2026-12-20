/* Four-color analytics command center: dark teal foundation, rust loss signals, light-mauve inputs, olive positive metrics. */
import React, { useMemo, useState, useEffect } from 'react';
import { Activity, Calculator, CircleDollarSign, Clock3, Database, Gauge, Layers3, ShieldCheck, SlidersHorizontal, Sparkles, TrendingUp, Zap, RefreshCw, AlertCircle } from 'lucide-react';

type ServiceKey = 'Payment' | 'Order' | 'Authentication' | 'API Gateway' | 'Redis';
type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

const manualFixTimes: Record<ServiceKey, Record<Severity, number>> = {
  Payment: { CRITICAL: 35, HIGH: 28, MEDIUM: 22 }, Order: { CRITICAL: 40, HIGH: 30, MEDIUM: 24 },
  Authentication: { CRITICAL: 35, HIGH: 25, MEDIUM: 20 }, 'API Gateway': { CRITICAL: 30, HIGH: 25, MEDIUM: 18 }, Redis: { CRITICAL: 30, HIGH: 25, MEDIUM: 20 },
};

const affectedContainer = { name: 'api-gateway-prod-7f8c', service: 'API Gateway' as ServiceKey, severity: 'HIGH' as Severity, fault: 'network_latency', signal: '502/504 request spike', degradedContainers: 2, autoFixMinutes: 8 };
const currency = (value: number) => `$${Math.max(0, value).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
const numberValue = (value: string) => Number(value) || 0;

const Sparkline: React.FC<{ tone?: 'rust' | 'olive' }> = ({ tone = 'olive' }) => (
  <svg viewBox="0 0 120 28" className="h-7 w-full" role="img" aria-label="Metric trendline">
    <path d="M1 22 L14 18 L25 20 L38 10 L50 14 L64 7 L76 12 L90 5 L104 9 L119 2" fill="none" stroke={tone === 'rust' ? '#EF4444' : '#22C55E'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M1 22 L14 18 L25 20 L38 10 L50 14 L64 7 L76 12 L90 5 L104 9 L119 2 L119 28 L1 28 Z" fill={tone === 'rust' ? '#EF4444' : '#22C55E'} opacity="0.16" />
  </svg>
);

const Donut: React.FC<{ segments: Array<{ key: string; value: number; color: string }>; selected: string; onSelect: (key: string) => void }> = ({ segments, selected, onSelect }) => {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0) || 1;
  const circumference = 2 * Math.PI * 68;
  let offset = 0;
  return (
    <div className="relative flex h-56 w-56 items-center justify-center">
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label="Burn rate breakdown donut chart">
        <circle cx="90" cy="90" r="68" fill="none" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="22" />
        {segments.map((segment) => {
          const length = (segment.value / total) * circumference;
          const currentOffset = offset;
          offset += length;
          return <circle key={segment.key} cx="90" cy="90" r="68" fill="none" stroke={segment.color} strokeWidth={selected === segment.key ? 28 : 22} strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-currentOffset} strokeLinecap="butt" className="cursor-pointer transition-all duration-200" onClick={() => onSelect(segment.key)} />;
        })}
      </svg>
      <div className="absolute text-center"><p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#FFFFFF]/70">burn / min</p><p className="mt-1 text-2xl font-bold text-[#FFFFFF]">Live</p><p className="font-mono text-[10px] text-[#00E5FF]">Telemetry linked</p></div>
    </div>
  );
};

export const BusinessImpactTab: React.FC = () => {
  const [aov, setAov] = useState('75');
  const [droppedTransactions, setDroppedTransactions] = useState('3.7');
  const [failedOrders, setFailedOrders] = useState('2.4');
  const [failedLogins, setFailedLogins] = useState('18');
  const [affectedRequestsPerMinute, setAffectedRequestsPerMinute] = useState('42');
  const [affectedRequests, setAffectedRequests] = useState('42');
  const [orderValue, setOrderValue] = useState('75');
  const [monthlyInfrastructureCost, setMonthlyInfrastructureCost] = useState('12000');
  const [sreHourlyCost, setSreHourlyCost] = useState('120');
  const [activeEngineers, setActiveEngineers] = useState('1.5');
  const [sessionValue, setSessionValue] = useState('8');
  const [valuePerRequest, setValuePerRequest] = useState('2.5');
  const [affectedTrafficPercent, setAffectedTrafficPercent] = useState('20');
  const [degradationFactor, setDegradationFactor] = useState('0.65');
  const [cartRecoveryRate, setCartRecoveryRate] = useState('20');
  const [selectedSegment, setSelectedSegment] = useState('Revenue impact');
  const [businessProfile, setBusinessProfile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [engineHealth, setEngineHealth] = useState<boolean | null>(null);

  // Load business profile on mount
  useEffect(() => {
    const fetchProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        // Check engine health
        const healthRes = await fetch('/api/business/health');
        const healthData = healthRes.ok ? await healthRes.json().catch(() => null) : null;
        const isHealthy = Boolean(healthRes.ok && healthData?.status === 'healthy');
        setEngineHealth(isHealthy);
        if (!isHealthy) {
          setError('Business engine offline');
        }

        // Fetch business profile
        const profileRes = await fetch('/api/business/profile');
        if (profileRes.ok) {
          const data = await profileRes.json();
          setBusinessProfile(data.profile);
          // Populate form from profile
          if (data.profile) {
            setMonthlyInfrastructureCost(
              data.profile.monthly_infrastructure_cost?.toString() || '12000'
            );
            setSreHourlyCost(
              data.profile.sre_hourly_rate?.toString() || '120'
            );
            setActiveEngineers(
              data.profile.active_incident_engineers?.toString() || '1.5'
            );
          }
        } else {
          setError('Business profile not configured. Please upload configuration.');
        }
      } catch (err) {
        setEngineHealth(false);
        setError('Business engine offline');
      } finally {
        setLoading(false);
      }
    };

    fetchProfile();
  }, []);

  const service = affectedContainer.service;
  const severity = affectedContainer.severity;
  const manualFixMinutes = manualFixTimes[service][severity];
  const autoFixMinutes = affectedContainer.autoFixMinutes;

  const model = useMemo(() => {
    const recovery = Math.min(100, Math.max(0, numberValue(cartRecoveryRate))) / 100;
    const traffic = Math.min(100, Math.max(0, numberValue(affectedTrafficPercent))) / 100;
    const revenueLoss = numberValue(affectedRequestsPerMinute) * numberValue(valuePerRequest) * numberValue(degradationFactor);
    const infrastructureWaste = numberValue(monthlyInfrastructureCost) / 43200 * (affectedContainer.degradedContainers * 1.8);
    const triageOverhead = numberValue(sreHourlyCost) / 60 * numberValue(activeEngineers);
    const burnRate = revenueLoss + infrastructureWaste + triageOverhead;
    const manualLoss = burnRate * manualFixMinutes;
    const autoLoss = burnRate * autoFixMinutes;
    const savings = Math.max(0, manualLoss - autoLoss);
    return { revenueLoss, infrastructureWaste, triageOverhead, burnRate, manualLoss, autoLoss, savings, roi: autoLoss ? savings / autoLoss * 100 : 0, recovery, traffic };
  }, [affectedRequestsPerMinute, valuePerRequest, degradationFactor, monthlyInfrastructureCost, sreHourlyCost, activeEngineers, cartRecoveryRate, affectedTrafficPercent]);

  const segments = [
    { key: 'Revenue impact', value: model.revenueLoss, color: '#EF4444', rate: `${currency(model.revenueLoss)} / min`, share: model.burnRate ? model.revenueLoss / model.burnRate * 100 : 0, formula: 'Affected requests × value per request × degradation' },
    { key: 'Infrastructure waste', value: model.infrastructureWaste, color: '#F59E0B', rate: `${currency(model.infrastructureWaste)} / min`, share: model.burnRate ? model.infrastructureWaste / model.burnRate * 100 : 0, formula: 'Monthly cost × degraded replica multiplier' },
    { key: 'Triage overhead', value: model.triageOverhead, color: '#F59E0B', rate: `${currency(model.triageOverhead)} / min`, share: model.burnRate ? model.triageOverhead / model.burnRate * 100 : 0, formula: 'SRE hourly cost × active engineers' },
  ];

  const inputFields = [
    { label: 'Average Transaction Value (AOV)', value: aov, set: setAov, prefix: '$' }, { label: 'Dropped Transactions / min', value: droppedTransactions, set: setDroppedTransactions },
    { label: 'Failed Orders / min', value: failedOrders, set: setFailedOrders }, { label: 'Failed Login Attempts / min', value: failedLogins, set: setFailedLogins },
    { label: 'Affected Requests / min', value: affectedRequestsPerMinute, set: setAffectedRequestsPerMinute }, { label: 'Affected Requests / min (Redis)', value: affectedRequests, set: setAffectedRequests },
    { label: 'Average Order Value', value: orderValue, set: setOrderValue, prefix: '$' }, { label: 'Monthly Infrastructure Cost', value: monthlyInfrastructureCost, set: setMonthlyInfrastructureCost, prefix: '$' },
  ];

  const kpis = [
    { label: 'Burn Rate', value: currency(model.burnRate), change: '+8.4%', tone: 'rust' as const, icon: Gauge },
    { label: 'Projected Savings', value: currency(model.savings), change: '+24.8%', tone: 'olive' as const, icon: TrendingUp },
    { label: 'Est. Manual Loss', value: currency(model.manualLoss), change: '+16.2%', tone: 'rust' as const, icon: Zap },
    { label: 'Auto-SRE Loss', value: currency(model.autoLoss), change: '-61.7%', tone: 'olive' as const, icon: ShieldCheck },
    { label: 'ROI', value: `${Math.round(model.roi)}%`, change: '+31.4%', tone: 'olive' as const, icon: CircleDollarSign },
  ];

  return (
    <div className="space-y-5 pb-10 text-[#FFFFFF]">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#00E5FF]">
            <Calculator className="h-4 w-4" />Business impact intelligence
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#FFFFFF]">Financial control plane</h1>
          <p className="mt-1 text-xs text-[#FFFFFF]/70">Translate live service degradation into loss, recovery time, and Auto-SRE value.</p>
        </div>
        <div className="flex gap-2">
          {engineHealth === false && (
            <span className="flex items-center gap-2 rounded-full border border-[#EF4444]/70 bg-[#EF4444]/15 px-3 py-1.5 font-mono text-[10px] text-[#EF4444]">
              <AlertCircle className="h-3 w-3" />
              Business engine offline
            </span>
          )}
          {engineHealth === true && (
            <span className="flex items-center gap-2 rounded-full border border-[#00E5FF]/70 bg-[#00E5FF]/15 px-3 py-1.5 font-mono text-[10px] text-[#00E5FF]">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Engine connected
            </span>
          )}
          <span className="hidden rounded-full border border-[#00E5FF]/70 bg-[#00E5FF]/15 px-3 py-1.5 font-mono text-[10px] text-[#00E5FF] sm:inline-flex">LIVE MODEL · {affectedContainer.name}</span>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4">
          <p className="text-xs text-[#EF4444]">{error}</p>
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-[#00E5FF]/45 bg-[#090909] p-4 text-center">
          <p className="text-xs text-[#FFFFFF]/70">Loading business profile...</p>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Impact KPI summary">
        {kpis.map(({ label, value, change, tone, icon: Icon }) => <article key={label} className="rounded-2xl border border-[#00E5FF]/45 bg-[#090909] p-4 shadow-[0_12px_28px_rgba(9,9,9,0.45)]"><div className="flex items-center justify-between"><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#FFFFFF]/70">{label}</span><Icon className={`h-4 w-4 ${tone === 'rust' ? 'text-[#EF4444]' : 'text-[#22C55E]'}`} /></div><div className="mt-3 flex items-end justify-between gap-2"><strong className="font-mono text-xl text-[#FFFFFF]">{value}</strong><span className={`font-mono text-[10px] ${tone === 'rust' ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{change}</span></div><div className="mt-3"><Sparkline tone={tone} /></div></article>)}
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <section className="rounded-3xl border border-[#00E5FF]/55 bg-[#090909] p-5 shadow-[0_18px_45px_rgba(9,9,9,0.55)]">
          <div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2"><Layers3 className="h-4 w-4 text-[#00E5FF]" /><h2 className="font-mono text-sm font-bold text-[#FFFFFF]">Financial impact breakdown</h2></div><p className="mt-1 text-xs text-[#FFFFFF]/65">Select a component to highlight its contribution to the live burn rate.</p></div><span className="font-mono text-xs text-[#EF4444]">{currency(model.burnRate)} / min</span></div>
          <div className="mt-5 grid items-center gap-6 md:grid-cols-[240px_1fr]">
            <Donut segments={segments} selected={selectedSegment} onSelect={setSelectedSegment} />
            <div className="space-y-2">
              {segments.map((segment) => <button key={segment.key} onClick={() => setSelectedSegment(segment.key)} className={`grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 border-l-2 px-3 py-3 text-left transition-colors ${selectedSegment === segment.key ? 'border-[#00E5FF] bg-[#00E5FF]/15' : 'border-[#00E5FF]/45 hover:bg-[#00E5FF]/10'}`}><span className="h-3 w-3 rounded-full" style={{ backgroundColor: segment.color }} /><span><span className="block text-xs font-semibold text-[#FFFFFF]">{segment.key}</span><span className="mt-1 block font-mono text-[10px] text-[#FFFFFF]/60">{segment.formula}</span></span><span className="font-mono text-xs text-[#FFFFFF]">{Math.round(segment.share)}%</span></button>)}
            </div>
          </div>
          <div className="mt-5 overflow-hidden border border-[#00E5FF]/45"><div className="grid grid-cols-[1.1fr_0.8fr_0.55fr] border-b border-[#00E5FF]/45 bg-[#00E5FF]/15 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[#FFFFFF]/70"><span>Component</span><span>Rate</span><span>Share</span></div>{segments.map((segment) => <button key={segment.key} onClick={() => setSelectedSegment(segment.key)} className={`grid w-full grid-cols-[1.1fr_0.8fr_0.55fr] border-b border-[#00E5FF]/25 px-3 py-2.5 text-left text-xs last:border-0 ${selectedSegment === segment.key ? 'bg-[#1E1E1E]/15' : 'hover:bg-[#00E5FF]/10'}`}><span className="text-[#FFFFFF]">{segment.key}</span><span className="font-mono text-xs text-[#FFFFFF]">{segment.rate}</span><span className="font-mono text-[#00E5FF]">{Math.round(segment.share)}%</span></button>)}</div>
        </section>

        <section className="rounded-3xl border border-[#00E5FF]/55 bg-[#090909] p-5 shadow-[0_18px_45px_rgba(9,9,9,0.55)]"><div className="flex items-center justify-between"><div><div className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-[#00E5FF]" /><h2 className="font-mono text-sm font-bold text-[#FFFFFF]">Projected savings</h2></div><p className="mt-1 text-xs text-[#FFFFFF]/65">Manual intervention versus Auto-SRE recovery.</p></div><span className="rounded-full border border-[#00E5FF]/60 bg-[#00E5FF]/15 px-2 py-1 font-mono text-[10px] text-[#00E5FF]">{Math.round(model.roi)}% ROI</span></div>
          <div className="mt-6 space-y-4"><div><div className="mb-2 flex justify-between font-mono text-[10px] text-[#FFFFFF]/70"><span>Estimated manual loss</span><span className="text-[#EF4444]">{currency(model.manualLoss)}</span></div><div className="h-8 bg-[#FFFFFF]/15"><div className="h-full bg-[#EF4444]" style={{ width: '100%' }} /></div></div><div><div className="mb-2 flex justify-between font-mono text-[10px] text-[#FFFFFF]/70"><span>Potential savings</span><span className="text-[#22C55E]">{currency(model.savings)}</span></div><div className="h-8 bg-[#FFFFFF]/15"><div className="h-full bg-[#22C55E]" style={{ width: `${Math.min(100, Math.max(12, model.manualLoss ? model.savings / model.manualLoss * 100 : 12))}%` }} /></div></div></div>
          <div className="mt-6 border-t border-[#00E5FF]/45 pt-4"><div className="flex items-center justify-between py-2 text-xs"><span className="text-[#FFFFFF]/70">Manual fix time</span><span className="font-mono text-[#EF4444]">{manualFixMinutes} min</span></div><div className="flex items-center justify-between py-2 text-xs"><span className="text-[#FFFFFF]/70">Auto-SRE fix time</span><span className="font-mono text-[#22C55E]">{autoFixMinutes} min</span></div><div className="flex items-center justify-between border-t border-[#00E5FF]/35 py-3 text-sm font-semibold"><span className="text-[#FFFFFF]">Net savings</span><span className="font-mono text-[#22C55E]">{currency(model.savings)}</span></div></div>
          <div className="mt-3 flex items-center gap-2 border border-[#00E5FF]/45 bg-[#00E5FF]/10 px-3 py-2 text-[10px] text-[#FFFFFF]/75"><ShieldCheck className="h-4 w-4 shrink-0 text-[#00E5FF]" />Auto-SRE shortens the recovery window by {Math.round((1 - autoFixMinutes / manualFixMinutes) * 100)}%.</div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-3xl border border-[#00E5FF]/55 bg-[#090909] p-5 shadow-[0_18px_45px_rgba(9,9,9,0.55)]"><div className="flex items-center justify-between gap-3"><div><div className="flex items-center gap-2"><Database className="h-4 w-4 text-[#00E5FF]" /><h2 className="font-mono text-sm font-bold text-[#FFFFFF]">Input data</h2></div><p className="mt-1 text-xs text-[#FFFFFF]/65">Operator-controlled business signals.</p></div><SlidersHorizontal className="h-4 w-4 text-[#FFFFFF]/60" /></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{inputFields.map((field) => <label key={field.label} className="block space-y-1.5 text-[11px] font-semibold text-[#FFFFFF]"><span className="block truncate">{field.label}</span><span className="flex h-10 overflow-hidden border border-[#00E5FF]/65 bg-[#1E1E1E]"><span className="flex min-w-10 items-center justify-center border-r border-[#00E5FF]/55 bg-[#1E1E1E] font-mono text-sm text-[#FFFFFF]">{field.prefix ?? '·'}</span><input type="number" value={field.value} onChange={(event) => field.set(event.target.value)} className="min-w-0 flex-1 bg-transparent px-3 font-mono text-sm text-[#FFFFFF] outline-none placeholder:text-[#FFFFFF]/70" /></span></label>)}</div></section>

        <section className="rounded-3xl border border-[#00E5FF]/55 bg-[#090909] p-5 shadow-[0_18px_45px_rgba(9,9,9,0.55)]"><div className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-[#00E5FF]" /><h2 className="font-mono text-sm font-bold text-[#FFFFFF]">Advanced settings</h2></div><p className="mt-1 text-xs text-[#FFFFFF]/65">Tune recovery assumptions without changing telemetry classification.</p><div className="mt-5 space-y-5"><label className="block text-xs text-[#FFFFFF]">Cart recovery rate <span className="float-right font-mono text-[#00E5FF]">{cartRecoveryRate}%</span><input type="range" min="0" max="100" value={cartRecoveryRate} onChange={(event) => setCartRecoveryRate(event.target.value)} className="mt-3 w-full accent-[#00E5FF]" /></label><label className="block text-xs text-[#FFFFFF]">Affected traffic <span className="float-right font-mono text-[#00E5FF]">{affectedTrafficPercent}%</span><input type="range" min="0" max="100" value={affectedTrafficPercent} onChange={(event) => setAffectedTrafficPercent(event.target.value)} className="mt-3 w-full accent-[#00E5FF]" /></label><label className="block text-xs text-[#FFFFFF]">Degradation factor <span className="float-right font-mono text-[#00E5FF]">{degradationFactor}</span><input type="range" min="0" max="1" step="0.05" value={degradationFactor} onChange={(event) => setDegradationFactor(event.target.value)} className="mt-3 w-full accent-[#00E5FF]" /></label></div><div className="mt-6 flex items-center gap-2 border-t border-[#00E5FF]/40 pt-4 text-[10px] text-[#FFFFFF]/65"><Activity className="h-4 w-4 text-[#00E5FF]" />Model recalculates locally as inputs change.</div></section>
      </div>

      <section className="border border-[#00E5FF]/55 bg-[#090909] p-5 shadow-[0_18px_45px_rgba(9,9,9,0.55)]"><div className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-[#00E5FF]" /><h2 className="font-mono text-sm font-bold text-[#FFFFFF]">Incident context</h2></div><div className="mt-4 grid gap-3 md:grid-cols-4"><div className="border-l-2 border-[#1E1E1E] bg-[#1E1E1E]/10 p-3"><p className="font-mono text-[10px] uppercase text-[#FFFFFF]/60">Affected service</p><p className="mt-1 text-sm text-[#FFFFFF]">{service}</p></div><div className="border-l-2 border-[#1E1E1E] bg-[#1E1E1E]/10 p-3"><p className="font-mono text-[10px] uppercase text-[#FFFFFF]/60">Signal</p><p className="mt-1 text-sm text-[#FFFFFF]">{affectedContainer.signal}</p></div><div className="border-l-2 border-[#00E5FF] bg-[#00E5FF]/10 p-3"><p className="font-mono text-[10px] uppercase text-[#FFFFFF]/60">Formula</p><p className="mt-1 text-xs text-[#FFFFFF]">Requests × value × factor</p></div><div className="border-l-2 border-[#00E5FF] bg-[#00E5FF]/10 p-3"><p className="font-mono text-[10px] uppercase text-[#FFFFFF]/60">Resolution</p><p className="mt-1 text-sm text-[#00E5FF]">{autoFixMinutes} min Auto-SRE</p></div></div></section>
    </div>
  );
};

export default BusinessImpactTab;
