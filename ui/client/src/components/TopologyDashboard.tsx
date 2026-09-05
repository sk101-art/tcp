import React, { useState, useEffect } from 'react';
import {
  ShieldAlert, Activity, Server, Cpu, AlertTriangle,
  CheckCircle, ArrowUpDown, Filter, RefreshCw, X, Zap, Clock, Loader2
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchIncidentImpact,
  formatCurrency,
  getConfidenceBadgeColor,
  getROI,
  type IncidentImpact
} from '../services/businessImpactService';

export interface TopologyNode {
  id: string;
  name: string;
  type: string;
  status: 'healthy' | 'degraded' | 'unhealthy' | 'unknown' | string;
  healthScore: number | null;
  cpu: number | null;
  mem: number | null;
  anomalyScore: number | null;
}

export interface TopologyEdge {
  source: string;
  target: string;
  status: 'healthy' | 'degraded' | 'unknown' | string;
}

export interface InfraContainer {
  id: string;
  name: string;
  dockerStatus: string | null;
  healthCheck: string | null;
  healthScore: number | null;
  cpu: number | null;
  memory: number | null;
  anomalyScore: number | null;
  healthState: 'healthy' | 'degraded' | 'unhealthy' | 'unknown' | string;
  dependencyStates?: Record<string, string>;
}

export interface IncidentRecord {
  id: string;
  targetService: string;
  severity: string;
  priorityScore?: number;
  occurrenceCount?: number;
  earliestTimestamp: string | null;
  latestTimestamp: string | null;
  logClusterTemplate: string;
  serviceHealth?: {
    dockerStatus?: string;
    healthCheck?: string;
    dependencyStates?: Record<string, string>;
  };
  logSampleCount?: number;
  metricsSnapshotCount?: number;
}

export interface SnapshotMeta {
  connected: boolean;
  freshness: string | null;
  generatedAt: string | null;
  servedAt: string | null;
  source: string | null;
}

