import React, { useState, useEffect } from 'react';
import {
  Search,
  AlertTriangle,
  CheckCircle2,
  Loader,
  Zap,
  HelpCircle,
  FileText,
} from 'lucide-react';
import { SimulatedBadge } from './SimulatedBadge';
import {
  fetchIncidentsWithImpact,
  formatCurrency,
  IncidentWithImpact,
} from '../services/businessImpactService';

interface LogSample {
  timestamp: string;
  level: string;
  content: string;
  traceId: string | null;
  spanId: string | null;
}

interface MetricSnapshot {
  timestamp: string;
  cpuPercent: number;
  memoryUsageBytes: number | null;
  memoryUsagePercent: number | null;
}

interface IncidentDetailData {
  id: string;
  targetService: string;
  severity: string;
  priorityScore: number;
  occurrenceCount: number;
  earliestTimestamp: string | null;
  latestTimestamp: string | null;
  systemContext?: {
    objective: string | null;
    environment: string | null;
    currentHealthScore: number | null;
    activeWarnings: number;
  };
  infrastructureTopology?: {
    role: string | null;
    downstreamDependencies: string[];
    exposedPorts: string[];
  };
  serviceHealthStatus?: {
    dockerStatus: string;
    healthCheck: string;
    dependencyStates: Record<string, string>;
  };
  telemetryEvidence?: {
    logClusterTemplate: string;
    logSamples: LogSample[];
    metricsSnapshot: MetricSnapshot[];
  };
  injectedChaosContext?: {
    activeInfrastructureMutations: string;
  };
  source: string;
  generatedAt: string | null;
  servedAt: string;
  freshness: string;
}

interface EvidenceItem {
  evidenceId: string;
  type: 'log_template' | 'log_sample' | 'metric_snapshot' | 'chaos_context';
  timestamp: string | null;
  service: string;
  summary: string;
  value: any;
  source: string;
  metadata: Record<string, any>;
}

interface EvidenceData {
  incidentId: string;
  evidence: EvidenceItem[];
  count: number;
  source: string;
  generatedAt: string | null;
  servedAt: string;
  freshness: string;
}

