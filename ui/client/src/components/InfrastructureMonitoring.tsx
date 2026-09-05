import React, { useState, useEffect } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  RefreshCw,
  Server,
  Zap,
} from 'lucide-react';

export interface Service {
  id: string;
  name: string;
  type: 'gateway' | 'service' | 'database' | 'cache';
  status: 'healthy' | 'warning' | 'critical' | 'unknown';
  cpu: number | null;
  memory: number | null;
  latency: string | null;
  requestsPerSec: number | null;
  errorRate: string | null;
  uptime: string | null;
  region: string | null;
  replicas: number | null;
  dockerStatus?: string | null;
  healthScore?: number | null;
}

export interface SnapshotMeta {
  connected: boolean;
  freshness: string | null;
  generatedAt: string | null;
  servedAt: string | null;
  source: string | null;
}

export function InfrastructureMonitoring() {
  const [services, setServices] = useState<Service[]>([]);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [filter, setFilter] = useState<'all' | 'healthy' | 'warning' | 'critical' | 'unknown'>('all');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshotMeta, setSnapshotMeta] = useState<SnapshotMeta>({
    connected: false,
    freshness: null,
    generatedAt: null,
    servedAt: null,
    source: null,
  });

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

      const rawInfra: any[] = Array.isArray(data?.infrastructure) ? data.infrastructure : [];
      const topologyNodes: any[] = Array.isArray(data?.topology?.nodes) ? data.topology.nodes : [];

      const mappedServices: Service[] = rawInfra.map((item: any) => {
        const id = item.id || item.name || 'unknown-service';
        const name = item.name || item.id || 'unknown-service';

        // Derive type from topology node or service name heuristics
        const topNode = topologyNodes.find((n: any) => n.id === id || n.label === name);
        let type: 'gateway' | 'service' | 'database' | 'cache' = 'service';
        if (topNode?.type === 'gateway' || name.includes('gateway')) {
          type = 'gateway';
        } else if (topNode?.type === 'database' || /postgres|db|database|mysql|mongo/i.test(name)) {
          type = 'database';
        } else if (topNode?.type === 'cache' || /redis|cache|memcached/i.test(name)) {
          type = 'cache';
        }

        // Map status authoritatively
        let status: 'healthy' | 'warning' | 'critical' | 'unknown' = 'unknown';
        if (item.healthState === 'healthy') {
          status = 'healthy';
        } else if (item.healthState === 'degraded') {
          status = 'warning';
        } else if (item.healthState === 'unhealthy') {
          status = 'critical';
        }

        const cpu = typeof item.cpu === 'number' ? Math.round(item.cpu * 10) / 10 : null;
        const memory = typeof item.memory === 'number' ? Math.round(item.memory * 10) / 10 : null;

        return {
          id,
          name,
          type,
          status,
          cpu,
          memory,
          latency: null,
          requestsPerSec: null,
          errorRate: null,
          uptime: null,
          region: null,
          replicas: null,
          dockerStatus: item.dockerStatus || null,
          healthScore: typeof item.healthScore === 'number' ? item.healthScore : null,
        };
      });

      setServices(mappedServices);
      setError(null);

      setSelectedService((prevSelected) => {
        if (!prevSelected) {
          return mappedServices[0] || null;
        }
        const updated = mappedServices.find((s) => s.id === prevSelected.id);
        return updated || mappedServices[0] || null;
      });
    } catch (err: any) {
      console.error('[InfrastructureMonitoring] Snapshot fetch failed:', err);
      setError('Authoritative Laptop1 data source unavailable');
      setServices([]);
      setSelectedService(null);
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
    // Refetch periodically no faster than every 30 seconds
    const interval = setInterval(fetchSnapshot, 30000);
    return () => clearInterval(interval);
  }, []);

  const filtered = services.filter((s) =>
    filter === 'all' ? true : s.status === filter
  );

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'healthy':
        return 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20';
      case 'warning':
        return 'text-orange-400 bg-orange-400/10 border-orange-400/20';
      case 'critical':
        return 'text-red-400 bg-red-400/10 border-red-400/20';
      default:
        return 'text-zinc-400 bg-zinc-800 border-zinc-700';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'healthy':
        return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-orange-500" />;
      case 'critical':
        return <AlertTriangle className="w-4 h-4 text-red-500 animate-pulse" />;
      default:
        return <Activity className="w-4 h-4 text-zinc-500" />;
    }
  };

  const getServiceIcon = (type: string) => {
    switch (type) {
      case 'gateway':
        return <Zap className="w-5 h-5" />;
      case 'database':
        return <Database className="w-5 h-5" />;
      case 'cache':
        return <Activity className="w-5 h-5" />;
      default:
        return <Server className="w-5 h-5" />;
    }
  };

  const healthyCount = services.filter((s) => s.status === 'healthy').length;
  const warningCount = services.filter((s) => s.status === 'warning').length;
  const criticalCount = services.filter((s) => s.status === 'critical').length;
  const unknownCount = services.filter((s) => s.status === 'unknown').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-100 tracking-tight flex items-center gap-3">
            Infrastructure Monitoring
            {loading && <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />}
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Authoritative Laptop1 service topology and resource utilization
          </p>
        </div>

        {/* Source & Freshness Metadata */}
        <div className="flex items-center gap-3 bg-zinc-900 border border-zinc-800 px-3 py-2 rounded-lg text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${snapshotMeta.connected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'}`} />
            <span className={snapshotMeta.connected ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
              {snapshotMeta.connected ? 'LIVE CONNECTED' : 'NOT CONNECTED'}
            </span>
          </div>
          {snapshotMeta.freshness && (
            <span className="text-zinc-400 border-l border-zinc-800 pl-3">
              STATUS: <span className="text-cyan-400 uppercase">{snapshotMeta.freshness}</span>
            </span>
          )}
          {snapshotMeta.generatedAt && (
            <span className="text-zinc-500 border-l border-zinc-800 pl-3 hidden sm:inline flex items-center gap-1">
              <Clock className="w-3 h-3 inline" /> {new Date(snapshotMeta.generatedAt).toLocaleTimeString()}
            </span>
          )}
          <button
            onClick={fetchSnapshot}
            disabled={loading}
            className="border-l border-zinc-800 pl-2 text-zinc-400 hover:text-zinc-200 transition-colors"
            title="Refresh snapshot"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error Alert when Not Connected */}
      {error && (
        <div className="bg-red-950/30 border border-red-800/50 p-4 rounded-lg flex items-center justify-between text-red-300 text-sm">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" />
            <span>{error}. Please check Laptop1 service status.</span>
          </div>
          <button
            onClick={fetchSnapshot}
            className="px-3 py-1 bg-red-900/50 hover:bg-red-800/50 border border-red-700/50 rounded text-xs text-red-200 font-medium transition-colors"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* Status Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-emerald-950/20 border border-emerald-900/50 p-4 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-emerald-400 font-medium">Healthy</p>
              <p className="text-3xl font-bold text-emerald-300 mt-1">{healthyCount}</p>
            </div>
            <CheckCircle2 className="w-8 h-8 text-emerald-500 opacity-50" />
          </div>
        </div>

        <div className="bg-orange-950/20 border border-orange-900/50 p-4 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-orange-400 font-medium">Warning</p>
              <p className="text-3xl font-bold text-orange-300 mt-1">{warningCount}</p>
            </div>
            <AlertTriangle className="w-8 h-8 text-orange-500 opacity-50" />
          </div>
        </div>

        <div className="bg-red-950/20 border border-red-900/50 p-4 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-red-400 font-medium">Critical</p>
              <p className="text-3xl font-bold text-red-300 mt-1">{criticalCount}</p>
            </div>
            <AlertTriangle className="w-8 h-8 text-red-500 opacity-50 animate-pulse" />
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-zinc-400 font-medium">Unknown</p>
              <p className="text-3xl font-bold text-zinc-400 mt-1">{unknownCount}</p>
            </div>
            <Activity className="w-8 h-8 text-zinc-500 opacity-50" />
          </div>
        </div>
      </div>

      {/* Filter */}
      <div className="flex gap-2">
        {(['all', 'healthy', 'warning', 'critical', 'unknown'] as const).map((st) => (
          <button
            key={st}
            onClick={() => setFilter(st)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === st
                ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
                : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            {st.charAt(0).toUpperCase() + st.slice(1)}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Service List */}
        <div className="lg:col-span-1 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col h-[600px]">
          <div className="p-4 border-b border-zinc-800 bg-zinc-800/50 flex items-center justify-between">
            <h2 className="font-semibold text-zinc-100">Services ({filtered.length})</h2>
            {snapshotMeta.connected && (
              <span className="text-xs text-zinc-500 font-mono">LIVE SNAPSHOT</span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-zinc-500 text-sm">
                {loading ? 'Loading authoritative infrastructure data...' : 'No services available'}
              </div>
            ) : (
              filtered.map((service) => (
                <button
                  key={service.id}
                  onClick={() => setSelectedService(service)}
                  className={`w-full text-left p-4 border-b border-zinc-800 transition-colors hover:bg-zinc-800/50 ${
                    selectedService?.id === service.id ? 'bg-zinc-800 border-l-2 border-l-cyan-500' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {getServiceIcon(service.type)}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-zinc-100">{service.name}</p>
                      <p className="text-xs text-zinc-500 mt-1 font-mono">
                        Replicas: {service.replicas !== null ? service.replicas : '—'} • Region: {service.region !== null ? service.region : '—'}
                      </p>
                      <div className="flex gap-3 mt-2">
                        <span className="text-xs text-zinc-500 font-mono">
                          CPU: <span className="text-zinc-300">{service.cpu !== null ? `${Math.round(service.cpu)}%` : '—'}</span>
                        </span>
                        <span className="text-xs text-zinc-500 font-mono">
                          Mem: <span className="text-zinc-300">{service.memory !== null ? `${Math.round(service.memory)}%` : '—'}</span>
                        </span>
                      </div>
                    </div>
                    {getStatusIcon(service.status)}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Service Details */}
        <div className="lg:col-span-2">
          {selectedService ? (
            <div className="space-y-4">
              {/* Service Header */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-start gap-3">
                    {getServiceIcon(selectedService.type)}
                    <div>
                      <h2 className="text-2xl font-bold text-zinc-100">
                        {selectedService.name}
                      </h2>
                      <p className="text-sm text-zinc-500 mt-1 font-mono">
                        TYPE (DERIVED): {selectedService.type.toUpperCase()} • REGION: {selectedService.region !== null ? selectedService.region : 'UNAVAILABLE'}
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full border font-mono ${getStatusColor(selectedService.status)}`}>
                    {selectedService.status.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm border-t border-zinc-800 pt-3 mt-3">
                  <div>
                    <p className="text-zinc-500 text-xs">Replicas</p>
                    <p className="text-zinc-300 font-mono text-base mt-0.5">
                      {selectedService.replicas !== null ? selectedService.replicas : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 text-xs">Uptime</p>
                    <p className="text-zinc-300 font-mono text-base mt-0.5">
                      {selectedService.uptime !== null ? selectedService.uptime : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Performance Metrics */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-4">Performance Metrics</h3>
                <div className="grid grid-cols-2 gap-4">
                  {/* CPU Usage */}
                  <div>
                    <p className="text-sm text-zinc-400 mb-2">CPU Usage</p>
                    <div className="mb-2">
                      <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                        {selectedService.cpu !== null ? (
                          <div
                            className={`h-full ${
                              selectedService.cpu > 80
                                ? 'bg-red-500'
                                : selectedService.cpu > 60
                                ? 'bg-orange-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, selectedService.cpu))}%` }}
                          />
                        ) : (
                          <div className="h-full bg-zinc-700/30 w-0" />
                        )}
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-zinc-100 font-mono">
                      {selectedService.cpu !== null ? `${Math.round(selectedService.cpu)}%` : 'UNAVAILABLE'}
                    </p>
                  </div>

                  {/* Memory Usage */}
                  <div>
                    <p className="text-sm text-zinc-400 mb-2">Memory Usage</p>
                    <div className="mb-2">
                      <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                        {selectedService.memory !== null ? (
                          <div
                            className={`h-full ${
                              selectedService.memory > 80
                                ? 'bg-red-500'
                                : selectedService.memory > 60
                                ? 'bg-orange-500'
                                : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, selectedService.memory))}%` }}
                          />
                        ) : (
                          <div className="h-full bg-zinc-700/30 w-0" />
                        )}
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-zinc-100 font-mono">
                      {selectedService.memory !== null ? `${Math.round(selectedService.memory)}%` : 'UNAVAILABLE'}
                    </p>
                  </div>

                  {/* Latency */}
                  <div>
                    <p className="text-sm text-zinc-400">P99 Latency</p>
                    <p className="text-2xl font-bold text-zinc-400 font-mono">
                      {selectedService.latency !== null ? selectedService.latency : 'UNAVAILABLE'}
                    </p>
                  </div>

                  {/* Error Rate */}
                  <div>
                    <p className="text-sm text-zinc-400">Error Rate</p>
                    <p className="text-2xl font-bold text-zinc-400 font-mono">
                      {selectedService.errorRate !== null ? selectedService.errorRate : 'UNAVAILABLE'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Traffic Metrics */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-4">Traffic</h3>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-zinc-400">Requests / Second</p>
                    <p className="text-lg font-bold text-zinc-400 font-mono">
                      {selectedService.requestsPerSec !== null ? selectedService.requestsPerSec.toLocaleString() : 'UNAVAILABLE'}
                    </p>
                  </div>
                  <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full bg-zinc-700/30"
                      style={{ width: selectedService.requestsPerSec !== null ? `${Math.min(100, (selectedService.requestsPerSec / 25000) * 100)}%` : '0%' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 border border-zinc-800 p-8 rounded-lg text-center text-zinc-500">
              Select a service to view details
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
