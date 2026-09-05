import React, { useState, useEffect } from 'react';
import {
  ShieldAlert, Activity, Server, Cpu, HardDrive, Wifi, AlertTriangle,
  CheckCircle, ArrowUpDown, Filter, Terminal, RefreshCw, X, Play, Zap, TrendingUp, DollarSign
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, LineChart, Line } from 'recharts';
import { toast } from 'sonner';
import { containersList, appPerformanceMetrics, initialAlerts } from '../data/mockData';
import {
  fetchIncidentImpact,
  formatCurrency,
  getConfidenceBadgeColor,
  getROI,
  type IncidentImpact
} from '../services/businessImpactService';

export function TopologyDashboard() {
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [alertSort, setAlertSort] = useState<'severity' | 'time'>('severity');
  const [selectedContainer, setSelectedContainer] = useState<any | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<any | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [incidentImpacts, setIncidentImpacts] = useState<Record<string, IncidentImpact | null>>({});
  const [loadingImpacts, setLoadingImpacts] = useState<Set<string>>(new Set());

  // Load impact data for incidents
  useEffect(() => {
    const loadImpacts = async () => {
      for (const alert of initialAlerts) {
        if (!incidentImpacts.hasOwnProperty(alert.id)) {
          setLoadingImpacts(prev => new Set(Array.from(prev).concat(alert.id)));
          const impact = await fetchIncidentImpact(alert.id);
          setIncidentImpacts(prev => ({ ...prev, [alert.id]: impact }));
          setLoadingImpacts(prev => {
            const next = new Set(prev);
            next.delete(alert.id);
            return next;
          });
        }
      }
    };
    loadImpacts();
  }, []);

  const filteredAlerts = initialAlerts
    .filter(alert => severityFilter === 'all' || alert.severity === severityFilter)
    .sort((a: any, b: any) => {
      if (alertSort === 'severity') {
        const rank: Record<string, number> = { critical: 3, warning: 2, info: 1 };
        return rank[b.severity] - rank[a.severity];
      }
      return b.id.localeCompare(a.id);
    });

  const topologyNodes = [
    { id: 'gateway', name: 'API Gateway', status: 'healthy', cpu: '42%', mem: '68%', latency: '12ms', errors: '0.01%', x: 100, y: 120 },
    { id: 'catalog', name: 'Catalog Service', status: 'healthy', cpu: '38%', mem: '52%', latency: '18ms', errors: '0.00%', x: 350, y: 60 },
    { id: 'cart', name: 'Cart Service', status: 'warning', cpu: '78%', mem: '84%', latency: '145ms', errors: '1.2%', x: 350, y: 180 },
    { id: 'redis', name: 'ara-redis Cache', status: 'critical', cpu: '96%', mem: '98%', latency: '420ms', errors: '4.8%', x: 600, y: 120 },
  ];

  return (
    <div className="space-y-6 pb-12 text-[#FFFFFF]">
      {/* Top Banner / Metrics Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">System Health</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">99.82%</span>
            <span className="text-xs text-[#FFFFFF] font-mono">Operational</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF] mt-1 font-mono">All ingress proxies stable</p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">Active Incidents</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40 animate-pulse">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">3 Active</span>
            <span className="text-xs text-[#FFFFFF] font-mono">P1 Critical</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF] mt-1 font-mono">ara-redis connection pool</p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">P99 Latency</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">42ms</span>
            <span className="text-xs text-[#FFFFFF] font-mono">-4ms vs baseline</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF] mt-1 font-mono">Optimized route delivery</p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">Request Rate</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">1,240</span>
            <span className="text-xs text-[#FFFFFF] font-mono">req/sec</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF] mt-1 font-mono">Peak traffic capacity</p>
        </div>
      </div>

      {/* Interactive Topology Service Mesh */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Live Service Mesh Topology</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Real-time dependency graph & telemetry nodes</p>
          </div>
          <button
            onClick={() => toast.success('Topology telemetry refreshed successfully')}
            className="px-3 py-1.5 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] text-xs font-mono font-bold border border-[#00E5FF]/40 flex items-center gap-2 shadow-[0_0_10px_rgba(255,255,255,0.2)] transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Topology</span>
          </button>
        </div>

        {/* SVG Topology Graph */}
        <div className="relative h-64 bg-[#090909]/80 rounded-2xl border border-[#00E5FF]/30 overflow-hidden flex items-center justify-center p-4">
          <svg className="absolute inset-0 w-full h-full">
            <line x1="140" y1="128" x2="350" y2="80" stroke="rgba(255,255,255,0.4)" strokeWidth="2" strokeDasharray="4 4" />
            <line x1="140" y1="128" x2="350" y2="180" stroke="rgba(255,255,255,0.6)" strokeWidth="2" />
            <line x1="390" y1="80" x2="600" y2="128" stroke="rgba(255,255,255,0.4)" strokeWidth="2" />
            <line x1="390" y1="180" x2="600" y2="128" stroke="rgba(255,255,255,0.6)" strokeWidth="2" />
          </svg>

          <div className="relative z-10 w-full max-w-2xl flex justify-between items-center px-8">
            {topologyNodes.map((node) => (
              <div
                key={node.id}
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
                className="relative group cursor-pointer"
              >
                <div className={`w-16 h-16 rounded-2xl flex flex-col items-center justify-center border transition-all shadow-[0_0_20px_rgba(0,229,255,0.2)] ${
                  node.status === 'critical'
                    ? 'bg-[#1E1E1E] border-[#EF4444] text-[#EF4444] shadow-[0_0_25px_rgba(239,68,68,0.5)] animate-pulse'
                    : node.status === 'warning'
                    ? 'bg-[#1E1E1E] border-[#F59E0B] text-[#F59E0B] shadow-[0_0_20px_rgba(245,158,11,0.4)]'
                    : 'bg-[#1E1E1E] border-[#22C55E] text-[#22C55E] shadow-[0_0_20px_rgba(34,197,94,0.4)]'
                }`}>
                  <Server className="w-6 h-6" />
                </div>
                <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold font-mono text-[#FFFFFF]">
                  {node.name}
                </div>

                {/* Hover Tooltip */}
                {hoveredNode === node.id && (
                  <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 w-48 p-3 rounded-2xl bg-[#090909] border border-[#00E5FF]/60 shadow-[0_0_25px_rgba(0,229,255,0.4)] text-[11px] font-mono space-y-1">
                    <p className="font-bold text-[#FFFFFF] border-b border-[#00E5FF]/30 pb-1">{node.name}</p>
                    <div className="flex justify-between text-[#FFFFFF]">
                      <span>CPU:</span>
                      <span className="font-bold text-[#FFFFFF]">{node.cpu}</span>
                    </div>
                    <div className="flex justify-between text-[#FFFFFF]">
                      <span>Memory:</span>
                      <span className="font-bold text-[#FFFFFF]">{node.mem}</span>
                    </div>
                    <div className="flex justify-between text-[#FFFFFF]">
                      <span>P99 Latency:</span>
                      <span className="font-bold text-[#FFFFFF]">{node.latency}</span>
                    </div>
                    <div className="flex justify-between text-[#FFFFFF]">
                      <span>Error Rate:</span>
                      <span className="font-bold text-[#FFFFFF]">{node.errors}</span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Container Health Table */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Container Fleet Health & Utilization</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Click any container row for deep telemetry inspection</p>
          </div>
          <span className="text-xs font-mono text-[#FFFFFF] bg-[#1E1E1E]/15 px-3 py-1 rounded-xl border border-[#00E5FF]/40">
            {containersList.length} Active Pods
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#00E5FF]/30 text-xs font-mono text-[#FFFFFF]">
                <th className="py-3 px-4">Container Name</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">CPU Usage</th>
                <th className="py-3 px-4">Memory</th>
                <th className="py-3 px-4">Restarts</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFFFFF]/15 text-xs font-mono">
              {containersList.map((c: any) => (
                <tr
                  key={c.id || c.name}
                  onClick={() => setSelectedContainer(c)}
                  className="hover:bg-[#1E1E1E]/10 cursor-pointer transition-colors group"
                >
                  <td className="py-3.5 px-4 font-bold text-[#FFFFFF] flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-[#FFFFFF]" />
                    {c.name}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      c.status.toLowerCase() === 'healthy' ? 'bg-[#1E1E1E] text-[#22C55E] border-[#22C55E]' : c.status.toLowerCase() === 'warning' ? 'bg-[#1E1E1E] text-[#F59E0B] border-[#F59E0B]' : 'bg-[#1E1E1E] text-[#EF4444] border-[#EF4444]'
                    }`}>
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-[#FFFFFF]">{c.cpu}</td>
                  <td className="py-3.5 px-4 text-[#FFFFFF]">{c.memory}</td>
                  <td className="py-3.5 px-4 text-[#FFFFFF]">{c.restarts || 0}</td>
                  <td className="py-3.5 px-4 text-right">
                    <span className="text-[#FFFFFF] group-hover:translate-x-1 transition-transform font-bold">Inspect →</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Logs, Events & Incident Intelligence */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between pb-3 border-b border-[#00E5FF]/30 gap-3">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Logs, Events & Incident Intelligence</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Filter alerts and click any event for AI problem diagnosis, reasoning, and verified solutions.</p>
          </div>

          <div className="flex items-center gap-3">
            {/* Severity Filter */}
            <div className="flex items-center gap-1.5 rounded-full border border-[#00E5FF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#090909]">
              <Filter className="w-3.5 h-3.5 text-[#090909]" />
              <span>Severity:</span>
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="cursor-pointer bg-[#FFFFFF] font-bold text-[#090909] outline-none"
              >
                <option value="all" className="bg-[#FFFFFF] text-[#090909]">All</option>
                <option value="critical" className="bg-[#FFFFFF] text-[#090909]">Critical</option>
                <option value="warning" className="bg-[#FFFFFF] text-[#090909]">Warning</option>
                <option value="info" className="bg-[#FFFFFF] text-[#090909]">Info</option>
              </select>
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-1.5 rounded-full border border-[#00E5FF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#090909]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#090909]" />
              <span>Sort:</span>
              <select
                value={alertSort}
                onChange={(e) => setAlertSort(e.target.value as any)}
                className="cursor-pointer bg-[#FFFFFF] font-bold text-[#090909] outline-none"
              >
                <option value="severity" className="bg-[#FFFFFF] text-[#090909]">Severity</option>
                <option value="time" className="bg-[#FFFFFF] text-[#090909]">Timestamp</option>
              </select>
            </div>
          </div>
        </div>

        {/* Alerts Feed List with Business Impact */}
        <div className="space-y-3">
          {filteredAlerts.map((alert: any) => {
            const impact = incidentImpacts[alert.id];
            const isLoadingImpact = loadingImpacts.has(alert.id);
            const roi = impact ? getROI(impact.impact.estimated_manual_loss_usd, impact.impact.auto_sre_loss_usd) : 0;

            return (
              <div
                key={alert.id}
                onClick={() => setSelectedIncident(alert)}
                className="p-4 rounded-2xl bg-[#090909]/80 border border-[#00E5FF]/30 hover:border-[#00E5FF] transition-all cursor-pointer flex flex-col gap-3 group shadow-[0_0_15px_rgba(0,229,255,0.1)]"
              >
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
                      alert.severity === 'critical'
                        ? 'bg-[#1E1E1E]/20 text-[#FFFFFF] border border-[#00E5FF]/40 animate-pulse'
                        : alert.severity === 'warning'
                        ? 'bg-[#00E5FF]/20 text-[#FFFFFF] border border-[#00E5FF]/40'
                        : 'bg-[#1E1E1E]/20 text-[#FFFFFF] border border-[#00E5FF]/40'
                    }`}>
                      <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-[#FFFFFF] font-mono group-hover:text-[#FFFFFF] transition-colors">{alert.title}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase border ${
                          alert.severity === 'critical' ? 'bg-[#1E1E1E]/20 text-[#FFFFFF] border-[#00E5FF]/40' : 'bg-[#1E1E1E]/20 text-[#FFFFFF] border-[#00E5FF]/40'
                        }`}>
                          {alert.severity}
                        </span>
                      </div>
                      <p className="text-xs text-[#FFFFFF] mt-0.5 font-mono">{alert.service} • {alert.timestamp}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end">
                    <span className="text-xs font-mono text-[#FFFFFF] bg-[#1E1E1E]/10 px-3 py-1 rounded-xl border border-[#00E5FF]/20">
                      Click for AI Problem Diagnosis →
                    </span>
                  </div>
                </div>

                {/* Business Impact Card */}
                {impact && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2 pt-2 border-t border-[#00E5FF]/20">
                    <div className="text-[10px]">
                      <span className="text-[#FFFFFF]/70 block uppercase font-mono">Burn Rate</span>
                      <span className="text-[#EF4444] font-bold font-mono">{formatCurrency(impact.impact.burn_rate_per_minute)}/min</span>
                    </div>
                    <div className="text-[10px]">
                      <span className="text-[#FFFFFF]/70 block uppercase font-mono">Projected Savings</span>
                      <span className="text-[#22C55E] font-bold font-mono">{formatCurrency(impact.impact.projected_savings_usd)}</span>
                    </div>
                    <div className="text-[10px]">
                      <span className="text-[#FFFFFF]/70 block uppercase font-mono">ROI</span>
                      <span className="text-[#22C55E] font-bold font-mono">{roi}%</span>
                    </div>
                    <div className="text-[10px]">
                      <span className={`text-block uppercase font-mono px-2 py-1 rounded border ${getConfidenceBadgeColor(impact.confidence.level)}`}>
                        {impact.confidence.level} ({Math.round(impact.confidence.score * 100)}%)
                      </span>
                    </div>
                  </div>
                )}

                {isLoadingImpact && (
                  <div className="text-[10px] text-[#FFFFFF]/50 font-mono">Loading financial metrics...</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Container Inspection Modal */}
      {selectedContainer && (
        <div className="fixed inset-0 z-50 bg-[#090909]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/60 w-full max-w-2xl space-y-4 bg-[#090909]/95 shadow-[0_0_50px_rgba(255,255,255,0.4)] text-[#FFFFFF]">
            <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
              <div className="flex items-center gap-3">
                <Cpu className="w-6 h-6 text-[#FFFFFF]" />
                <div>
                  <h3 className="text-base font-bold text-[#FFFFFF] font-mono">{selectedContainer.name}</h3>
                  <p className="text-xs text-[#FFFFFF] font-mono">Deep Container Telemetry Inspection</p>
                </div>
              </div>
              <button onClick={() => setSelectedContainer(null)} className="w-8 h-8 rounded-full bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 font-mono text-xs">
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]">Status:</span>
                <p className="text-[#FFFFFF] font-bold uppercase">{selectedContainer.status}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]">CPU Consumption:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.cpu}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]">Memory Allocation:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.memory}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]">Restart Count:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.restarts || 0}</p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => {
                  toast.success(`Container ${selectedContainer.name} restarted successfully.`);
                  setSelectedContainer(null);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold text-xs font-mono shadow-[0_0_15px_rgba(0,229,255,0.5)] transition-all"
              >
                Restart Pod Container
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incident AI Diagnosis Modal with Business Impact */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 bg-[#090909]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/60 w-full max-w-3xl space-y-4 bg-[#090909]/95 shadow-[0_0_50px_rgba(255,255,255,0.4)] text-[#FFFFFF]">
            <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-6 h-6 text-[#FFFFFF]" />
                <div>
                  <h3 className="text-base font-bold text-[#FFFFFF] font-mono">{selectedIncident.title}</h3>
                  <p className="text-xs text-[#FFFFFF] font-mono">AI Problem Diagnosis & Business Impact Analysis</p>
                </div>
              </div>
              <button onClick={() => setSelectedIncident(null)} className="w-8 h-8 rounded-full bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Business Impact Summary */}
            {incidentImpacts[selectedIncident.id] && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4 rounded-2xl bg-[#1E1E1E]/30 border border-[#00E5FF]/20">
                <div>
                  <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Burn Rate</p>
                  <p className="text-sm font-bold text-[#EF4444] font-mono mt-1">
                    {formatCurrency(incidentImpacts[selectedIncident.id]!.impact.burn_rate_per_minute)}/min
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Projected Savings</p>
                  <p className="text-sm font-bold text-[#22C55E] font-mono mt-1">
                    {formatCurrency(incidentImpacts[selectedIncident.id]!.impact.projected_savings_usd)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Manual Loss</p>
                  <p className="text-sm font-bold text-[#EF4444] font-mono mt-1">
                    {formatCurrency(incidentImpacts[selectedIncident.id]!.impact.estimated_manual_loss_usd)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#FFFFFF]/70 uppercase font-mono">Confidence</p>
                  <p className={`text-sm font-bold font-mono mt-1 px-2 py-1 rounded inline-block ${getConfidenceBadgeColor(incidentImpacts[selectedIncident.id]!.confidence.level)}`}>
                    {incidentImpacts[selectedIncident.id]!.confidence.level}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-3 font-mono text-xs">
              <div className="p-4 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-2">
                <p className="text-[#FFFFFF] font-bold uppercase tracking-wider">Root Cause Analysis:</p>
                <p className="text-[#FFFFFF] font-sans leading-relaxed">
                  Connection pool starvation detected on service <span className="text-[#FFFFFF] font-mono">{selectedIncident.service}</span> due to sudden traffic burst and unreleased socket handles.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-2">
                <p className="text-[#FFFFFF] font-bold uppercase tracking-wider">Verified Solution & Playbook:</p>
                <ul className="list-disc pl-5 space-y-1 text-[#FFFFFF] font-sans">
                  <li>Increase connection pool max limit from 50 to 150.</li>
                  <li>Flush Redis cache keys matching `session:*`.</li>
                  <li>Scale pod replicas from 3 to 6 instances.</li>
                </ul>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-3">
              <button
                onClick={() => {
                  toast.success('AI Remediation playbook executed successfully!');
                  setSelectedIncident(null);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold text-xs font-mono shadow-[0_0_15px_rgba(0,229,255,0.5)] transition-all"
              >
                Execute Auto-Remediation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
