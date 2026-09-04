import React, { useState, useEffect } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Loader,
  Server,
  TrendingUp,
  Zap,
} from 'lucide-react';

interface Service {
  id: string;
  name: string;
  type: 'gateway' | 'service' | 'database' | 'cache';
  status: 'healthy' | 'warning' | 'critical';
  cpu: number;
  memory: number;
  latency: string;
  requestsPerSec: number;
  errorRate: string;
  uptime: string;
  region: string;
  replicas: number;
}

const mockServices: Service[] = [
  {
    id: 'svc-1',
    name: 'API Gateway',
    type: 'gateway',
    status: 'healthy',
    cpu: 28,
    memory: 42,
    latency: '12ms',
    requestsPerSec: 14200,
    errorRate: '0.01%',
    uptime: '99.99%',
    region: 'us-east-1',
    replicas: 3,
  },
  {
    id: 'svc-2',
    name: 'Auth Service',
    type: 'service',
    status: 'warning',
    cpu: 78,
    memory: 84,
    latency: '85ms',
    requestsPerSec: 8900,
    errorRate: '1.4%',
    uptime: '99.85%',
    region: 'us-east-1',
    replicas: 2,
  },
  {
    id: 'svc-3',
    name: 'Payment Service',
    type: 'service',
    status: 'healthy',
    cpu: 45,
    memory: 58,
    latency: '45ms',
    requestsPerSec: 1800,
    errorRate: '0.02%',
    uptime: '99.99%',
    region: 'us-east-1',
    replicas: 4,
  },
  {
    id: 'svc-4',
    name: 'PostgreSQL Primary',
    type: 'database',
    status: 'healthy',
    cpu: 82,
    memory: 89,
    latency: '24ms',
    requestsPerSec: 4500,
    errorRate: '0.0%',
    uptime: '99.91%',
    region: 'us-east-1',
    replicas: 1,
  },
  {
    id: 'svc-5',
    name: 'Redis Cache',
    type: 'cache',
    status: 'healthy',
    cpu: 32,
    memory: 64,
    latency: '2ms',
    requestsPerSec: 22000,
    errorRate: '0.00%',
    uptime: '99.99%',
    region: 'us-east-1',
    replicas: 3,
  },
  {
    id: 'svc-6',
    name: 'Queue Service',
    type: 'service',
    status: 'critical',
    cpu: 95,
    memory: 92,
    latency: '340ms',
    requestsPerSec: 3200,
    errorRate: '8.2%',
    uptime: '97.20%',
    region: 'us-east-1',
    replicas: 1,
  },
];

export function InfrastructureMonitoring() {
  const [services, setServices] = useState<Service[]>(mockServices);
  const [selectedService, setSelectedService] = useState<Service | null>(mockServices[0]);
  const [filter, setFilter] = useState<'all' | 'healthy' | 'warning' | 'critical'>('all');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setServices((prev) =>
        prev.map((s) => ({
          ...s,
          cpu: Math.max(20, Math.min(98, s.cpu + (Math.random() - 0.5) * 10)),
          memory: Math.max(30, Math.min(95, s.memory + (Math.random() - 0.5) * 8)),
          requestsPerSec: Math.floor(s.requestsPerSec * (0.95 + Math.random() * 0.1)),
        }))
      );
    }, 5000);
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
          Infrastructure Monitoring
        </h1>
        <p className="text-sm text-zinc-500 mt-1">
          Real-time service topology and resource utilization
        </p>
      </div>

      {/* Status Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
      </div>

      {/* Filter */}
      <div className="flex gap-2">
        {(['all', 'healthy', 'warning', 'critical'] as const).map((status) => (
          <button
            key={status}
            onClick={() => setFilter(status)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === status
                ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
                : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Service List */}
        <div className="lg:col-span-1 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col h-[600px]">
          <div className="p-4 border-b border-zinc-800 bg-zinc-800/50">
            <h2 className="font-semibold text-zinc-100">Services ({filtered.length})</h2>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.map((service) => (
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
                    <p className="text-xs text-zinc-500 mt-1">
                      {service.replicas} replicas • {service.region}
                    </p>
                    <div className="flex gap-2 mt-2">
                      <span className="text-xs text-zinc-500">
                        CPU: <span className="text-zinc-300">{Math.round(service.cpu)}%</span>
                      </span>
                      <span className="text-xs text-zinc-500">
                        Mem: <span className="text-zinc-300">{Math.round(service.memory)}%</span>
                      </span>
                    </div>
                  </div>
                  {getStatusIcon(service.status)}
                </div>
              </button>
            ))}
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
                      <p className="text-sm text-zinc-500 mt-1">
                        {selectedService.type.toUpperCase()} • {selectedService.region}
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1 rounded-full border font-mono ${getStatusColor(selectedService.status)}`}>
                    {selectedService.status.toUpperCase()}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-zinc-500">Replicas</p>
                    <p className="text-zinc-100 font-bold text-lg">{selectedService.replicas}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Uptime</p>
                    <p className="text-emerald-400 font-bold text-lg">{selectedService.uptime}</p>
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
                        <div
                          className={`h-full ${
                            selectedService.cpu > 80
                              ? 'bg-red-500'
                              : selectedService.cpu > 60
                              ? 'bg-orange-500'
                              : 'bg-emerald-500'
                          }`}
                          style={{ width: `${selectedService.cpu}%` }}
                        />
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-zinc-100">{Math.round(selectedService.cpu)}%</p>
                  </div>

                  {/* Memory Usage */}
                  <div>
                    <p className="text-sm text-zinc-400 mb-2">Memory Usage</p>
                    <div className="mb-2">
                      <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-full ${
                            selectedService.memory > 80
                              ? 'bg-red-500'
                              : selectedService.memory > 60
                              ? 'bg-orange-500'
                              : 'bg-emerald-500'
                          }`}
                          style={{ width: `${selectedService.memory}%` }}
                        />
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-zinc-100">{Math.round(selectedService.memory)}%</p>
                  </div>

                  {/* Latency */}
                  <div>
                    <p className="text-sm text-zinc-400">P99 Latency</p>
                    <p className="text-2xl font-bold text-cyan-400 font-mono">{selectedService.latency}</p>
                  </div>

                  {/* Error Rate */}
                  <div>
                    <p className="text-sm text-zinc-400">Error Rate</p>
                    <p className={`text-2xl font-bold font-mono ${
                      selectedService.status === 'critical' ? 'text-red-400' :
                      selectedService.status === 'warning' ? 'text-orange-400' :
                      'text-emerald-400'
                    }`}>
                      {selectedService.errorRate}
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
                    <p className="text-lg font-bold text-zinc-100 font-mono">
                      {selectedService.requestsPerSec.toLocaleString()}
                    </p>
                  </div>
                  <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full bg-cyan-500"
                      style={{ width: `${Math.min(100, (selectedService.requestsPerSec / 25000) * 100)}%` }}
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