export function TopologyDashboard() {
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [alertSort, setAlertSort] = useState<'severity' | 'time'>('severity');
  const [selectedContainer, setSelectedContainer] = useState<InfraContainer | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<IncidentRecord | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  const [nodes, setNodes] = useState<TopologyNode[]>([]);
  const [edges, setEdges] = useState<TopologyEdge[]>([]);
  const [containers, setContainers] = useState<InfraContainer[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [systemSummary, setSystemSummary] = useState<{
    healthScore: number | null;
    activeWarnings: number;
    serviceCount: number;
    healthyServiceCount: number;
    degradedServiceCount: number;
    unhealthyServiceCount: number;
  } | null>(null);

  const [snapshotMeta, setSnapshotMeta] = useState<SnapshotMeta>({
    connected: false,
    freshness: null,
    generatedAt: null,
    servedAt: null,
    source: null,
  });

  const [incidentImpacts, setIncidentImpacts] = useState<Record<string, IncidentImpact | null>>({});
  const [loadingImpacts, setLoadingImpacts] = useState<Set<string>>(new Set());

  const fetchSnapshot = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/system/snapshot');
      if (!response.ok) {
        throw new Error(`HTTP error ${response.status}`);
      }
      const data = await response.json();

      const isConnected = Boolean(data?.laptop1?.available);
      const freshness = data?.laptop1?.frontendData?.freshness || null;
      const generatedAt = data?.laptop1?.frontendData?.generatedAt || null;
      const servedAt = data?.meta?.servedAt || null;

      setSnapshotMeta({
        connected: isConnected,
        freshness,
        generatedAt,
        servedAt,
        source: 'Laptop1 Gateway Snapshot',
      });

      if (data?.summary) {
        setSystemSummary(data.summary);
      } else {
        setSystemSummary(null);
      }

      const rawNodes: TopologyNode[] = Array.isArray(data?.topology?.nodes) ? data.topology.nodes : [];
      const rawEdges: TopologyEdge[] = Array.isArray(data?.topology?.edges) ? data.topology.edges : [];
      setNodes(rawNodes);
      setEdges(rawEdges);

      const rawInfra: InfraContainer[] = Array.isArray(data?.infrastructure) ? data.infrastructure : [];
      setContainers(rawInfra);

      const rawIncidents: IncidentRecord[] = Array.isArray(data?.incidents?.recent) ? data.incidents.recent : [];
      setIncidents(rawIncidents);

      setError(null);
    } catch (err: any) {
      console.error('[TopologyDashboard] Snapshot fetch failed:', err);
      setError('Authoritative Laptop1 data source unavailable');
      setNodes([]);
      setEdges([]);
      setContainers([]);
      setIncidents([]);
      setSystemSummary(null);
      setSnapshotMeta({
        connected: false,
        freshness: null,
        generatedAt: null,
        servedAt: null,
        source: null,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSnapshot();
    const interval = setInterval(fetchSnapshot, 30000);
    return () => clearInterval(interval);
  }, []);

  // Load impact data for authoritative incidents
  useEffect(() => {
    const loadImpacts = async () => {
      for (const alert of incidents) {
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
    if (incidents.length > 0) {
      loadImpacts();
    }
  }, [incidents]);

  const filteredAlerts = incidents
    .filter(alert => severityFilter === 'all' || alert.severity.toLowerCase() === severityFilter.toLowerCase())
    .sort((a, b) => {
      if (alertSort === 'severity') {
        const rank: Record<string, number> = { critical: 4, high: 3, warning: 2, medium: 2, info: 1, low: 1 };
        const rankA = rank[a.severity.toLowerCase()] || 0;
        const rankB = rank[b.severity.toLowerCase()] || 0;
        return rankB - rankA;
      }
      const timeA = new Date(a.latestTimestamp || a.earliestTimestamp || 0).getTime();
      const timeB = new Date(b.latestTimestamp || b.earliestTimestamp || 0).getTime();
      return timeB - timeA;
    });

  // Calculate node positions for dynamic SVG layout
  const computeNodePositions = (nodesList: TopologyNode[]) => {
    const N = nodesList.length;
    const positions: Record<string, { x: number; y: number }> = {};
    if (N === 0) return positions;

    const svgWidth = 800;
    const svgHeight = 220;

    nodesList.forEach((node, idx) => {
      let x: number;
      let y: number;
      if (N === 1) {
        x = svgWidth / 2;
        y = svgHeight / 2;
      } else {
        const margin = 100;
        const usableWidth = svgWidth - margin * 2;
        x = margin + idx * (usableWidth / (N - 1));
        y = idx % 2 === 0 ? 80 : 150;
      }
      positions[node.id] = { x, y };
    });

    return positions;
  };

  const nodePosMap = computeNodePositions(nodes);

  return (
    <div className="space-y-6 pb-12 text-[#FFFFFF]">
      {/* Header & Sync Controls */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100 flex items-center gap-2">
            Service Mesh Topology
            <span className="text-xs font-normal px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono">
              LIVE GATEWAY SNAPSHOT
            </span>
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time dependency graph & telemetry nodes from `/api/system/snapshot`
          </p>
        </div>
        <div className="flex items-center gap-3">
          {loading && <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />}
          <button
            onClick={fetchSnapshot}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] text-xs font-mono font-bold border border-[#00E5FF]/40 flex items-center gap-2 shadow-[0_0_10px_rgba(255,255,255,0.2)] transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Topology</span>
          </button>
        </div>
      </div>

      {/* Snapshot Metadata Banner */}
      <div className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between text-xs gap-3 ${
        snapshotMeta.connected
          ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
          : 'bg-red-950/20 border-red-800/40 text-red-300'
      }`}>
        <div className="flex items-center gap-2 font-mono">
          <span className={`w-2 h-2 rounded-full ${snapshotMeta.connected ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'}`} />
          <span className="font-bold">
            {snapshotMeta.connected ? 'CONNECTED (LAPTOP1 GATEWAY LIVE)' : 'NOT CONNECTED (GATEWAY OFFLINE)'}
          </span>
        </div>
        <div className="flex items-center gap-4 text-zinc-400 font-mono">
          {snapshotMeta.freshness && <span>Freshness: <strong className="text-zinc-200">{snapshotMeta.freshness}</strong></span>}
          {snapshotMeta.generatedAt && (
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3 text-zinc-500" />
              Generated: <strong className="text-zinc-200">{new Date(snapshotMeta.generatedAt).toLocaleTimeString()}</strong>
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/40 border border-red-800/60 rounded-2xl text-red-200 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Top Banner / Metrics Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* System Health */}
        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">System Health</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">
              {systemSummary?.healthScore !== null && systemSummary?.healthScore !== undefined
                ? `${systemSummary.healthScore}%`
                : 'UNAVAILABLE'}
            </span>
            <span className="text-xs text-[#FFFFFF] font-mono">
              {systemSummary?.healthScore !== null && systemSummary?.healthScore !== undefined
                ? (systemSummary.healthScore >= 90 ? 'Operational' : 'Degraded')
                : '—'}
            </span>
          </div>
          <p className="text-[11px] text-[#FFFFFF]/70 mt-1 font-mono">
            {systemSummary
              ? `${systemSummary.healthyServiceCount}/${systemSummary.serviceCount} services healthy`
              : 'Gateway snapshot health score'}
          </p>
        </div>

        {/* Recent Incidents */}
        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">Recent Incidents</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40 animate-pulse">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">
              {incidents.length} Recent
            </span>
            <span className="text-xs text-[#FFFFFF] font-mono">
              {incidents.length > 0 ? incidents[0].severity.toUpperCase() : 'NONE'}
            </span>
          </div>
          <p className="text-[11px] text-[#FFFFFF]/70 mt-1 font-mono">
            {incidents.length > 0
              ? `${incidents[0].targetService} (${incidents[0].id})`
              : 'No recent incident cycles'}
          </p>
        </div>

        {/* P99 Latency (Unavailable on Gateway) */}
        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">P99 Latency</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">UNAVAILABLE</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF]/70 mt-1 font-mono">Not exposed by Gateway snapshot</p>
        </div>

        {/* Request Rate (Unavailable on Gateway) */}
        <div className="glass-panel p-5 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_20px_rgba(0,229,255,0.15)] bg-[#090909]/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#FFFFFF] uppercase tracking-wider">Request Rate</span>
            <div className="w-8 h-8 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF] border border-[#00E5FF]/40">
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-[#FFFFFF]">UNAVAILABLE</span>
          </div>
          <p className="text-[11px] text-[#FFFFFF]/70 mt-1 font-mono">Not exposed by Gateway snapshot</p>
        </div>
      </div>

      {/* Interactive Topology Service Mesh */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Live Service Mesh Topology</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Real-time dependency graph from Gateway `/api/system/snapshot`</p>
          </div>
          <span className="text-xs font-mono text-[#FFFFFF] bg-[#1E1E1E]/15 px-3 py-1 rounded-xl border border-[#00E5FF]/40">
            {nodes.length} Authoritative Nodes
          </span>
        </div>

        {/* SVG Topology Graph */}
        <div className="relative h-64 bg-[#090909]/80 rounded-2xl border border-[#00E5FF]/30 overflow-hidden p-4">
          {nodes.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-500 text-xs font-mono">
              {loading ? 'Loading live topology graph...' : 'No topology nodes available'}
            </div>
          ) : (
            <>
              <svg className="absolute inset-0 w-full h-full" viewBox="0 0 800 220" preserveAspectRatio="xMidYMid meet">
                {edges.map((edge, idx) => {
                  const srcPos = nodePosMap[edge.source];
                  const targetPos = nodePosMap[edge.target];
                  if (!srcPos || !targetPos) return null;
                  const strokeColor =
                    edge.status === 'healthy' ? 'rgba(34, 197, 94, 0.5)' :
                    edge.status === 'degraded' ? 'rgba(245, 158, 11, 0.6)' :
                    'rgba(239, 68, 68, 0.6)';
                  return (
                    <line
                      key={`edge-${edge.source}-${edge.target}-${idx}`}
                      x1={srcPos.x}
                      y1={srcPos.y}
                      x2={targetPos.x}
                      y2={targetPos.y}
                      stroke={strokeColor}
                      strokeWidth="2"
                      strokeDasharray={edge.status === 'degraded' ? '4 4' : undefined}
                    />
                  );
                })}
              </svg>

              <div className="relative z-10 w-full h-full">
                {nodes.map((node) => {
                  const pos = nodePosMap[node.id] || { x: 400, y: 110 };
                  const leftPercent = (pos.x / 800) * 100;
                  const topPercent = (pos.y / 220) * 100;

                  return (
                    <div
                      key={node.id}
                      onMouseEnter={() => setHoveredNode(node.id)}
                      onMouseLeave={() => setHoveredNode(null)}
                      style={{ left: `${leftPercent}%`, top: `${topPercent}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 group cursor-pointer"
                    >
                      <div className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center border transition-all shadow-[0_0_20px_rgba(0,229,255,0.2)] ${
                        node.status === 'unhealthy' || node.status === 'critical'
                          ? 'bg-[#1E1E1E] border-[#EF4444] text-[#EF4444] shadow-[0_0_25px_rgba(239,68,68,0.5)] animate-pulse'
                          : node.status === 'degraded' || node.status === 'warning'
                          ? 'bg-[#1E1E1E] border-[#F59E0B] text-[#F59E0B] shadow-[0_0_20px_rgba(245,158,11,0.4)]'
                          : node.status === 'healthy'
                          ? 'bg-[#1E1E1E] border-[#22C55E] text-[#22C55E] shadow-[0_0_20px_rgba(34,197,94,0.4)]'
                          : 'bg-[#1E1E1E] border-zinc-700 text-zinc-400'
                      }`}>
                        <Server className="w-5 h-5" />
                      </div>
                      <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold font-mono text-[#FFFFFF]">
                        {node.name}
                      </div>

                      {/* Hover Tooltip */}
                      {hoveredNode === node.id && (
                        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 w-52 p-3 rounded-2xl bg-[#090909] border border-[#00E5FF]/60 shadow-[0_0_25px_rgba(0,229,255,0.4)] text-[11px] font-mono space-y-1">
                          <p className="font-bold text-[#FFFFFF] border-b border-[#00E5FF]/30 pb-1">{node.name}</p>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>Status:</span>
                            <span className="font-bold uppercase text-[#FFFFFF]">{node.status}</span>
                          </div>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>Type:</span>
                            <span className="font-bold uppercase text-[#FFFFFF]">{node.type || 'SERVICE'}</span>
                          </div>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>Health Score:</span>
                            <span className="font-bold text-[#FFFFFF]">{node.healthScore !== null ? node.healthScore : '—'}</span>
                          </div>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>CPU:</span>
                            <span className="font-bold text-[#FFFFFF]">{node.cpu !== null ? `${Math.round(node.cpu)}%` : 'UNAVAILABLE'}</span>
                          </div>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>Memory:</span>
                            <span className="font-bold text-[#FFFFFF]">{node.mem !== null ? `${Math.round(node.mem)}%` : 'UNAVAILABLE'}</span>
                          </div>
                          <div className="flex justify-between text-[#FFFFFF]">
                            <span>Anomaly Score:</span>
                            <span className="font-bold text-[#FFFFFF]">{node.anomalyScore !== null ? node.anomalyScore : 'UNAVAILABLE'}</span>
                          </div>
                          <div className="flex justify-between text-zinc-500">
                            <span>P99 Latency:</span>
                            <span>UNAVAILABLE</span>
                          </div>
                          <div className="flex justify-between text-zinc-500">
                            <span>Error Rate:</span>
                            <span>UNAVAILABLE</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Container Fleet Health Table */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#00E5FF]/30">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Container Fleet Health & Utilization</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Authoritative container telemetry from Gateway `/api/system/snapshot`</p>
          </div>
          <span className="text-xs font-mono text-[#FFFFFF] bg-[#1E1E1E]/15 px-3 py-1 rounded-xl border border-[#00E5FF]/40">
            {containers.length} Active Pods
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
                <th className="py-3 px-4">Docker Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#FFFFFF]/15 text-xs font-mono">
              {containers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-500">
                    {loading ? 'Loading container fleet telemetry...' : 'No container infrastructure records available'}
                  </td>
                </tr>
              ) : (
                containers.map((c: InfraContainer) => (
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
                        c.healthState.toLowerCase() === 'healthy' ? 'bg-[#1E1E1E] text-[#22C55E] border-[#22C55E]' :
                        c.healthState.toLowerCase() === 'degraded' || c.healthState.toLowerCase() === 'warning' ? 'bg-[#1E1E1E] text-[#F59E0B] border-[#F59E0B]' :
                        c.healthState.toLowerCase() === 'unhealthy' || c.healthState.toLowerCase() === 'critical' ? 'bg-[#1E1E1E] text-[#EF4444] border-[#EF4444]' :
                        'bg-[#1E1E1E] text-zinc-400 border-zinc-600'
                      }`}>
                        {c.healthState}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-[#FFFFFF]">
                      {c.cpu !== null ? `${Math.round(c.cpu)}%` : 'UNAVAILABLE'}
                    </td>
                    <td className="py-3.5 px-4 text-[#FFFFFF]">
                      {c.memory !== null ? `${Math.round(c.memory)}%` : 'UNAVAILABLE'}
                    </td>
                    <td className="py-3.5 px-4 text-[#FFFFFF]">
                      {c.dockerStatus || 'UNAVAILABLE'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <span className="text-[#FFFFFF] group-hover:translate-x-1 transition-transform font-bold">Inspect →</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Logs, Events & Incident Intelligence */}
      <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/40 shadow-[0_0_30px_rgba(255,255,255,0.2)] bg-[#090909]/90 space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between pb-3 border-b border-[#00E5FF]/30 gap-3">
          <div>
            <h3 className="text-base font-bold text-[#FFFFFF] font-mono">Logs, Events & Incident Intelligence</h3>
            <p className="text-xs text-[#FFFFFF] font-mono">Authoritative incident cycles from Laptop1 Gateway `/api/system/snapshot`</p>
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
                <option value="high" className="bg-[#FFFFFF] text-[#090909]">High</option>
                <option value="warning" className="bg-[#FFFFFF] text-[#090909]">Warning</option>
                <option value="medium" className="bg-[#FFFFFF] text-[#090909]">Medium</option>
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
          {filteredAlerts.length === 0 ? (
            <div className="p-8 text-center text-zinc-500 font-mono text-xs border border-[#00E5FF]/20 rounded-2xl">
              {loading ? 'Loading incident cycles...' : 'No authoritative incidents match filter'}
            </div>
          ) : (
            filteredAlerts.map((alert: IncidentRecord) => {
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
                        alert.severity.toLowerCase() === 'critical' || alert.severity.toLowerCase() === 'high'
                          ? 'bg-[#1E1E1E]/20 text-[#FFFFFF] border border-[#00E5FF]/40 animate-pulse'
                          : 'bg-[#1E1E1E]/20 text-[#FFFFFF] border border-[#00E5FF]/40'
                      }`}>
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-[#FFFFFF] font-mono group-hover:text-[#FFFFFF] transition-colors">
                            {alert.logClusterTemplate || `Incident on ${alert.targetService}`}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase border bg-[#1E1E1E]/20 text-[#FFFFFF] border-[#00E5FF]/40">
                            {alert.severity}
                          </span>
                        </div>
                        <p className="text-xs text-[#FFFFFF]/70 mt-0.5 font-mono">
                          TARGET: {alert.targetService} • INCIDENT ID: {alert.id} • {alert.latestTimestamp ? new Date(alert.latestTimestamp).toLocaleTimeString() : 'UNAVAILABLE'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end">
                      <span className="text-xs font-mono text-[#FFFFFF] bg-[#1E1E1E]/10 px-3 py-1 rounded-xl border border-[#00E5FF]/20">
                        Click for AI Diagnosis →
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
            })
          )}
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
                <span className="text-[#FFFFFF]/70">Health State:</span>
                <p className="text-[#FFFFFF] font-bold uppercase">{selectedContainer.healthState}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]/70">Docker Status:</span>
                <p className="text-[#FFFFFF] font-bold uppercase">{selectedContainer.dockerStatus || 'UNAVAILABLE'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]/70">Health Check:</span>
                <p className="text-[#FFFFFF] font-bold uppercase">{selectedContainer.healthCheck || 'UNAVAILABLE'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]/70">Health Score:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.healthScore !== null ? selectedContainer.healthScore : 'UNAVAILABLE'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]/70">CPU Consumption:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.cpu !== null ? `${Math.round(selectedContainer.cpu)}%` : 'UNAVAILABLE'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-1">
                <span className="text-[#FFFFFF]/70">Memory Allocation:</span>
                <p className="text-[#FFFFFF] font-bold">{selectedContainer.memory !== null ? `${Math.round(selectedContainer.memory)}%` : 'UNAVAILABLE'}</p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => {
                  toast.success(`Container telemetry inspection noted for ${selectedContainer.name}.`);
                  setSelectedContainer(null);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold text-xs font-mono shadow-[0_0_15px_rgba(0,229,255,0.5)] transition-all"
              >
                Close Inspection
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
                  <h3 className="text-base font-bold text-[#FFFFFF] font-mono">
                    {selectedIncident.logClusterTemplate || `Incident on ${selectedIncident.targetService}`}
                  </h3>
                  <p className="text-xs text-[#FFFFFF] font-mono">Authoritative Incident Record & Business Impact Analysis</p>
                </div>
              </div>
              <button onClick={() => setSelectedIncident(null)} className="w-8 h-8 rounded-full bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Business Impact Summary */}
            {incidentImpacts[selectedIncident.id] ? (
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
            ) : (
              <div className="p-3.5 rounded-2xl bg-[#1E1E1E]/20 border border-[#00E5FF]/20 text-xs font-mono text-[#FFFFFF]/70">
                {loadingImpacts.has(selectedIncident.id)
                  ? 'Loading financial business impact metrics...'
                  : 'Business impact metrics unavailable for this incident.'}
              </div>
            )}

            <div className="space-y-3 font-mono text-xs">
              <div className="p-4 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-2">
                <p className="text-[#FFFFFF] font-bold uppercase tracking-wider">Incident Context & Health Record:</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-[#FFFFFF]/70">Incident ID:</span> <span className="text-[#FFFFFF] font-bold">{selectedIncident.id}</span></div>
                  <div><span className="text-[#FFFFFF]/70">Target Service:</span> <span className="text-[#FFFFFF] font-bold">{selectedIncident.targetService}</span></div>
                  <div><span className="text-[#FFFFFF]/70">Severity:</span> <span className="text-[#FFFFFF] font-bold uppercase">{selectedIncident.severity}</span></div>
                  <div><span className="text-[#FFFFFF]/70">Occurrence Count:</span> <span className="text-[#FFFFFF] font-bold">{selectedIncident.occurrenceCount ?? 1}</span></div>
                  <div><span className="text-[#FFFFFF]/70">Latest Timestamp:</span> <span className="text-[#FFFFFF] font-bold">{selectedIncident.latestTimestamp ? new Date(selectedIncident.latestTimestamp).toLocaleString() : 'UNAVAILABLE'}</span></div>
                  <div><span className="text-[#FFFFFF]/70">Docker Status:</span> <span className="text-[#FFFFFF] font-bold uppercase">{selectedIncident.serviceHealth?.dockerStatus || 'UNAVAILABLE'}</span></div>
                </div>
              </div>

              {selectedIncident.logClusterTemplate && (
                <div className="p-4 rounded-2xl bg-[#090909] border border-[#00E5FF]/30 space-y-2">
                  <p className="text-[#FFFFFF] font-bold uppercase tracking-wider">Correlated Telemetry Log Pattern:</p>
                  <p className="text-[#FFFFFF] font-mono text-xs bg-zinc-950 p-2.5 rounded-xl border border-zinc-800 break-all">
                    {selectedIncident.logClusterTemplate}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end gap-3">
              <button
                onClick={() => {
                  toast.success(`Incident view closed for ${selectedIncident.id}.`);
                  setSelectedIncident(null);
                }}
                className="px-5 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold text-xs font-mono shadow-[0_0_15px_rgba(0,229,255,0.5)] transition-all"
              >
                Close View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
