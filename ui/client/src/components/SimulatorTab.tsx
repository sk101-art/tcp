import React, { useState, useMemo, useEffect } from 'react';
import { Activity, Zap, RefreshCw, AlertTriangle, CheckCircle2, ShieldAlert, Cpu, Globe, Server, Database, Plus, Minus, Terminal, HardDrive, TrendingUp, DollarSign } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, BarChart, Bar, Legend } from 'recharts';
import { toast } from 'sonner';
import {
  fetchBusinessProfile,
  calculateIncidentImpact,
  formatCurrency,
  getROI,
  type BusinessProfile,
  type IncidentImpact
} from '../services/businessImpactService';

export const SimulatorTab: React.FC = () => {
  // Business Profile State
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile | null>(null);
  const [incidentImpact, setIncidentImpact] = useState<IncidentImpact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);

  // Load business profile on mount
  useEffect(() => {
    const loadProfile = async () => {
      const profile = await fetchBusinessProfile();
      setBusinessProfile(profile);
    };
    loadProfile();
  }, []);

  // Fault Injection State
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

  // Service-wise Docker GPU Consumption Data
  const dockerServiceGpuData = [
    { service: 'api-gateway', vramUsage: 14.2, limit: 16.0 },
    { service: 'auth-service', vramUsage: 8.5, limit: 12.0 },
    { service: 'ml-inference-worker', vramUsage: 22.4, limit: 24.0 },
    { service: 'vector-db-pod', vramUsage: 18.1, limit: 20.0 },
    { service: 'redis-cache', vramUsage: 4.2, limit: 8.0 },
  ];

  // Simulated telemetry data for fault injection graph
  const [faultTraceData, setFaultTraceData] = useState([
    { time: '12:00', latency: 12 },
    { time: '12:01', latency: 14 },
    { time: '12:02', latency: 11 },
    { time: '12:03', latency: 15 },
    { time: '12:04', latency: 13 },
    { time: '12:05', latency: 12 },
  ]);

  // Simulated telemetry data for baseline simulator graph
  const [baselineData, setBaselineData] = useState([
    { time: '10:00', load: 680, spike: 0 },
    { time: '10:05', load: 710, spike: 0 },
    { time: '10:10', load: 690, spike: 0 },
    { time: '10:15', load: 670, spike: 0 },
    { time: '10:20', load: 695, spike: 0 },
    { time: '10:25', load: 685, spike: 0 },
  ]);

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
    toast.success(`Injected ${faultType} into ${selectedService}! Latency surged to 297ms.`);

    // Calculate business impact
    setLoadingImpact(true);
    const impact = await calculateIncidentImpact({
      incident_id: `sim_${Date.now()}`,
      correlation_id: `corr_${Date.now()}`,
      fault_type: faultType.toLowerCase().replace(' ', '_'),
      severity: 'HIGH',
      service_type: selectedService === 'Gateway' ? 'API_GATEWAY' : selectedService.toUpperCase(),
      degraded_count: 2,
      total_count: 6,
      incident_start_utc: new Date().toISOString(),
      auto_sre_elapsed_minutes: 3,
      incident_context: {
        simulated: true,
        fault_type: faultType,
        latency_ms: 297,
        duration_minutes: faultDurationMinutes,
      }
    });
    setIncidentImpact(impact);
    setLoadingImpact(false);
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
    toast.info('Fault injection reset to healthy baseline.');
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
    toast.success(`Triggered load spike (Baseline: ${baselineLoadRate}, Chaos Frequency: ${chaosFrequency})!`);
    setTimeout(() => {
      setIsSpikeActive(false);
    }, 8000);
  };

  const handleContainerIncrement = () => {
    const newCount = containerCount + 1;
    setContainerCount(newCount);
    setGpuLoadData(prev => prev.map(d => ({ ...d, gpuMemoryUsage: Math.max(30, d.gpuMemoryUsage - 4) })));
    toast.success(`Scaled out: Active containers increased to ${newCount}. GPU load rebalanced.`);
  };

  const handleContainerDecrement = () => {
    if (containerCount <= 1) return;
    const newCount = containerCount - 1;
    setContainerCount(newCount);
    setGpuLoadData(prev => prev.map(d => ({ ...d, gpuMemoryUsage: Math.min(98, d.gpuMemoryUsage + 6) })));
    toast.info(`Scaled in: Active containers decreased to ${newCount}. GPU load concentrated.`);
  };

  const handleContainerInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseInt(e.target.value, 10);
    if (!isNaN(val) && val > 0 && val <= 64) {
      setContainerCount(val);
      toast.success(`Container count manually updated to ${val}`);
    }
  };

  const isGpuHealthy = gpuLoadData[gpuLoadData.length - 1].gpuMemoryUsage < 80;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-8 max-w-7xl mx-auto w-full text-[#FFFFFF]">
      {/* SECTION 1: CONTAINER-WISE GPU HEALTH & REMEDIES */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[0_0_25px_rgba(0,229,255,0.15)]">
        <div className="flex items-center justify-between pb-4 border-b border-[#00E5FF]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[#FFFFFF]" />
              <span>Container-Wise GPU Health & Telemetry</span>
            </h2>
            <p className="text-xs text-[#FFFFFF] font-mono mt-1">Live VRAM & GPU compute utilization across active inference containers with safe threshold limits.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-3 py-1 rounded-full text-xs font-mono font-bold uppercase border flex items-center gap-1.5 ${
              isGpuHealthy ? 'bg-[#1E1E1E] text-[#30D158] border-[#30D158]' : 'bg-[#1E1E1E] text-[#EF4444] border-[#EF4444] animate-pulse'
            }`}>
              {isGpuHealthy ? <CheckCircle2 className="w-3.5 h-3.5 text-[#30D158]" /> : <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444]" />}
              {isGpuHealthy ? 'Healthy' : 'Unhealthy / Overloaded'}
            </span>
          </div>
        </div>

        {/* Container Count Increment/Decrement Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 glass-panel p-4 rounded-2xl border border-[#00E5FF]/30 bg-[#090909]/80">
          <div>
            <span className="text-xs font-mono text-[#FFFFFF] uppercase font-bold">Active Container Replicas</span>
            <p className="text-xs text-[#FFFFFF] mt-0.5">Scale container pods to rebalance GPU memory allocation.</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleContainerDecrement}
              disabled={containerCount <= 1}
              className="w-9 h-9 rounded-xl glass-button bg-[#00E5FF] text-[#000000] border border-[#00E5FF] flex items-center justify-center transition-all disabled:opacity-40 hover:bg-[#FFFFFF]"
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
              className="w-16 bg-[#090909] border border-[#00E5FF]/60 rounded-xl px-2 py-1.5 text-center text-sm font-bold text-[#FFFFFF] font-mono outline-none shadow-[0_0_10px_rgba(255,255,255,0.2)]"
            />
            <button
              onClick={handleContainerIncrement}
              className="w-9 h-9 rounded-xl glass-button bg-[#00E5FF] text-[#000000] border border-[#00E5FF] flex items-center justify-center transition-all shadow-sm hover:bg-[#FFFFFF]"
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
            <span className="text-[#FFFFFF]">Real-time Stream</span>
          </div>
          <div className="h-64 w-full bg-[#090909] p-4 rounded-2xl border border-[#00E5FF]/30">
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

        {/* Automated Remedies & Suggestions */}
        <div className="glass-panel p-4 rounded-2xl border border-[#00E5FF]/30 bg-[#090909]/80 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#FFFFFF] font-mono uppercase tracking-wider">
            <Zap className="w-4 h-4 text-[#FFFFFF]" />
            <span>AI SRE Remediation & Recommendations</span>
          </div>
          {isGpuHealthy ? (
            <p className="text-xs text-[#FFFFFF] leading-relaxed font-sans">
              All container GPU memory allocations are operating comfortably below the 80% safety threshold. No immediate scaling intervention required.
            </p>
          ) : (
            <div className="space-y-1.5 text-xs text-[#FFFFFF] font-sans">
              <p className="text-[#FFFFFF] font-medium">⚠️ GPU VRAM saturation detected (&gt;80% safe threshold on current replicas).</p>
              <div className="bg-[#090909] p-2.5 rounded-xl border border-[#00E5FF]/30 font-mono text-[11px] text-[#FFFFFF] space-y-1">
                <div>1. Recommended: Increment container replicas to at least <strong className="text-[#FFFFFF]">{containerCount + 2}</strong> pods.</div>
                <div>2. Action: Run `kubectl scale deployment ml-inference --replicas={containerCount + 2}`.</div>
                <div>3. Alternative: Flush model KV caches or enable FP8 quantization to reduce VRAM footprint by 35%.</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: SERVICE-WISE DOCKER GPU CONSUMPTION GRAPH */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[0_0_25px_rgba(0,229,255,0.15)]">
        <div className="flex items-center justify-between pb-4 border-b border-[#00E5FF]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Server className="w-5 h-5 text-[#FFFFFF]" />
              <span>Service-Wise Docker GPU Consumption</span>
            </h2>
            <p className="text-xs text-[#FFFFFF] font-mono mt-1">Comparing VRAM usage (GB) against allocated limits across Docker microservices.</p>
          </div>
        </div>

        <div className="h-64 w-full bg-[#090909] p-4 rounded-2xl border border-[#00E5FF]/30">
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

      {/* SECTION 3: MICROSERVICES FAULT INJECTION SIMULATOR */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[0_0_25px_rgba(0,229,255,0.15)]">
        <div className="flex items-center justify-between pb-4 border-b border-[#00E5FF]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Zap className="w-5 h-5 text-[#FFFFFF]" />
              <span>Microservices Fault Injection Simulator</span>
            </h2>
            <p className="text-xs text-[#FFFFFF] font-mono mt-1">Simulate network partitions, latency spikes, and container failures across service meshes.</p>
          </div>
          <button
            onClick={handleResetFault}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl glass-button text-xs text-[#FFFFFF] border border-[#00E5FF]/40 transition-colors hover:bg-[#1E1E1E]/20"
            title="Reset Simulator"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#FFFFFF]" />
            <span>Reset</span>
          </button>
        </div>

        {/* Visual Microservice Topology Graph */}
        <div className="relative py-8 px-4 flex items-center justify-center bg-[#090909] rounded-2xl border border-[#00E5FF]/30 shadow-inner">
          <div className="flex items-center justify-between w-full max-w-2xl relative">
            {/* Gateway Node */}
            <div className={`glass-panel p-4 rounded-2xl flex flex-col items-center gap-2 z-10 border ${
              isFaultActive && selectedService === 'Gateway' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[#00E5FF]/40'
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
              isFaultActive && selectedService === 'Auth Service' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[#00E5FF]/40'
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
              isFaultActive && selectedService === 'Inference Worker' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[#00E5FF]/40'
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
              isFaultActive && selectedService === 'Vector DB' ? 'border-[#EF4444] bg-[#EF4444]/25' : 'border-[#00E5FF]/40'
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
            <label className="text-xs font-mono text-[#FFFFFF] uppercase">Target Microservice</label>
            <select
              value={selectedService}
              onChange={(e) => setSelectedService(e.target.value)}
              className="w-full bg-[#090909] border border-[#00E5FF]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            >
              <option value="Gateway">API Gateway</option>
              <option value="Auth Service">Auth Service</option>
              <option value="Inference Worker">Inference Worker</option>
              <option value="Vector DB">Vector DB</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-[#FFFFFF] uppercase">Fault Type</label>
            <select
              value={faultType}
              onChange={(e) => setFaultType(e.target.value)}
              className="w-full bg-[#090909] border border-[#00E5FF]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            >
              <option value="Latency Spike">Latency Spike (+300ms)</option>
              <option value="Packet Drop">Packet Loss (15%)</option>
              <option value="CPU Throttling">CPU Throttling (95%)</option>
              <option value="Connection Timeout">Connection Timeout</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-mono text-[#FFFFFF] uppercase">Duration (min)</label>
            <input
              type="number"
              min="1"
              max="60"
              value={faultDurationMinutes}
              onChange={(e) => setFaultDurationMinutes(parseInt(e.target.value, 10))}
              className="w-full bg-[#090909] border border-[#00E5FF]/40 rounded-xl px-3 py-2 text-xs font-mono text-[#FFFFFF] outline-none"
            />
          </div>

          <div className="flex items-end">
            <button
              onClick={handleInjectChaos}
              className="w-full py-2.5 rounded-xl bg-[#00E5FF] text-[#000000] font-bold text-xs font-mono shadow-[0_0_20px_rgba(0,229,255,0.5)] hover:bg-[#FFFFFF] transition-all flex items-center justify-center gap-2"
            >
              <Zap className="w-4 h-4" />
              <span>Inject Fault Chaos</span>
            </button>
          </div>
        </div>

        {/* Live Trace Graph */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-[#FFFFFF]">
            <span>Telemetry Latency Trace (ms) — Current: <strong className={isFaultActive ? 'text-[#FFFFFF]' : 'text-[#FFFFFF]'}>{currentLatency}ms</strong></span>
            <span className={isFaultActive ? 'text-[#FFFFFF] font-bold animate-pulse' : 'text-[#FFFFFF]'}>
              {isFaultActive ? '⚠️ Fault Active' : 'Stable'}
            </span>
          </div>
          <div className="h-48 w-full bg-[#090909] p-4 rounded-2xl border border-[#00E5FF]/30">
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

        {/* Business Impact Analysis */}
        {incidentImpact && (
          <div className="p-4 rounded-2xl bg-[#1E1E1E]/30 border border-[#00E5FF]/20 space-y-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#22C55E]" />
              <h3 className="text-xs font-mono font-bold uppercase text-[#FFFFFF]">Business Impact Analysis</h3>
              {loadingImpact && <span className="text-[10px] text-[#FFFFFF]/50">Calculating...</span>}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Burn Rate</p>
                <p className="text-sm font-bold text-[#EF4444] font-mono mt-1">
                  {formatCurrency(incidentImpact.impact.burn_rate_per_minute)}/min
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Projected Savings</p>
                <p className="text-sm font-bold text-[#22C55E] font-mono mt-1">
                  {formatCurrency(incidentImpact.impact.projected_savings_usd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Manual Loss</p>
                <p className="text-sm font-bold text-[#EF4444] font-mono mt-1">
                  {formatCurrency(incidentImpact.impact.estimated_manual_loss_usd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">ROI</p>
                <p className="text-sm font-bold text-[#22C55E] font-mono mt-1">
                  {getROI(incidentImpact.impact.estimated_manual_loss_usd, incidentImpact.impact.auto_sre_loss_usd)}%
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 4: TELEMETRY BASELINE & LOAD SPIKE SIMULATOR */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 space-y-6 relative overflow-hidden bg-[#090909]/90 shadow-[0_0_25px_rgba(0,229,255,0.15)]">
        <div className="flex items-center justify-between pb-4 border-b border-[#00E5FF]/20">
          <div>
            <h2 className="text-lg font-bold text-[#FFFFFF] flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#FFFFFF]" />
              <span>Telemetry Baseline & Load Spike Simulator</span>
            </h2>
            <p className="text-xs text-[#FFFFFF] font-mono mt-1">Configure baseline request rates and trigger traffic spikes to test autoscaling limits.</p>
          </div>
          <button
            onClick={handleTriggerSpike}
            disabled={isSpikeActive}
            className="px-4 py-2 rounded-xl bg-[#00E5FF] hover:bg-[#FFFFFF] text-[#000000] font-bold text-xs font-mono shadow-[0_0_20px_rgba(0,229,255,0.5)] transition-all flex items-center gap-2"
          >
            <Zap className="w-4 h-4" />
            <span>{isSpikeActive ? 'Spike Active...' : 'Trigger Spike'}</span>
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
                className="w-full accent-[#00E5FF] cursor-pointer"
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
                className="w-full accent-[#00E5FF] cursor-pointer"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 font-mono text-xs space-y-1">
              <div className="flex justify-between text-[#FFFFFF]">
                <span>Active Spike Errors:</span>
                <span className="text-[#FFFFFF] font-bold">{activeErrorsCount} errors / min</span>
              </div>
              <div className="flex justify-between text-[#FFFFFF]">
                <span>Autoscaler State:</span>
                <span className="text-[#FFFFFF] font-bold">READY (HPA v2)</span>
              </div>
            </div>
          </div>

          <div className="h-48 w-full bg-[#090909] p-4 rounded-2xl border border-[#00E5FF]/30">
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
