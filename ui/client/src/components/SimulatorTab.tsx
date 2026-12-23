import React, { useState, useMemo, useEffect } from 'react';
import {
  Activity,
  Zap,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Cpu,
  Globe,
  Server,
  Database,
  Plus,
  Minus,
  TrendingUp,
  DollarSign,
  Info,
  HardDrive
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  BarChart,
  Bar,
  Legend
} from 'recharts';
import { toast } from 'sonner';
import {
  fetchBusinessProfile,
  calculateIncidentImpact,
  formatCurrency,
  getROI,
  type BusinessProfile,
  type IncidentImpact,
  type IncidentImpactResult
} from '../services/businessImpactService';

export const SimulatorTab: React.FC = () => {
  // Business Profile & Calculation State
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile | null>(null);
  const [incidentImpact, setIncidentImpact] = useState<IncidentImpact | null>(null);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [missingFieldsError, setMissingFieldsError] = useState<string[]>([]);
  const [loadingImpact, setLoadingImpact] = useState(false);

  // Simulation Mode State
  const [simulationMode, setSimulationMode] = useState<'INCIDENT_BACKED' | 'MANUAL_ASSUMPTION'>('INCIDENT_BACKED');

  // Incident-Backed Mode State
  const [liveIncidents, setLiveIncidents] = useState<any[]>([]);
  const [loadingIncidents, setLoadingIncidents] = useState(false);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');
  const [selectedIncidentDetail, setSelectedIncidentDetail] = useState<any | null>(null);

  // Manual Assumption Inputs State
  const [manualServiceType, setManualServiceType] = useState('API_GATEWAY');
  const [manualFaultType, setManualFaultType] = useState('latency_spike');
  const [manualSeverity, setManualSeverity] = useState('HIGH');
  const [manualDegradedCount, setManualDegradedCount] = useState<number>(2);
  const [manualIncidentStartUtc, setManualIncidentStartUtc] = useState<string>(
    new Date().toISOString().slice(0, 16)
  );
  const [manualElapsedMinutes, setManualElapsedMinutes] = useState<number>(5);

  // Fault Injection Simulator (Test Harness State)
  const [selectedService, setSelectedService] = useState('Gateway');
  const [faultType, setFaultType] = useState('Latency Spike');
  const [isFaultActive, setIsFaultActive] = useState(false);
  const [currentLatency, setCurrentLatency] = useState(12);
  const [faultDurationMinutes, setFaultDurationMinutes] = useState(5);

  // Baseline Simulator State
  const [baselineLoadRate, setBaselineLoadRate] = useState(690);
  const [chaosFrequency, setChaosFrequency] = useState(11);
  const [isSpikeActive, setIsSpikeActive] = useState(false);
  const [activeErrorsCount, setActiveErrorsCount] = useState(0);

  // Container GPU Health State
  const [containerCount, setContainerCount] = useState(6);
  const [gpuLoadData, setGpuLoadData] = useState([
    { time: '12:00', gpuMemoryUsage: 45, safeThreshold: 80 },
    { time: '12:02', gpuMemoryUsage: 52, safeThreshold: 80 },
    { time: '12:04', gpuMemoryUsage: 68, safeThreshold: 80 },
    { time: '12:06', gpuMemoryUsage: 74, safeThreshold: 80 },
    { time: '12:08', gpuMemoryUsage: 88, safeThreshold: 80 },
    { time: '12:10', gpuMemoryUsage: 85, safeThreshold: 80 },
  ]);

  // Docker GPU Data
  const dockerServiceGpuData = [
    { service: 'api-gateway', vramUsage: 14.2, limit: 16.0 },
    { service: 'auth-service', vramUsage: 8.5, limit: 12.0 },
    { service: 'ml-inference-worker', vramUsage: 22.4, limit: 24.0 },
    { service: 'vector-db-pod', vramUsage: 18.1, limit: 20.0 },
    { service: 'redis-cache', vramUsage: 4.2, limit: 8.0 },
  ];

  // Telemetry graphs
  const [faultTraceData, setFaultTraceData] = useState([
    { time: '12:00', latency: 12 },
    { time: '12:01', latency: 14 },
    { time: '12:02', latency: 11 },
    { time: '12:03', latency: 15 },
    { time: '12:04', latency: 13 },
    { time: '12:05', latency: 12 },
  ]);

  const [baselineData, setBaselineData] = useState([
    { time: '10:00', load: 680, spike: 0 },
    { time: '10:05', load: 710, spike: 0 },
    { time: '10:10', load: 690, spike: 0 },
    { time: '10:15', load: 670, spike: 0 },
    { time: '10:20', load: 695, spike: 0 },
    { time: '10:25', load: 685, spike: 0 },
  ]);

  // Load business profile on mount
  useEffect(() => {
    const loadProfile = async () => {
      const profile = await fetchBusinessProfile();
      setBusinessProfile(profile);
    };
    loadProfile();
  }, []);

  // Fetch live incidents when in INCIDENT_BACKED mode
  useEffect(() => {
    if (simulationMode === 'INCIDENT_BACKED') {
      const fetchIncidents = async () => {
        setLoadingIncidents(true);
        try {
          const res = await fetch('/api/incidents?limit=50');
          if (res.ok) {
            const data = await res.json();
            const list = data.data || [];
            setLiveIncidents(list);
            if (list.length > 0 && !selectedIncidentId) {
              setSelectedIncidentId(list[0].id);
            }
          }
        } catch (e) {
          console.error('Failed to fetch live incidents for simulator:', e);
        } finally {
          setLoadingIncidents(false);
        }
      };
      fetchIncidents();
    }
  }, [simulationMode]);

  // Fetch incident detail when selectedIncidentId changes
  useEffect(() => {
    if (simulationMode === 'INCIDENT_BACKED' && selectedIncidentId) {
      const fetchDetail = async () => {
        try {
          const res = await fetch(`/api/incidents/${selectedIncidentId}`);
          if (res.ok) {
            const data = await res.json();
            setSelectedIncidentDetail(data);
          } else {
            setSelectedIncidentDetail(null);
          }
        } catch (e) {
          console.error(`Failed to fetch incident ${selectedIncidentId}:`, e);
          setSelectedIncidentDetail(null);
        }
      };
      fetchDetail();
    } else {
      setSelectedIncidentDetail(null);
    }
  }, [selectedIncidentId, simulationMode]);

  // Evaluate authoritative fields for current mode
  const effectiveFields = useMemo(() => {
    if (simulationMode === 'INCIDENT_BACKED') {
      if (!selectedIncidentDetail) {
        return {
          incident_id: selectedIncidentId || null,
          service_type: null,
          fault_type: null,
          severity: null,
          degraded_count: null,
          incident_start_utc: null,
          auto_sre_elapsed_minutes: null,
          provenance: 'UNAVAILABLE' as const
        };
      }
      const d = selectedIncidentDetail;
      return {
        incident_id: d.id || selectedIncidentId || null,
        service_type: d.targetService || d.service_type || null,
        fault_type: d.fault_type || d.faultType || d.telemetry_evidence?.fault_type || null,
        severity: d.severity || null,
        degraded_count: typeof d.degraded_count === 'number' ? d.degraded_count : (typeof d.degradedCount === 'number' ? d.degradedCount : null),
        incident_start_utc: d.earliestTimestamp || d.incident_start_utc || d.start_time_utc || null,
        auto_sre_elapsed_minutes: typeof d.auto_sre_elapsed_minutes === 'number' ? d.auto_sre_elapsed_minutes : (typeof d.duration_minutes === 'number' ? d.duration_minutes : null),
        provenance: 'AUTHORITATIVE' as const
      };
    } else {
      // MANUAL_ASSUMPTION Mode
      let isoStart: string | null = null;
      if (manualIncidentStartUtc) {
        const parsed = new Date(manualIncidentStartUtc).toISOString();
        if (!isNaN(new Date(parsed).getTime())) {
          isoStart = parsed;
        }
      }
      return {
        incident_id: `sim_manual_${Date.now()}`,
        service_type: manualServiceType || null,
        fault_type: manualFaultType || null,
        severity: manualSeverity || null,
        degraded_count: typeof manualDegradedCount === 'number' && !isNaN(manualDegradedCount) ? manualDegradedCount : null,
        incident_start_utc: isoStart,
        auto_sre_elapsed_minutes: typeof manualElapsedMinutes === 'number' && !isNaN(manualElapsedMinutes) ? manualElapsedMinutes : null,
        provenance: 'USER ASSUMPTION' as const
      };
    }
  }, [
    simulationMode,
    selectedIncidentId,
    selectedIncidentDetail,
    manualServiceType,
    manualFaultType,
    manualSeverity,
    manualDegradedCount,
    manualIncidentStartUtc,
    manualElapsedMinutes
  ]);

  // Determine missing required fields
  const missingRequiredFields = useMemo(() => {
    const missing: string[] = [];
    if (!effectiveFields.fault_type) missing.push('fault_type');
    if (!effectiveFields.severity) missing.push('severity');
    if (!effectiveFields.service_type) missing.push('service_type');
    if (effectiveFields.degraded_count === null || effectiveFields.degraded_count === undefined) missing.push('degraded_count');
    if (!effectiveFields.incident_start_utc) missing.push('incident_start_utc');
    return missing;
  }, [effectiveFields]);

  const isCalculationValid = missingRequiredFields.length === 0;

  // Handle Business Impact Calculation
  const handleCalculateImpact = async () => {
    setIncidentImpact(null);
    setImpactError(null);
    setMissingFieldsError([]);

    if (!isCalculationValid) {
      const errMsg = `Calculation Disabled: Required fields missing (${missingRequiredFields.join(', ')}). Fail closed — no synthetic defaults are used.`;
      setImpactError(errMsg);
      toast.error(errMsg);
      return;
    }

    setLoadingImpact(true);
    try {
      const result: IncidentImpactResult = await calculateIncidentImpact({
        incident_id: effectiveFields.incident_id || `sim_${Date.now()}`,
        fault_type: effectiveFields.fault_type!,
        severity: effectiveFields.severity!,
        service_type: effectiveFields.service_type!,
        degraded_count: effectiveFields.degraded_count!,
        incident_start_utc: effectiveFields.incident_start_utc!,
        auto_sre_elapsed_minutes: effectiveFields.auto_sre_elapsed_minutes ?? undefined,
        incident_context: {
          simulation_mode: simulationMode,
          provenance: effectiveFields.provenance,
          simulated: true
        }
      });

      if (result.impact) {
        setIncidentImpact(result.impact);
        toast.success(`Calculated Business Impact for ${effectiveFields.service_type}`);
      } else {
        if (result.status === 400 && result.missing_fields) {
          setMissingFieldsError(result.missing_fields);
          setImpactError(`HTTP 400 Bad Request: Missing authoritative fields (${result.missing_fields.join(', ')})`);
        } else if (result.status === 409) {
          setImpactError('HTTP 409 Conflict: Business profile not configured. Configure financial profile before running simulation.');
        } else if (result.status === 422) {
          setImpactError(`HTTP 422 Unprocessable Entity: Business Impact Engine schema validation failed.`);
        } else {
          setImpactError(`Calculation Error (${result.status || '500'}): ${result.error || 'Failed to compute impact'}`);
        }
        toast.error('Impact calculation failed');
      }
    } catch (e: any) {
      setImpactError(e.message || 'Unexpected calculation error');
      toast.error('Calculation failed');
    } finally {
      setLoadingImpact(false);
    }
  };

  // Fault Injection Chaos (Test Harness)
  const handleInjectChaos = async () => {
    setIsFaultActive(true);
    setCurrentLatency(297);
    setFaultTraceData(prev => [
      ...prev.slice(1),
      { time: '12:06', latency: 297 },
      { time: '12:07', latency: 310 },
      { time: '12:08', latency: 295 },
      { time: '12:09', latency: 325 },
      { time: '12:10', latency: 297 },
    ]);
    toast.success(`[Test Harness] Injected ${faultType} into ${selectedService}!`);
  };

  const handleResetFault = () => {
    setIsFaultActive(false);
    setCurrentLatency(12);
    setFaultTraceData([
      { time: '12:00', latency: 12 },
      { time: '12:01', latency: 14 },
      { time: '12:02', latency: 11 },
      { time: '12:03', latency: 15 },
      { time: '12:04', latency: 13 },
      { time: '12:05', latency: 12 },
    ]);
    toast.info('[Test Harness] Reset fault injection.');
  };

  const handleTriggerSpike = () => {
    setIsSpikeActive(true);
    setActiveErrorsCount(14);
    setBaselineData(prev => [
      ...prev.slice(1),
      { time: '10:30', load: baselineLoadRate, spike: 450 },
      { time: '10:35', load: baselineLoadRate, spike: 520 },
      { time: '10:40', load: baselineLoadRate, spike: 480 },
    ]);
    toast.success(`[Test Harness] Triggered load spike.`);
    setTimeout(() => {
      setIsSpikeActive(false);
    }, 8000);
  };

  const handleContainerIncrement = () => {
    const newCount = containerCount + 1;
    setContainerCount(newCount);
    setGpuLoadData(prev => prev.map(d => ({ ...d, gpuMemoryUsage: Math.max(30, d.gpuMemoryUsage - 4) })));
    toast.success(`[Simulated VRAM Model] Rebalanced: ${newCount} active containers.`);
  };

  const handleContainerDecrement = () => {
    if (containerCount <= 1) return;
    const newCount = containerCount - 1;
    setContainerCount(newCount);
    setGpuLoadData(prev => prev.map(d => ({ ...d, gpuMemoryUsage: Math.min(98, d.gpuMemoryUsage + 6) })));
    toast.info(`[Simulated VRAM Model] Scaled down: ${newCount} active containers.`);
  };

  const handleContainerInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value, 10);
    if (!isNaN(val) && val > 0 && val <= 64) {
      setContainerCount(val);
    }
  };

  const isGpuHealthy = gpuLoadData[gpuLoadData.length - 1].gpuMemoryUsage < 80;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-8 max-w-7xl mx-auto w-full text-[#FFFFFF]">
      {/* SIMULATION BOUNDARY DISCLAIMER BANNER */}
      <div className="glass-panel p-4 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-xs text-[#FFFFFF] space-y-1.5 font-mono shadow-[var(--shadow-1)]">
        <div className="flex items-center gap-2 font-bold text-[#F59E0B] uppercase text-sm">
          <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
          <span>Simulation Mode & Governance Boundaries</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-[#FFFFFF]/90">
          <div>• <strong>Scope:</strong> Offline impact calculator & telemetry test harness only.</div>
          <div>• <strong>Output Labeling:</strong> All outputs are strictly <em>PROJECTED / FINANCIAL MODEL</em>.</div>
          <div>• <strong>Remediation:</strong> Does NOT execute production remediation or container mutation.</div>
          <div>• <strong>Authorization:</strong> Does NOT grant Shadow PASS authorization or approve RL decisions.</div>
        </div>
      </div>

      {/* SECTION 1: BUSINESS IMPACT SIMULATOR (INCIDENT-BACKED VS MANUAL ASSUMPTION) */}
      <div className="glass-panel p-6 rounded-3xl border border-[var(--cobalt)]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[var(--shadow-1)]">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--cobalt)]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[var(--cobalt)]" />
              <span>Business Impact Financial Simulator</span>
            </h2>
            <p className="text-xs text-[#FFFFFF]/80 font-mono mt-1">
              Calculate projected burn rate, manual loss, and Auto-SRE ROI using Business Impact Engine REST API.
            </p>
          </div>

          {/* Mode Selector Toggle */}
          <div className="flex items-center gap-2 bg-[#1E1E1E] p-1.5 rounded-2xl border border-[var(--cobalt)]/30">
            <button
              onClick={() => setSimulationMode('INCIDENT_BACKED')}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                simulationMode === 'INCIDENT_BACKED'
                  ? 'bg-[var(--cobalt)] text-[#000000] shadow-[var(--shadow-1)]'
                  : 'text-[#FFFFFF]/70 hover:text-[#FFFFFF]'
              }`}
            >
              Incident-Backed Mode
            </button>
            <button
              onClick={() => setSimulationMode('MANUAL_ASSUMPTION')}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                simulationMode === 'MANUAL_ASSUMPTION'
                  ? 'bg-[#F59E0B] text-[#000000] shadow-[var(--shadow-1)]'
                  : 'text-[#FFFFFF]/70 hover:text-[#FFFFFF]'
              }`}
            >
              Manual Assumption Mode
            </button>
          </div>
        </div>

        {/* INPUT FORM BASED ON MODE */}
        {simulationMode === 'INCIDENT_BACKED' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-mono text-[var(--cobalt)] font-bold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-[var(--cobalt)]" />
                SELECT LIVE INCIDENT FROM GATEWAY DATA
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40">
                [AUTHORITATIVE SOURCE]
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Target Incident</label>
                <select
                  value={selectedIncidentId}
                  onChange={(e) => setSelectedIncidentId(e.target.value)}
                  disabled={loadingIncidents}
                  className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                >
                  {liveIncidents.length === 0 && (
                    <option value="">{loadingIncidents ? 'Loading live incidents...' : 'No live incidents found'}</option>
                  )}
                  {liveIncidents.map((inc) => (
                    <option key={inc.id} value={inc.id}>
                      {inc.id} — {inc.targetService} ({inc.severity})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Custom Incident ID (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. api-gateway_12345678"
                  value={selectedIncidentId}
                  onChange={(e) => setSelectedIncidentId(e.target.value)}
                  className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                />
              </div>
            </div>

            {/* AUTHORITATIVE FIELD INSPECTION TABLE */}
            <div className="bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/20 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between border-b border-[var(--cobalt)]/20 pb-2">
                <span className="font-bold text-[#FFFFFF]">Required Field</span>
                <span className="font-bold text-[#FFFFFF]">Extracted Value</span>
                <span className="font-bold text-[#FFFFFF]">Field Provenance</span>
              </div>

              {/* Service Type */}
              <div className="flex items-center justify-between">
                <span className="text-[#FFFFFF]/70">service_type</span>
                <span className="font-bold text-[#FFFFFF]">{effectiveFields.service_type || '—'}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  effectiveFields.service_type
                    ? 'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/40'
                }`}>
                  {effectiveFields.service_type ? '[AUTHORITATIVE]' : '[UNAVAILABLE]'}
                </span>
              </div>

              {/* Fault Type */}
              <div className="flex items-center justify-between">
                <span className="text-[#FFFFFF]/70">fault_type</span>
                <span className="font-bold text-[#FFFFFF]">{effectiveFields.fault_type || '—'}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  effectiveFields.fault_type
                    ? 'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/40'
                }`}>
                  {effectiveFields.fault_type ? '[AUTHORITATIVE]' : '[UNAVAILABLE]'}
                </span>
              </div>

              {/* Severity */}
              <div className="flex items-center justify-between">
                <span className="text-[#FFFFFF]/70">severity</span>
                <span className="font-bold text-[#FFFFFF]">{effectiveFields.severity || '—'}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  effectiveFields.severity
                    ? 'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/40'
                }`}>
                  {effectiveFields.severity ? '[AUTHORITATIVE]' : '[UNAVAILABLE]'}
                </span>
              </div>

              {/* Degraded Count */}
              <div className="flex items-center justify-between">
                <span className="text-[#FFFFFF]/70">degraded_count</span>
                <span className="font-bold text-[#FFFFFF]">
                  {effectiveFields.degraded_count !== null ? effectiveFields.degraded_count : '—'}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  effectiveFields.degraded_count !== null
                    ? 'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/40'
                }`}>
                  {effectiveFields.degraded_count !== null ? '[AUTHORITATIVE]' : '[UNAVAILABLE]'}
                </span>
              </div>

              {/* Start UTC */}
              <div className="flex items-center justify-between">
                <span className="text-[#FFFFFF]/70">incident_start_utc</span>
                <span className="font-bold text-[#FFFFFF]">{effectiveFields.incident_start_utc || '—'}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                  effectiveFields.incident_start_utc
                    ? 'bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/40'
                    : 'bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444]/40'
                }`}>
                  {effectiveFields.incident_start_utc ? '[AUTHORITATIVE]' : '[UNAVAILABLE]'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          /* MANUAL ASSUMPTION FORM */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#F59E0B] font-bold flex items-center gap-1.5">
                <Info className="w-4 h-4 text-[#F59E0B]" />
                WHAT-IF HYPOTHETICAL SIMULATION INPUTS
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/40">
                [USER ASSUMPTION]
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Service Type</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <select
                  value={manualServiceType}
                  onChange={(e) => setManualServiceType(e.target.value)}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                >
                  <option value="API_GATEWAY">API_GATEWAY</option>
                  <option value="AUTH_SERVICE">AUTH_SERVICE</option>
                  <option value="INFERENCE_WORKER">INFERENCE_WORKER</option>
                  <option value="VECTOR_DB">VECTOR_DB</option>
                  <option value="DATABASE">DATABASE</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Fault Type</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <select
                  value={manualFaultType}
                  onChange={(e) => setManualFaultType(e.target.value)}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                >
                  <option value="latency_spike">latency_spike</option>
                  <option value="packet_loss">packet_loss</option>
                  <option value="cpu_throttling">cpu_throttling</option>
                  <option value="connection_timeout">connection_timeout</option>
                  <option value="vram_exhaustion">vram_exhaustion</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Severity</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <select
                  value={manualSeverity}
                  onChange={(e) => setManualSeverity(e.target.value)}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Degraded Count</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={manualDegradedCount}
                  onChange={(e) => setManualDegradedCount(parseInt(e.target.value, 10))}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Incident Start (UTC)</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <input
                  type="datetime-local"
                  value={manualIncidentStartUtc}
                  onChange={(e) => setManualIncidentStartUtc(e.target.value)}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Elapsed Minutes</label>
                  <span className="text-[9px] font-mono text-[#F59E0B]">[USER ASSUMPTION]</span>
                </div>
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={manualElapsedMinutes}
                  onChange={(e) => setManualElapsedMinutes(parseInt(e.target.value, 10))}
                  className="w-full bg-[#090909] border border-[#F59E0B]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* FAIL-CLOSED MISSING FIELDS ALERT */}
        {!isCalculationValid && (
          <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs font-mono text-[#EF4444] space-y-1">
            <div className="flex items-center gap-1.5 font-bold uppercase">
              <AlertTriangle className="w-4 h-4 text-[#EF4444]" />
              <span>Calculation Fail-Closed — Required Fields Missing</span>
            </div>
            <p>
              Missing required fields: <strong>{missingRequiredFields.join(', ')}</strong>.
              Calculation is blocked because no synthetic fallback defaults are permitted.
            </p>
          </div>
        )}

        {/* ERROR DISPLAY */}
        {impactError && (
          <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs font-mono text-[#EF4444]">
            <span className="font-bold">Error:</span> {impactError}
          </div>
        )}

        {/* ACTION BUTTON */}
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs font-mono text-[#FFFFFF]/60">
            Endpoint: <code className="text-[var(--cobalt)]">POST /api/incidents/:id/calculate-impact</code>
          </span>
          <button
            onClick={handleCalculateImpact}
            disabled={!isCalculationValid || loadingImpact}
            className={`px-5 py-2.5 rounded-xl font-bold text-xs font-mono transition-all flex items-center gap-2 ${
              isCalculationValid && !loadingImpact
                ? 'bg-[var(--cobalt)] text-[#000000] hover:bg-[#FFFFFF] shadow-[var(--shadow-1)] cursor-pointer'
                : 'bg-[#1E1E1E] text-[#FFFFFF]/40 border border-[#FFFFFF]/10 cursor-not-allowed'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>{loadingImpact ? 'Calculating Impact...' : 'Calculate Financial Impact'}</span>
          </button>
        </div>

        {/* CALCULATED FINANCIAL IMPACT OUTPUT */}
        {incidentImpact && (
          <div className="p-5 rounded-2xl bg-[#090909] border border-[#30D158]/40 space-y-4 shadow-[var(--shadow-1)]">
            <div className="flex items-center justify-between border-b border-[#30D158]/20 pb-3">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-[#30D158]" />
                <h3 className="text-xs font-mono font-bold uppercase text-[#FFFFFF]">
                  Business Impact Analysis — <span className="text-[#30D158]">[PROJECTED / FINANCIAL MODEL]</span>
                </h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border bg-[#30D158]/10 text-[#30D158] border-[#30D158]/40">
                Confidence: {incidentImpact.confidence?.score ? `${(incidentImpact.confidence.score * 100).toFixed(0)}%` : 'HIGH'}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 font-mono">
              <div className="bg-[#1E1E1E]/50 p-3 rounded-xl border border-[#FFFFFF]/10">
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase">Burn Rate / Min</p>
                <p className="text-base font-bold text-[#EF4444] mt-1">
                  {formatCurrency(incidentImpact.impact?.burn_rate_per_minute || incidentImpact.burn_rate_per_minute || 0)}/min
                </p>
                <span className="text-[9px] text-[#FFFFFF]/50 mt-1 block">[PROJECTED MODEL]</span>
              </div>

              <div className="bg-[#1E1E1E]/50 p-3 rounded-xl border border-[#FFFFFF]/10">
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase">Projected Savings</p>
                <p className="text-base font-bold text-[#30D158] mt-1">
                  {formatCurrency(incidentImpact.impact?.projected_savings_usd || 0)}
                </p>
                <span className="text-[9px] text-[#FFFFFF]/50 mt-1 block">[PROJECTED MODEL]</span>
              </div>

              <div className="bg-[#1E1E1E]/50 p-3 rounded-xl border border-[#FFFFFF]/10">
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase">Estimated Manual Loss</p>
                <p className="text-base font-bold text-[#EF4444] mt-1">
                  {formatCurrency(incidentImpact.impact?.estimated_manual_loss_usd || 0)}
                </p>
                <span className="text-[9px] text-[#FFFFFF]/50 mt-1 block">[PROJECTED MODEL]</span>
              </div>

              <div className="bg-[#1E1E1E]/50 p-3 rounded-xl border border-[#FFFFFF]/10">
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase">Auto-SRE ROI</p>
                <p className="text-base font-bold text-[#30D158] mt-1">
                  {getROI(
                    incidentImpact.impact?.estimated_manual_loss_usd || 0,
                    incidentImpact.impact?.auto_sre_loss_usd || 0
                  )}%
                </p>
                <span className="text-[9px] text-[#FFFFFF]/50 mt-1 block">[PROJECTED MODEL]</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: CONTAINER-WISE GPU HEALTH & TELEMETRY [SIMULATED VRAM MODEL] */}
      <div className="glass-panel p-6 rounded-3xl border border-[var(--cobalt)]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[var(--shadow-1)]">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--cobalt)]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[var(--cobalt)]" />
              <span>Container-Wise GPU Health & Telemetry</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/30">
                [SIMULATED VRAM MODEL]
              </span>
            </h2>
            <p className="text-xs text-[#FFFFFF]/80 font-mono mt-1">
              Simulated VRAM & GPU compute utilization model across container replicas.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-3 py-1 rounded-full text-xs font-mono font-bold uppercase border flex items-center gap-1.5 ${
              isGpuHealthy ? 'bg-[#1E1E1E] text-[#30D158] border-[#30D158]' : 'bg-[#1E1E1E] text-[#EF4444] border-[#EF4444] animate-pulse'
            }`}>
              {isGpuHealthy ? <CheckCircle2 className="w-3.5 h-3.5 text-[#30D158]" /> : <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444]" />}
              {isGpuHealthy ? 'Healthy Model' : 'Unhealthy / Overloaded'}
            </span>
          </div>
        </div>

        {/* Container Scaling Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 glass-panel p-4 rounded-2xl border border-[var(--cobalt)]/30 bg-[#090909]/80">
          <div>
            <span className="text-xs font-mono text-[#FFFFFF] uppercase font-bold">Simulated Active Container Replicas</span>
            <p className="text-xs text-[#FFFFFF]/70 mt-0.5">Scale container pods to model GPU memory rebalancing.</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleContainerDecrement}
              disabled={containerCount <= 1}
              className="w-9 h-9 rounded-xl glass-button bg-[var(--cobalt)] text-[#000000] border border-[var(--cobalt)] flex items-center justify-center transition-all disabled:opacity-40 hover:bg-[#FFFFFF]"
              title="Decrement Containers"
            >
              <Minus className="w-4 h-4 text-[#000000]" />
            </button>
            <input
              type="number"
              min="1"
              max="64"
              value={containerCount}
              onChange={handleContainerInputChange}
              className="w-16 bg-[#090909] border border-[var(--cobalt)]/60 rounded-xl px-2 py-1.5 text-center text-sm font-bold text-[#FFFFFF] font-mono outline-none shadow-[var(--shadow-1)]"
            />
            <button
              onClick={handleContainerIncrement}
              className="w-9 h-9 rounded-xl glass-button bg-[var(--cobalt)] text-[#000000] border border-[var(--cobalt)] flex items-center justify-center transition-all shadow-sm hover:bg-[#FFFFFF]"
              title="Increment Containers"
            >
              <Plus className="w-4 h-4 text-[#000000]" />
            </button>
          </div>
        </div>

        {/* Live Graph with Safe Line */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-[#FFFFFF]">
            <span>Container GPU VRAM Utilization (%) — <strong className="text-[#FFFFFF]">Safe Threshold Line: 80%</strong></span>
            <span className="text-[var(--cobalt)]">[SIMULATED TELEMETRY]</span>
          </div>
          <div className="h-64 w-full bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={gpuLoadData}>
                <defs>
                  <linearGradient id="gpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isGpuHealthy ? '#30D158' : '#EF4444'} stopOpacity={0.6}/>
                    <stop offset="95%" stopColor={isGpuHealthy ? '#30D158' : '#EF4444'} stopOpacity={0.05}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="time" stroke="#FFFFFF" fontSize={10} />
                <YAxis stroke="#FFFFFF" fontSize={10} domain={[0, 100]} />
                <Tooltip contentStyle={{ background: '#090909', borderColor: 'rgba(255,255,255,0.4)', borderRadius: '12px', fontSize: '12px', color: '#FFFFFF' }} labelStyle={{ color: '#FFFFFF', fontWeight: 700 }} itemStyle={{ color: '#FFFFFF' }} />
                <Area type="monotone" dataKey="gpuMemoryUsage" stroke={isGpuHealthy ? '#30D158' : '#EF4444'} strokeWidth={2.5} fillOpacity={1} fill="url(#gpuGrad)" name="GPU VRAM %" />
                <Area type="monotone" dataKey="safeThreshold" stroke="#FF9F0A" strokeWidth={1.5} strokeDasharray="4 4" fill="none" name="Safe Limit (80%)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* AI Recommendations */}
        <div className="glass-panel p-4 rounded-2xl border border-[var(--cobalt)]/30 bg-[#090909]/80 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#FFFFFF] font-mono uppercase tracking-wider">
            <Zap className="w-4 h-4 text-[var(--cobalt)]" />
            <span>AI SRE Remediation & Recommendations (Simulated Model)</span>
          </div>
          {isGpuHealthy ? (
            <p className="text-xs text-[#FFFFFF]/80 leading-relaxed font-sans">
              All container GPU memory allocations are operating comfortably below the 80% safety threshold. No scaling intervention required.
            </p>
          ) : (
            <div className="space-y-1.5 text-xs text-[#FFFFFF] font-sans">
              <p className="text-[#EF4444] font-medium">⚠️ GPU VRAM saturation detected (&gt;80% safe threshold on current replicas).</p>
              <div className="bg-[#090909] p-2.5 rounded-xl border border-[var(--cobalt)]/30 font-mono text-[11px] text-[#FFFFFF] space-y-1">
                <div>1. Recommended: Increment container replicas to at least <strong className="text-[var(--cobalt)]">{containerCount + 2}</strong> pods.</div>
                <div>2. Action: Run `kubectl scale deployment ml-inference --replicas={containerCount + 2}`.</div>
                <div>3. Alternative: Flush model KV caches or enable FP8 quantization to reduce VRAM footprint by 35%.</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3: SERVICE-WISE DOCKER GPU CONSUMPTION GRAPH */}
      <div className="glass-panel p-6 rounded-3xl border border-[var(--cobalt)]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[var(--shadow-1)]">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--cobalt)]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Server className="w-5 h-5 text-[var(--cobalt)]" />
              <span>Service-Wise Docker GPU Consumption</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/30">
                [SIMULATED VRAM MODEL]
              </span>
            </h2>
            <p className="text-xs text-[#FFFFFF]/80 font-mono mt-1">Comparing VRAM usage (GB) against allocated limits across Docker microservices.</p>
          </div>
        </div>

        <div className="h-64 w-full bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dockerServiceGpuData} layout="vertical" margin={{ top: 8, right: 24, left: 24, bottom: 12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis type="number" stroke="#FFFFFF" tick={{ fill: '#FFFFFF', fontSize: 10 }} fontSize={10} domain={[0, 28]} />
              <YAxis dataKey="service" type="category" stroke="#FFFFFF" tick={{ fill: '#FFFFFF', fontSize: 10 }} tickMargin={8} fontSize={10} width={150} />
              <Tooltip contentStyle={{ background: '#090909', borderColor: 'rgba(255,255,255,0.4)', borderRadius: '12px', fontSize: '12px', color: '#FFFFFF' }} labelStyle={{ color: '#FFFFFF', fontWeight: 700 }} itemStyle={{ color: '#FFFFFF' }} />
              <Legend wrapperStyle={{ fontSize: '11px' }} formatter={(value) => <span style={{ color: '#FFFFFF' }}>{value}</span>} />
              <Bar dataKey="vramUsage" fill="#FF9F0A" name="Current VRAM (GB)" radius={[0, 4, 4, 0]} />
              <Bar dataKey="limit" fill="#30D158" name="Allocated Limit (GB)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* SECTION 4: MICROSERVICES FAULT INJECTION SIMULATOR [TEST HARNESS] */}
      <div className="glass-panel p-6 rounded-3xl border border-[var(--cobalt)]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[var(--shadow-1)]">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--cobalt)]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Zap className="w-5 h-5 text-[var(--cobalt)]" />
              <span>Microservices Fault Injection Test Harness</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/30">
                [TEST HARNESS]
              </span>
            </h2>
            <p className="text-xs text-[#FFFFFF]/80 font-mono mt-1">Simulate network latency, packet loss, and CPU throttling in test harness environment.</p>
          </div>
          <button
            onClick={handleResetFault}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl glass-button text-xs text-[#FFFFFF] border border-[var(--cobalt)]/40 transition-colors hover:bg-[#1E1E1E]/20 cursor-pointer"
            title="Reset Simulator"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#FFFFFF]" />
            <span>Reset</span>
          </button>
        </div>

        {/* Visual Microservice Topology Graph */}
        <div className="relative py-8 px-4 flex items-center justify-center bg-[#090909] rounded-2xl border border-[var(--cobalt)]/30 shadow-inner">
          <div className="flex items-center justify-between w-full max-w-2xl relative">
            {/* Gateway Node */}
            <div className={`glass-panel p-4 rounded-2xl flex flex-col items-center gap-2 z-10 border ${
              isFaultActive && selectedService === 'Gateway' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[var(--cobalt)]/40'
            }`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 ${
                isFaultActive && selectedService === 'Gateway' ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444] animate-bounce' : 'border-[#30D158] bg-[#1E1E1E] text-[#30D158]'
              }`}>
                <Globe className="w-6 h-6" />
              </div>
              <span className="text-xs font-mono font-bold text-[#FFFFFF]">API Gateway</span>
            </div>

            {/* Auth Service Node */}
            <div className={`glass-panel p-4 rounded-2xl flex flex-col items-center gap-2 z-10 border ${
              isFaultActive && selectedService === 'Auth Service' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[var(--cobalt)]/40'
            }`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 ${
                isFaultActive && selectedService === 'Auth Service' ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444] animate-bounce' : 'border-[#30D158] bg-[#1E1E1E] text-[#30D158]'
              }`}>
                <ShieldAlert className="w-6 h-6" />
              </div>
              <span className="text-xs font-mono font-bold text-[#FFFFFF]">Auth Service</span>
            </div>

            {/* Inference Worker Node */}
            <div className={`glass-panel p-4 rounded-2xl flex flex-col items-center gap-2 z-10 border ${
              isFaultActive && selectedService === 'Inference Worker' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[var(--cobalt)]/40'
            }`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 ${
                isFaultActive && selectedService === 'Inference Worker' ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444] animate-bounce' : 'border-[#30D158] bg-[#1E1E1E] text-[#30D158]'
              }`}>
                <Cpu className="w-6 h-6" />
              </div>
              <span className="text-xs font-mono font-bold text-[#FFFFFF]">Inference Worker</span>
            </div>

            {/* Vector DB Node */}
            <div className={`glass-panel p-4 rounded-2xl flex flex-col items-center gap-2 z-10 border ${
              isFaultActive && selectedService === 'Vector DB' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[var(--cobalt)]/40'
            }`}>
              <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 ${
                isFaultActive && selectedService === 'Vector DB' ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444] animate-bounce' : 'border-[#30D158] bg-[#1E1E1E] text-[#30D158]'
              }`}>
                <Database className="w-6 h-6" />
              </div>
              <span className="text-xs font-mono font-bold text-[#FFFFFF]">Vector DB</span>
            </div>
          </div>
        </div>

        {/* Controls for Fault Injection */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Target Microservice</label>
            <select
              value={selectedService}
              onChange={(e) => setSelectedService(e.target.value)}
              className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            >
              <option value="Gateway">API Gateway</option>
              <option value="Auth Service">Auth Service</option>
              <option value="Inference Worker">Inference Worker</option>
              <option value="Vector DB">Vector DB</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Fault Type</label>
            <select
              value={faultType}
              onChange={(e) => setFaultType(e.target.value)}
              className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            >
              <option value="Latency Spike">Latency Spike (+300ms)</option>
              <option value="Packet Drop">Packet Loss (15%)</option>
              <option value="CPU Throttling">CPU Throttling (95%)</option>
              <option value="Connection Timeout">Connection Timeout</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-[#FFFFFF]/80 uppercase">Duration (min)</label>
            <input
              type="number"
              min="1"
              max="60"
              value={faultDurationMinutes}
              onChange={(e) => setFaultDurationMinutes(parseInt(e.target.value, 10))}
              className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            />
          </div>

          <div className="flex items-end">
            <button
              onClick={handleInjectChaos}
              className="w-full py-2.5 rounded-xl bg-[var(--cobalt)] text-[#000000] font-bold text-xs font-mono shadow-[var(--shadow-1)] hover:bg-[#FFFFFF] transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              <span>Simulate Fault</span>
            </button>
          </div>
        </div>

        {/* Live Trace Graph */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-[#FFFFFF]">
            <span>Telemetry Latency Trace (ms) — Current: <strong className={isFaultActive ? 'text-[#EF4444]' : 'text-[#30D158]'}>{currentLatency}ms</strong></span>
            <span className={isFaultActive ? 'text-[#EF4444] font-bold animate-pulse' : 'text-[#30D158]'}>
              {isFaultActive ? '⚠️ Fault Active' : 'Stable'}
            </span>
          </div>
          <div className="h-48 w-full bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={faultTraceData}>
                <defs>
                  <linearGradient id="latGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isFaultActive ? '#EF4444' : '#30D158'} stopOpacity={0.6}/>
                    <stop offset="95%" stopColor={isFaultActive ? '#EF4444' : '#30D158'} stopOpacity={0.05}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="time" stroke="#FFFFFF" fontSize={10} />
                <YAxis stroke="#FFFFFF" fontSize={10} />
                <Tooltip contentStyle={{ background: '#090909', borderColor: 'rgba(255,255,255,0.4)', borderRadius: '12px', fontSize: '12px', color: '#FFFFFF' }} labelStyle={{ color: '#FFFFFF', fontWeight: 700 }} itemStyle={{ color: '#FFFFFF' }} />
                <Area type="monotone" dataKey="latency" stroke={isFaultActive ? '#EF4444' : '#30D158'} strokeWidth={2.5} fillOpacity={1} fill="url(#latGrad)" name="Latency (ms)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* SECTION 5: TELEMETRY BASELINE & LOAD SPIKE SIMULATOR [TEST HARNESS] */}
      <div className="glass-panel p-6 rounded-3xl border border-[var(--cobalt)]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[var(--shadow-1)]">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--cobalt)]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Activity className="w-5 h-5 text-[var(--cobalt)]" />
              <span>Telemetry Baseline & Load Spike Test Harness</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border bg-[var(--cobalt)]/10 text-[var(--cobalt)] border-[var(--cobalt)]/30">
                [TEST HARNESS]
              </span>
            </h2>
            <p className="text-xs text-[#FFFFFF]/80 font-mono mt-1">Configure baseline request rates and trigger synthetic traffic spikes to test autoscaling thresholds.</p>
          </div>
          <button
            onClick={handleTriggerSpike}
            disabled={isSpikeActive}
            className="px-4 py-2 rounded-xl bg-[var(--cobalt)] hover:bg-[#FFFFFF] text-[#000000] font-bold text-xs font-mono shadow-[var(--shadow-1)] transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Zap className="w-4 h-4" />
            <span>{isSpikeActive ? 'Spike Active...' : 'Trigger Traffic Spike'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-mono text-[#FFFFFF]">Baseline Load Rate ({baselineLoadRate} req/s)</label>
              <input
                type="range"
                min="100"
                max="2000"
                step="50"
                value={baselineLoadRate}
                onChange={(e) => setBaselineLoadRate(Number(e.target.value))}
                className="w-full accent-[var(--cobalt)] cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-mono text-[#FFFFFF]">Chaos Frequency ({chaosFrequency}%)</label>
              <input
                type="range"
                min="1"
                max="50"
                value={chaosFrequency}
                onChange={(e) => setChaosFrequency(Number(e.target.value))}
                className="w-full accent-[var(--cobalt)] cursor-pointer"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-[#090909] border border-[var(--cobalt)]/30 font-mono text-xs space-y-1">
              <div className="flex justify-between text-[#FFFFFF]">
                <span>Active Spike Errors:</span>
                <span className="text-[#EF4444] font-bold">{activeErrorsCount} errors / min</span>
              </div>
              <div className="flex justify-between text-[#FFFFFF]">
                <span>Autoscaler Harness State:</span>
                <span className="text-[#30D158] font-bold">READY (HPA v2 Model)</span>
              </div>
            </div>
          </div>

          <div className="h-48 w-full bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={baselineData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="time" stroke="#FFFFFF" fontSize={10} />
                <YAxis stroke="#FFFFFF" fontSize={10} />
                <Tooltip contentStyle={{ background: '#090909', borderColor: 'rgba(255,255,255,0.4)', borderRadius: '12px', fontSize: '12px', color: '#FFFFFF' }} labelStyle={{ color: '#FFFFFF', fontWeight: 700 }} itemStyle={{ color: '#FFFFFF' }} />
                <Area type="monotone" dataKey="load" stroke="#30D158" fill="#30D158" fillOpacity={0.2} name="Base Load" />
                <Area type="monotone" dataKey="spike" stroke="#EF4444" fill="#EF4444" fillOpacity={0.3} name="Spike Anomaly" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
