import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  ChevronDown,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Loader,
  TrendingUp,
  Shield,
  Zap,
} from 'lucide-react';
import {
  fetchIncidentsWithImpact,
  formatCurrency,
  getConfidenceBadgeColor,
  IncidentWithImpact,
} from '../services/businessImpactService';

const PHASES = [
  { step: 'Anomaly Detection', description: 'System detected abnormal metrics' },
  {
    step: 'Evidence Collection',
    description: 'Gathered logs, traces, and metrics',
  },
  { step: 'Root Cause Analysis', description: 'Analyzed and hypothesized causes' },
  {
    step: 'Agentic Debate',
    description: 'Consensus reached through multi-agent discussion',
  },
  {
    step: 'Shadow Validation',
    description: 'Tested in safe sandbox environment',
  },
  { step: 'Execution', description: 'Applied remediation action' },
  { step: 'Verification', description: 'Confirmed recovery and resolution' },
];

export function IncidentCenter() {
  const [incidents, setIncidents] = useState<IncidentWithImpact[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const loadIncidents = async () => {
      try {
        setLoading(true);
        const data = await fetchIncidentsWithImpact(100);
        setIncidents(data || []);
        if (data && data.length > 0) {
          setSelectedId(data[0].incident_id);
        }
      } catch (err) {
        console.error('Failed to load incidents:', err);
      } finally {
        setLoading(false);
      }
    };

    loadIncidents();
    const interval = setInterval(loadIncidents, 30000);
    return () => clearInterval(interval);
  }, []);

  const selectedIncident = incidents.find((i) => i.incident_id === selectedId);

  const filtered = incidents.filter((i) => {
    if (statusFilter && i.status !== statusFilter) return false;
    if (severityFilter && i.severity !== severityFilter) return false;
    if (
      searchTerm &&
      !i.title.toLowerCase().includes(searchTerm.toLowerCase()) &&
      !i.service_type.toLowerCase().includes(searchTerm.toLowerCase())
    )
      return false;
    return true;
  });

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'RESOLVED':
        return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case 'EXECUTING':
        return <Zap className="w-4 h-4 text-cyan-500 animate-pulse" />;
      default:
        return <AlertTriangle className="w-4 h-4 text-yellow-500" />;
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'P1':
        return 'text-red-400 bg-red-400/10 border-red-400/20';
      case 'P2':
        return 'text-orange-400 bg-orange-400/10 border-orange-400/20';
      default:
        return 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader className="w-8 h-8 animate-spin text-zinc-400" />
        <span className="ml-3 text-zinc-400">Loading incidents...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-7xl">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
          Incident Center
        </h1>
        <p className="text-sm text-zinc-500 mt-1">
          Canonical record and unified lifecycle timeline
        </p>
      </div>

      {/* Filters */}
      <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          {/* Search */}
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search incidents..."
              className="w-full pl-10 pr-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-cyan-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {/* Status Filter */}
          <select
            className="px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 focus:outline-none focus:border-cyan-500"
            value={statusFilter || ''}
            onChange={(e) => setStatusFilter(e.target.value || null)}
          >
            <option value="">All Statuses</option>
            <option value="RESOLVED">Resolved</option>
            <option value="EXECUTING">Executing</option>
            <option value="BLOCKED">Blocked</option>
          </select>

          {/* Severity Filter */}
          <select
            className="px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 focus:outline-none focus:border-cyan-500"
            value={severityFilter || ''}
            onChange={(e) => setSeverityFilter(e.target.value || null)}
          >
            <option value="">All Severities</option>
            <option value="P1">P1</option>
            <option value="P2">P2</option>
            <option value="P3">P3</option>
          </select>
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Incident List */}
        <div className="lg:col-span-1 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col h-[600px]">
          <div className="p-4 border-b border-zinc-800 bg-zinc-800/50">
            <h2 className="font-semibold text-zinc-100">Incidents ({filtered.length})</h2>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-zinc-500">
                No incidents found
              </div>
            ) : (
              <div className="divide-y divide-zinc-800">
                {filtered.map((incident) => (
                  <button
                    key={incident.incident_id}
                    onClick={() => setSelectedId(incident.incident_id)}
                    className={`w-full text-left p-3 transition-colors hover:bg-zinc-800/50 ${
                      selectedId === incident.incident_id
                        ? 'bg-zinc-800 border-l-2 border-cyan-500'
                        : ''
                    }`}
                  >
                    <div className="flex items-start gap-2 mb-1">
                      {getStatusIcon(incident.status)}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-100 truncate">
                          {incident.title}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {incident.service_type}
                        </p>
                      </div>
                      <span
                        className={`text-xs px-2 py-0.5 rounded font-mono flex-shrink-0 ${getSeverityColor(
                          incident.severity
                        )}`}
                      >
                        {incident.severity}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 ml-6">
                      {incident.duration_minutes}m duration
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Detail View */}
        <div className="lg:col-span-2">
          {selectedIncident ? (
            <div className="space-y-4">
              {/* Header Card */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <h2 className="text-xl font-bold text-zinc-100">
                      {selectedIncident.title}
                    </h2>
                    <p className="text-sm text-zinc-500 mt-1">
                      {selectedIncident.incident_id}
                    </p>
                  </div>
                  <span
                    className={`text-xs px-3 py-1 rounded font-mono ${getSeverityColor(
                      selectedIncident.severity
                    )}`}
                  >
                    {selectedIncident.severity}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-zinc-500">Service</p>
                    <p className="text-zinc-100 font-medium">
                      {selectedIncident.service_type}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Duration</p>
                    <p className="text-zinc-100 font-medium">
                      {selectedIncident.duration_minutes} minutes
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Status</p>
                    <p className="text-zinc-100 font-medium">
                      {selectedIncident.status}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Started</p>
                    <p className="text-zinc-100 font-medium text-xs font-mono">
                      {new Date(
                        selectedIncident.start_time_utc
                      ).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              </div>

              {/* Business Impact Card */}
              {selectedIncident.impact && (
                <div className="bg-emerald-950/20 border border-emerald-900/50 p-5 rounded-lg">
                  <h3 className="text-lg font-semibold text-emerald-400 mb-3">
                    Financial Impact
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-zinc-400">Burn Rate</p>
                      <p className="text-emerald-300 font-mono font-bold">
                        {formatCurrency(
                          selectedIncident.impact.impact.burn_rate_per_minute
                        )}
                        /min
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Projected Savings</p>
                      <p className="text-emerald-300 font-mono font-bold">
                        {formatCurrency(
                          selectedIncident.impact.impact.projected_savings_usd
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Manual Loss</p>
                      <p className="text-orange-300 font-mono font-bold">
                        {formatCurrency(
                          selectedIncident.impact.impact
                            .estimated_manual_loss_usd
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Auto-SRE Loss</p>
                      <p className="text-cyan-300 font-mono font-bold">
                        {formatCurrency(
                          selectedIncident.impact.impact.auto_sre_loss_usd
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 pt-4 border-t border-emerald-900/50">
                    <div
                      className={`inline-block text-xs px-3 py-1 rounded-full border ${getConfidenceBadgeColor(
                        selectedIncident.impact.confidence.level
                      )}`}
                    >
                      Confidence:{' '}
                      {Math.round(selectedIncident.impact.confidence.score * 100)}
                      %
                    </div>
                  </div>
                </div>
              )}

              {/* Timeline */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                  Resolution Timeline
                </h3>
                <div className="space-y-3">
                  {PHASES.map((phase, idx) => (
                    <div key={idx} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <div className="w-3 h-3 rounded-full bg-cyan-500" />
                        {idx < PHASES.length - 1 && (
                          <div className="w-0.5 h-8 bg-zinc-800 my-1" />
                        )}
                      </div>
                      <div className="pb-4">
                        <p className="text-sm font-medium text-zinc-100">
                          {phase.step}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {phase.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 border border-zinc-800 p-8 rounded-lg text-center text-zinc-500">
              Select an incident to view details
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