export function IncidentCenter() {
  const [incidents, setIncidents] = useState<IncidentWithImpact[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [detail, setDetail] = useState<IncidentDetailData | null>(null);
  const [evidence, setEvidence] = useState<EvidenceData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Load incidents list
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

  // Fetch detailed incident record and evidence when selection changes
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setEvidence(null);
      return;
    }

    let isMounted = true;
    setDetailLoading(true);

    Promise.all([
      fetch(`/api/incidents/${selectedId}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch(`/api/incidents/${selectedId}/evidence`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([detailRes, evidenceRes]) => {
      if (isMounted) {
        setDetail(detailRes);
        setEvidence(evidenceRes);
        setDetailLoading(false);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [selectedId]);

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

  const getSeverityBadgeColor = (severity: string) => {
    const norm = severity.toUpperCase();
    switch (norm) {
      case 'CRITICAL':
      case 'P1':
        return 'text-red-400 bg-red-400/10 border-red-500/20';
      case 'HIGH':
      case 'P2':
        return 'text-orange-400 bg-orange-400/10 border-orange-500/20';
      default:
        return 'text-amber-400 bg-amber-400/10 border-amber-500/20';
    }
  };

  // Phase proof evaluations
  const phase1Proved =
    Boolean(detail?.telemetryEvidence?.logClusterTemplate) ||
    (detail?.telemetryEvidence?.metricsSnapshot?.length ?? 0) > 0 ||
    (detail?.telemetryEvidence?.logSamples?.length ?? 0) > 0;

  const phase2Proved =
    (detail?.telemetryEvidence?.logSamples?.length ?? 0) > 0 ||
    (detail?.telemetryEvidence?.metricsSnapshot?.length ?? 0) > 0;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader className="w-8 h-8 animate-spin text-zinc-400" />
        <span className="ml-3 text-zinc-400 font-mono">Loading authoritative incident record...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-7xl">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4 flex flex-col md:flex-row justify-between items-start md:items-end gap-2">
        <div>
          <h1 className="text-3xl font-bold text-zinc-100 tracking-tight flex items-center gap-3">
            Incident Center
            <SimulatedBadge simulated={Boolean((detail as any)?.simulated)} />
            {Number((detail as any)?.stream_publish_failures || 0) > 0 && (
              <span
                data-testid="stream-incomplete-warning"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 font-mono text-xs font-medium"
              >
                live stream incomplete — {Number((detail as any)?.stream_publish_failures)} events lost
              </span>
            )}
          </h1>
          <p className="text-sm text-zinc-500 mt-1 font-mono">
            Authoritative Laptop1 incident record & evidence-backed lifecycle
          </p>
        </div>
        {detail && (
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-lg">
            <span>Source: <strong className="text-zinc-300">{detail.source}</strong></span>
            <span>•</span>
            <span className="text-cyan-400 font-bold uppercase">{detail.freshness}</span>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg space-y-3">
        <div className="flex flex-col md:flex-row gap-3 font-mono text-sm">
          {/* Search */}
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search incidents by ID, service..."
              className="w-full pl-10 pr-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-cyan-500 font-sans"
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
            <option value="">All Reporting Statuses</option>
            <option value="RESOLVED">Resolved (Business Engine)</option>
            <option value="EXECUTING">Executing (Business Engine)</option>
            <option value="BLOCKED">Blocked (Business Engine)</option>
          </select>

          {/* Severity Filter */}
          <select
            className="px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 focus:outline-none focus:border-cyan-500"
            value={severityFilter || ''}
            onChange={(e) => setSeverityFilter(e.target.value || null)}
          >
            <option value="">All Severities</option>
            <option value="CRITICAL">CRITICAL / P1</option>
            <option value="HIGH">HIGH / P2</option>
            <option value="MEDIUM">MEDIUM / P3</option>
            <option value="LOW">LOW</option>
          </select>
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Incident List */}
        <div className="lg:col-span-1 bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden flex flex-col h-[650px]">
          <div className="p-4 border-b border-zinc-800 bg-zinc-800/50 flex justify-between items-center">
            <h2 className="font-semibold text-zinc-100 font-mono">
              Recorded Incidents ({filtered.length})
            </h2>
            <span className="text-[10px] font-mono text-zinc-500 uppercase">
              Authoritative BFF
            </span>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-zinc-500 font-mono text-sm">
                No matching incidents found
              </div>
            ) : (
              <div className="divide-y divide-zinc-800">
                {filtered.map((incident) => (
                  <button
                    key={incident.incident_id}
                    onClick={() => setSelectedId(incident.incident_id)}
                    className={`w-full text-left p-3.5 transition-colors hover:bg-zinc-800/50 ${
                      selectedId === incident.incident_id
                        ? 'bg-zinc-800/80 border-l-2 border-cyan-500'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-sm font-medium text-zinc-100 truncate flex-1 font-mono">
                        {incident.incident_id}
                      </p>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold border flex-shrink-0 uppercase ${getSeverityBadgeColor(
                          incident.severity
                        )}`}
                      >
                        {incident.severity}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mb-1">
                      {incident.service_type}
                    </p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                      <span>{incident.duration_minutes}m duration</span>
                      <span className="uppercase text-zinc-400">{incident.status}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Detail View */}
        <div className="lg:col-span-2 space-y-4">
          {detailLoading ? (
            <div className="bg-zinc-900 border border-zinc-800 p-12 rounded-lg flex flex-col items-center justify-center h-[650px]">
              <Loader className="w-8 h-8 animate-spin text-cyan-500 mb-3" />
              <span className="text-zinc-400 font-mono text-sm">Fetching incident detail & evidence...</span>
            </div>
          ) : selectedIncident ? (
            <div className="space-y-4">
              {/* Header Card */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-xl font-bold text-zinc-100 font-mono">
                      {selectedIncident.incident_id}
                    </h2>
                    <p className="text-sm text-zinc-400 mt-0.5">
                      {selectedIncident.title}
                    </p>
                  </div>
                  <span
                    className={`text-xs px-3 py-1 rounded font-mono font-bold border uppercase ${getSeverityBadgeColor(
                      selectedIncident.severity
                    )}`}
                  >
                    {selectedIncident.severity}
                  </span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono pt-3 border-t border-zinc-800">
                  <div>
                    <p className="text-zinc-500 mb-0.5">Logical Target</p>
                    <p className="text-cyan-400 font-bold truncate">
                      {detail?.targetService || 'UNAVAILABLE'}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Physical Target</p>
                    <p className="text-zinc-400 font-bold text-[11px]">
                      UNAVAILABLE (LOGICAL ONLY)
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Duration</p>
                    <p className="text-zinc-200 font-medium">
                      {selectedIncident.duration_minutes} minutes
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Terminal Outcome</p>
                    <p className="text-zinc-400 font-bold text-[11px] bg-zinc-800 border border-zinc-700/50 px-2 py-0.5 rounded inline-block">
                      UNKNOWN / UNAVAILABLE
                    </p>
                  </div>
                </div>

                <div className="text-[11px] font-mono text-zinc-500 bg-zinc-950/60 p-2.5 rounded border border-zinc-800/80 flex items-center justify-between">
                  <span>External Reporting Status: <strong className="text-zinc-300">{selectedIncident.status}</strong> (Business Impact Engine)</span>
                  <span className="text-[10px] text-amber-400/90 font-bold">NOT Auto-SRE Attestation State</span>
                </div>
              </div>

              {/* Confidence Matrix */}
              <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
                <h3 className="text-xs font-mono font-semibold text-zinc-400 uppercase tracking-wider mb-3">
                  Confidence Matrix
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                  <div className="bg-zinc-950 p-3 rounded border border-zinc-800">
                    <p className="text-zinc-500 mb-1">Diagnosis Confidence</p>
                    <p className="text-zinc-400 font-bold">UNAVAILABLE</p>
                    <p className="text-[10px] text-zinc-600 mt-1">No score exposed</p>
                  </div>
                  <div className="bg-zinc-950 p-3 rounded border border-zinc-800">
                    <p className="text-zinc-500 mb-1">Action Confidence</p>
                    <p className="text-zinc-400 font-bold">UNAVAILABLE</p>
                    <p className="text-[10px] text-zinc-600 mt-1">No score exposed</p>
                  </div>
                  <div className="bg-zinc-950 p-3 rounded border border-zinc-800">
                    <p className="text-zinc-500 mb-1">Financial Model Confidence</p>
                    {selectedIncident.impact ? (
                      <div>
                        <p className="text-emerald-400 font-bold">
                          {Math.round(selectedIncident.impact.confidence.score * 100)}% ({selectedIncident.impact.confidence.level})
                        </p>
                        <p className="text-[10px] text-emerald-500/80 mt-1">PROJECTED FINANCIAL MODEL</p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-zinc-400 font-bold">UNAVAILABLE</p>
                        <p className="text-[10px] text-zinc-600 mt-1">Not calculated</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Business Financial Impact (Projected Model) */}
              {selectedIncident.impact && (
                <div className="bg-emerald-950/20 border border-emerald-900/50 p-5 rounded-lg">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-md font-semibold text-emerald-400">
                      Financial Impact Summary
                    </h3>
                    <span className="text-[10px] font-mono font-bold text-emerald-500 border border-emerald-800/60 px-2 py-0.5 rounded bg-emerald-950/40">
                      PROJECTED / FINANCIAL MODEL
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                    <div>
                      <p className="text-zinc-400">Burn Rate</p>
                      <p className="text-emerald-300 font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.burn_rate_per_minute)}/min
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Projected Savings</p>
                      <p className="text-emerald-300 font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.projected_savings_usd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Estimated Manual Loss</p>
                      <p className="text-orange-300 font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.estimated_manual_loss_usd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-400">Auto-SRE Loss</p>
                      <p className="text-cyan-300 font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.auto_sre_loss_usd)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Authoritative Lifecycle Timeline */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <h3 className="text-lg font-semibold text-zinc-100">
                    Lifecycle Timeline
                  </h3>
                  <span className="text-xs font-mono text-zinc-500">
                    Authoritative Proofs Only
                  </span>
                </div>

                <div className="space-y-4 font-mono">
                  {/* Phase 1: Anomaly Detection */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      {phase1Proved ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      ) : (
                        <HelpCircle className="w-5 h-5 text-zinc-600" />
                      )}
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 1 — Anomaly Detection
                        </p>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${
                            phase1Proved
                              ? 'text-emerald-400 bg-emerald-400/10 border border-emerald-500/20'
                              : 'text-zinc-400 bg-zinc-800 border border-zinc-700'
                          }`}
                        >
                          {phase1Proved ? 'COMPLETED' : 'UNAVAILABLE'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        {phase1Proved
                          ? `Drain3 Log Cluster: "${detail?.telemetryEvidence?.logClusterTemplate || 'Telemetry pattern mined'}"`
                          : 'No anomaly detection telemetry evidence recorded.'}
                      </p>
                      <p className="text-[10px] text-zinc-500 mt-1 font-mono">
                        Source: {phase1Proved ? 'processed_incidents.json (Drain3 Log Mining)' : 'Unavailable in Snapshot'}
                      </p>
                    </div>
                  </div>

                  {/* Phase 2: Evidence Collection */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      {phase2Proved ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      ) : (
                        <HelpCircle className="w-5 h-5 text-zinc-600" />
                      )}
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 2 — Evidence Collection
                        </p>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${
                            phase2Proved
                              ? 'text-emerald-400 bg-emerald-400/10 border border-emerald-500/20'
                              : 'text-zinc-400 bg-zinc-800 border border-zinc-700'
                          }`}
                        >
                          {phase2Proved ? 'COMPLETED' : 'UNAVAILABLE'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        {phase2Proved
                          ? `Gathered ${detail?.telemetryEvidence?.logSamples?.length || 0} log samples and ${detail?.telemetryEvidence?.metricsSnapshot?.length || 0} metric snapshots.`
                          : 'No telemetry evidence samples recorded.'}
                      </p>
                      <p className="text-[10px] text-zinc-500 mt-1 font-mono">
                        Source: {phase2Proved ? 'continuous_telemetry.py' : 'Unavailable in Snapshot'}
                      </p>
                    </div>
                  </div>

                  {/* Phase 3: Multi-Agent RCA / Debate */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 3 — Multi-Agent RCA & Debate
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-zinc-400 bg-zinc-800 border border-zinc-700">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        NO DEBATE RECORD • Multi-agent debate transcript and consensus data are not exposed in this snapshot API.
                      </p>
                    </div>
                  </div>

                  {/* RL Advisory */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          RL Policy Advisory
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-zinc-400 bg-zinc-800 border border-zinc-700">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        ADVISORY DATA NOT EXPOSED • Policy recommendation data is not present. RL guidance is advisory only and never constitutes authorization.
                      </p>
                    </div>
                  </div>

                  {/* Phase 4: Shadow Validation */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 4 — Shadow Validation
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-zinc-400 bg-zinc-800 border border-zinc-700">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        NO SHADOW VERIFICATION RECORD • Safe sandbox testing records are unavailable in snapshot.
                      </p>
                    </div>
                  </div>

                  {/* Phase 5: Remediation Execution */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 5 — Remediation Execution
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-zinc-400 bg-zinc-800 border border-zinc-700">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        NO EXECUTION RECORD • Remediation action execution attestation unavailable in backend record.
                      </p>

                      {/* Explicit Chaos Injection Context Disclaimer */}
                      {detail?.injectedChaosContext?.activeInfrastructureMutations && (
                        <div className="mt-2 p-3 bg-amber-950/20 border border-amber-800/40 rounded-lg text-xs font-mono text-amber-300">
                          <div className="font-bold flex items-center gap-1.5 text-amber-400">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            CHAOS INJECTION MUTATION (FAULT SIMULATION)
                          </div>
                          <p className="mt-1 text-amber-200/90 font-sans">
                            {detail.injectedChaosContext.activeInfrastructureMutations}
                          </p>
                          <p className="mt-1 text-[10px] text-amber-500 font-mono">
                            Source: chaos_orchestrator.py (Correlated Chaos Context, NOT Remediation Execution)
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Phase 6: Verification & Resolution */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-zinc-200">
                          Phase 6 — Recovery Verification
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-zinc-400 bg-zinc-800 border border-zinc-700">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-sans">
                        NO RECOVERY VERIFICATION RECORD • Pipeline recovery attestation unavailable in backend record.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Authoritative Evidence Explorer */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <h3 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-cyan-400" />
                    Evidence Explorer
                  </h3>
                  <span className="text-xs font-mono text-zinc-500">
                    GET /api/incidents/:id/evidence ({evidence?.count || 0} items)
                  </span>
                </div>

                {evidence && evidence.evidence.length > 0 ? (
                  <div className="space-y-3 font-mono text-xs">
                    {evidence.evidence.map((item, idx) => (
                      <div
                        key={item.evidenceId || idx}
                        className="bg-zinc-950 border border-zinc-800/80 p-3 rounded space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-zinc-400 text-[11px]">
                          <span className="font-bold text-cyan-400 uppercase">
                            {item.type}
                          </span>
                          <span>{item.timestamp ? new Date(item.timestamp).toUTCString() : 'N/A'}</span>
                        </div>
                        <p className="text-zinc-200 font-sans text-xs">
                          {item.summary}
                        </p>
                        {typeof item.value === 'string' && (
                          <pre className="bg-zinc-900 p-2 rounded text-[11px] text-zinc-300 overflow-x-auto max-h-32">
                            {item.value}
                          </pre>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-zinc-500 border-t border-zinc-900 pt-1">
                          <span>Source: <strong>{item.source}</strong></span>
                          {item.metadata?.traceId && (
                            <span>Trace ID: <strong className="text-zinc-400">{item.metadata.traceId}</strong></span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-zinc-500 font-mono text-xs">
                    No evidence items returned for this incident record
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 border border-zinc-800 p-12 rounded-lg text-center text-zinc-500 font-mono">
              Select an incident record to inspect authoritative details
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
