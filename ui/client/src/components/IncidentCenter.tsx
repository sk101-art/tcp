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
import { FreshnessBadge } from './FreshnessBadge';
import { useLiveSnapshot } from '../hooks/useLiveSnapshot';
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

function IncidentFreshness() {
  const { snapshot, ageSeconds, isStale } = useLiveSnapshot();
  return <FreshnessBadge measuredAt={snapshot?.as_of} ageSeconds={ageSeconds} stale={isStale} />;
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
        return 'text-[#A63D2A] bg-red-400/10 border-red-500/20';
      case 'HIGH':
      case 'P2':
        return 'text-orange-400 bg-orange-400/10 border-orange-500/20';
      default:
        return 'text-[#8A5D0B] bg-amber-400/10 border-amber-500/20';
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
        <Loader className="w-8 h-8 animate-spin text-[var(--ink-2)]" />
        <span className="ml-3 text-[var(--ink-2)] font-mono">Loading authoritative incident record...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-7xl">
      {/* Header */}
      <div className="border-b border-[var(--line-1)] pb-4 flex flex-col md:flex-row justify-between items-start md:items-end gap-2">
        <div>
          <h1 className="text-3xl font-bold text-[var(--ink-1)] tracking-tight flex items-center gap-3">
            Incident Center
            <SimulatedBadge simulated={Boolean((detail as any)?.simulated)} />
            <IncidentFreshness />
            {Number((detail as any)?.stream_publish_failures || 0) > 0 && (
              <span
                data-testid="stream-incomplete-warning"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-[#8A5D0B] border border-amber-500/40 font-mono text-xs font-medium"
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
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 bg-[var(--surface-1)] border border-[var(--line-1)] px-3 py-1.5 rounded-lg">
            <span>Source: <strong className="text-[var(--ink-2)]">{detail.source}</strong></span>
            <span>•</span>
            <span className="text-[var(--cobalt)] font-bold uppercase">{detail.freshness}</span>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-4 rounded-lg space-y-3">
        <div className="flex flex-col md:flex-row gap-3 font-mono text-sm">
          {/* Search */}
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search incidents by ID, service..."
              className="w-full pl-10 pr-4 py-2 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg text-[var(--ink-1)] placeholder-zinc-500 focus:outline-none focus:border-[var(--cobalt)] font-sans"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {/* Status Filter */}
          <select
            className="px-3 py-2 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg text-[var(--ink-1)] focus:outline-none focus:border-[var(--cobalt)]"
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
            className="px-3 py-2 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg text-[var(--ink-1)] focus:outline-none focus:border-[var(--cobalt)]"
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
        <div className="lg:col-span-1 bg-[var(--surface-1)] border border-[var(--line-1)] rounded-lg overflow-hidden flex flex-col h-[650px]">
          <div className="p-4 border-b border-[var(--line-1)] bg-[var(--surface-1)] flex justify-between items-center">
            <h2 className="font-semibold text-[var(--ink-1)] font-mono">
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
                    className={`w-full text-left p-3.5 transition-colors hover:bg-[var(--surface-1)] ${
                      selectedId === incident.incident_id
                        ? 'bg-[var(--surface-1)] border-l-2 border-[var(--cobalt)]'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-sm font-medium text-[var(--ink-1)] truncate flex-1 font-mono">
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
                    <p className="text-xs text-[var(--ink-2)] truncate mb-1">
                      {incident.service_type}
                    </p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                      <span>{incident.duration_minutes}m duration</span>
                      <span className="uppercase text-[var(--ink-2)]">{incident.status}</span>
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
            <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-12 rounded-lg flex flex-col items-center justify-center h-[650px]">
              <Loader className="w-8 h-8 animate-spin text-[var(--cobalt)] mb-3" />
              <span className="text-[var(--ink-2)] font-mono text-sm">Fetching incident detail & evidence...</span>
            </div>
          ) : selectedIncident ? (
            <div className="space-y-4">
              {/* Header Card */}
              <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-5 rounded-lg space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-xl font-bold text-[var(--ink-1)] font-mono">
                      {selectedIncident.incident_id}
                    </h2>
                    <p className="text-sm text-[var(--ink-2)] mt-0.5">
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

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono pt-3 border-t border-[var(--line-1)]">
                  <div>
                    <p className="text-zinc-500 mb-0.5">Logical Target</p>
                    <p className="text-[var(--cobalt)] font-bold truncate">
                      {detail?.targetService || 'UNAVAILABLE'}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Physical Target</p>
                    <p className="text-[var(--ink-2)] font-bold text-[11px]">
                      UNAVAILABLE (LOGICAL ONLY)
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Duration</p>
                    <p className="text-[var(--ink-1)] font-medium">
                      {selectedIncident.duration_minutes} minutes
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 mb-0.5">Terminal Outcome</p>
                    <p className="text-[var(--ink-2)] font-bold text-[11px] bg-[var(--surface-1)] border border-[var(--line-1)]/50 px-2 py-0.5 rounded inline-block">
                      UNKNOWN / UNAVAILABLE
                    </p>
                  </div>
                </div>

                <div className="text-[11px] font-mono text-zinc-500 bg-[var(--surface-2)] p-2.5 rounded border border-[var(--line-1)]/80 flex items-center justify-between">
                  <span>External Reporting Status: <strong className="text-[var(--ink-2)]">{selectedIncident.status}</strong> (Business Impact Engine)</span>
                  <span className="text-[10px] text-[#8A5D0B]/90 font-bold">NOT Auto-SRE Attestation State</span>
                </div>
              </div>

              {/* Confidence Matrix */}
              <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-4 rounded-lg">
                <h3 className="text-xs font-mono font-semibold text-[var(--ink-2)] uppercase tracking-wider mb-3">
                  Confidence Matrix
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                  <div className="bg-[var(--surface-2)] p-3 rounded border border-[var(--line-1)]">
                    <p className="text-zinc-500 mb-1">Diagnosis Confidence</p>
                    <p className="text-[var(--ink-2)] font-bold">UNAVAILABLE</p>
                    <p className="text-[10px] text-zinc-600 mt-1">No score exposed</p>
                  </div>
                  <div className="bg-[var(--surface-2)] p-3 rounded border border-[var(--line-1)]">
                    <p className="text-zinc-500 mb-1">Action Confidence</p>
                    <p className="text-[var(--ink-2)] font-bold">UNAVAILABLE</p>
                    <p className="text-[10px] text-zinc-600 mt-1">No score exposed</p>
                  </div>
                  <div className="bg-[var(--surface-2)] p-3 rounded border border-[var(--line-1)]">
                    <p className="text-zinc-500 mb-1">Financial Model Confidence</p>
                    {selectedIncident.impact ? (
                      <div>
                        <p className="text-[#2F7F5F] font-bold">
                          {Math.round(selectedIncident.impact.confidence.score * 100)}% ({selectedIncident.impact.confidence.level})
                        </p>
                        <p className="text-[10px] text-emerald-500/80 mt-1">PROJECTED FINANCIAL MODEL</p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[var(--ink-2)] font-bold">UNAVAILABLE</p>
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
                    <h3 className="text-md font-semibold text-[#2F7F5F]">
                      Financial Impact Summary
                    </h3>
                    <span className="text-[10px] font-mono font-bold text-emerald-500 border border-emerald-800/60 px-2 py-0.5 rounded bg-emerald-950/40">
                      PROJECTED / FINANCIAL MODEL
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                    <div>
                      <p className="text-[var(--ink-2)]">Burn Rate</p>
                      <p className="text-[#2F7F5F] font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.burn_rate_per_minute)}/min
                      </p>
                    </div>
                    <div>
                      <p className="text-[var(--ink-2)]">Projected Savings</p>
                      <p className="text-[#2F7F5F] font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.projected_savings_usd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[var(--ink-2)]">Estimated Manual Loss</p>
                      <p className="text-orange-300 font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.estimated_manual_loss_usd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[var(--ink-2)]">Auto-SRE Loss</p>
                      <p className="text-[var(--cobalt)] font-bold text-sm">
                        {formatCurrency(selectedIncident.impact.impact.auto_sre_loss_usd)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Authoritative Lifecycle Timeline */}
              <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-5 rounded-lg space-y-4">
                <div className="flex items-center justify-between border-b border-[var(--line-1)] pb-3">
                  <h3 className="text-lg font-semibold text-[var(--ink-1)]">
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
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 1 — Anomaly Detection
                        </p>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${
                            phase1Proved
                              ? 'text-[#2F7F5F] bg-emerald-400/10 border border-emerald-500/20'
                              : 'text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]'
                          }`}
                        >
                          {phase1Proved ? 'COMPLETED' : 'UNAVAILABLE'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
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
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 2 — Evidence Collection
                        </p>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${
                            phase2Proved
                              ? 'text-[#2F7F5F] bg-emerald-400/10 border border-emerald-500/20'
                              : 'text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]'
                          }`}
                        >
                          {phase2Proved ? 'COMPLETED' : 'UNAVAILABLE'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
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
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 3 — Multi-Agent RCA & Debate
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
                        NO DEBATE RECORD • Multi-agent debate transcript and consensus data are not exposed in this snapshot API.
                      </p>
                    </div>
                  </div>

                  {/* RL Advisory */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          RL Policy Advisory
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
                        ADVISORY DATA NOT EXPOSED • Policy recommendation data is not present. RL guidance is advisory only and never constitutes authorization.
                      </p>
                    </div>
                  </div>

                  {/* Phase 4: Shadow Validation */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 4 — Shadow Validation
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
                        NO SHADOW VERIFICATION RECORD • Safe sandbox testing records are unavailable in snapshot.
                      </p>
                    </div>
                  </div>

                  {/* Phase 5: Remediation Execution */}
                  <div className="flex gap-3 items-start">
                    <div className="mt-0.5">
                      <HelpCircle className="w-5 h-5 text-zinc-600" />
                    </div>
                    <div className="flex-1 pb-3 border-b border-[var(--line-1)]/60">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 5 — Remediation Execution
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
                        NO EXECUTION RECORD • Remediation action execution attestation unavailable in backend record.
                      </p>

                      {/* Explicit Chaos Injection Context Disclaimer */}
                      {detail?.injectedChaosContext?.activeInfrastructureMutations && (
                        <div className="mt-2 p-3 bg-amber-950/20 border border-amber-800/40 rounded-lg text-xs font-mono text-[#8A5D0B]">
                          <div className="font-bold flex items-center gap-1.5 text-[#8A5D0B]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            CHAOS INJECTION MUTATION (FAULT SIMULATION)
                          </div>
                          <p className="mt-1 text-[#8A5D0B]/90 font-sans">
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
                        <p className="text-sm font-bold text-[var(--ink-1)]">
                          Phase 6 — Recovery Verification
                        </p>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase text-[var(--ink-2)] bg-[var(--surface-1)] border border-[var(--line-1)]">
                          UNAVAILABLE
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-2)] mt-1 font-sans">
                        NO RECOVERY VERIFICATION RECORD • Pipeline recovery attestation unavailable in backend record.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Authoritative Evidence Explorer */}
              <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-5 rounded-lg space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--line-1)] pb-3">
                  <h3 className="text-lg font-semibold text-[var(--ink-1)] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[var(--cobalt)]" />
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
                        className="bg-[var(--surface-2)] border border-[var(--line-1)]/80 p-3 rounded space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[var(--ink-2)] text-[11px]">
                          <span className="font-bold text-[var(--cobalt)] uppercase">
                            {item.type}
                          </span>
                          <span>{item.timestamp ? new Date(item.timestamp).toUTCString() : 'N/A'}</span>
                        </div>
                        <p className="text-[var(--ink-1)] font-sans text-xs">
                          {item.summary}
                        </p>
                        {typeof item.value === 'string' && (
                          <pre className="bg-[var(--surface-1)] p-2 rounded text-[11px] text-[var(--ink-2)] overflow-x-auto max-h-32">
                            {item.value}
                          </pre>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-zinc-500 border-t border-[var(--line-1)] pt-1">
                          <span>Source: <strong>{item.source}</strong></span>
                          {item.metadata?.traceId && (
                            <span>Trace ID: <strong className="text-[var(--ink-2)]">{item.metadata.traceId}</strong></span>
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
            <div className="bg-[var(--surface-1)] border border-[var(--line-1)] p-12 rounded-lg text-center text-zinc-500 font-mono">
              Select an incident record to inspect authoritative details
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
