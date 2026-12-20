import React, { useState, useEffect } from 'react';
import {
  Activity,
  ShieldAlert,
  TrendingUp,
  Clock,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Loader,
  RefreshCw,
} from 'lucide-react';
import { SimulatedBadge } from './SimulatedBadge';
import {
  checkBusinessEngineHealth,
  fetchIncidentsWithImpact,
  fetchBusinessProfile,
  fetchImpactTrending,
  formatCurrency,
  IncidentWithImpact,
  ImpactTrend,
  BusinessProfile,
} from '../services/businessImpactService';

export interface SnapshotMeta {
  connected: boolean;
  freshness: string | null;
  generatedAt: string | null;
  servedAt: string | null;
  source: string | null;
}

export function MissionControlDashboard() {
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [incidents, setIncidents] = useState<IncidentWithImpact[]>([]);
  const [trends, setTrends] = useState<ImpactTrend[]>([]);
  const [engineHealthy, setEngineHealthy] = useState<boolean | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [snapshotSimulated, setSnapshotSimulated] = useState<boolean>(false);
  const [streamPublishFailures, setStreamPublishFailures] = useState<number>(0);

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

  const loadDashboardData = async () => {
    try {
      setLoading(true);
      setError(null);

      // Fetch snapshot from Laptop1 Gateway BFF
      const snapshotPromise = fetch('/api/system/snapshot')
        .then(async (res) => {
          if (!res.ok) return null;
          return await res.json();
        })
        .catch(() => null);

      const [profileData, incidentsData, trendsData, healthStatus, snapshotData] =
        await Promise.all([
          fetchBusinessProfile(),
          fetchIncidentsWithImpact(5),
          fetchImpactTrending(7),
          checkBusinessEngineHealth(),
          snapshotPromise,
        ]);

      setProfile(profileData);
      setIncidents(incidentsData || []);
      setTrends(trendsData || []);
      setEngineHealthy(healthStatus);

      if (snapshotData) {
        const isConnected = Boolean(snapshotData?.laptop1?.available);
        const freshness = snapshotData?.laptop1?.frontendData?.freshness || null;
        const generatedAt = snapshotData?.laptop1?.frontendData?.generatedAt || null;
        const servedAt = snapshotData?.meta?.servedAt || null;

        setSnapshotMeta({
          connected: isConnected,
          freshness,
          generatedAt,
          servedAt,
          source: 'Laptop1 Gateway Snapshot',
        });

        if (snapshotData.summary) {
          setSystemSummary(snapshotData.summary);
        } else {
          setSystemSummary(null);
        }
        setSnapshotSimulated(Boolean(snapshotData.simulated));
        setStreamPublishFailures(Number(snapshotData.stream_publish_failures || 0));
      } else {
        setSnapshotSimulated(false);
        setStreamPublishFailures(0);
        setSnapshotMeta({
          connected: false,
          freshness: null,
          generatedAt: null,
          servedAt: null,
          source: null,
        });
        setSystemSummary(null);
      }
    } catch (err) {
      setError('Failed to load authoritative dashboard data');
      console.error('Mission Control load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
    const interval = setInterval(loadDashboardData, 30000);
    return () => clearInterval(interval);
  }, []);

  const totalBurnRate = incidents.reduce(
    (sum, i) => sum + (i.impact?.impact.burn_rate_per_minute || 0),
    0
  );
  const totalSavings = incidents.reduce(
    (sum, i) => sum + (i.impact?.impact.projected_savings_usd || 0),
    0
  );

  const latestTrend = trends[trends.length - 1];

  if (loading && !snapshotMeta.connected && incidents.length === 0) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader className="w-8 h-8 animate-spin text-zinc-400" />
        <span className="ml-3 text-zinc-400 font-mono">Loading Mission Control...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-zinc-100">
      {/* Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-zinc-800 pb-4 gap-3">
        <div>
          <h1 className="text-3xl font-bold text-zinc-100 tracking-tight flex items-center gap-3">
            Mission Control
            <span className="text-xs font-normal px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono">
              LIVE GATEWAY SNAPSHOT
            </span>
            <SimulatedBadge
              simulated={Boolean(
                snapshotSimulated ||
                (systemSummary as any)?.simulated ||
                incidents.some((inc: any) => inc?.simulated)
              )}
            />
            {streamPublishFailures > 0 && (
              <span
                data-testid="stream-incomplete-warning"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 font-mono text-xs font-medium"
              >
                live stream incomplete — {streamPublishFailures} events lost
              </span>
            )}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Global system health overview and authoritative incident intelligence
          </p>
        </div>

        {/* Status Badges */}
        <div className="flex items-center gap-2 flex-wrap font-mono text-xs">
          {/* Autonomy Badge: UNAVAILABLE (No authoritative backend proof of full autonomy) */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-800/80 border border-zinc-700 text-zinc-400 font-bold">
            <Zap className="w-3.5 h-3.5 text-zinc-500" />
            AUTONOMY: UNAVAILABLE
          </div>

          {/* Business Engine Health */}
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold ${
              engineHealthy
                ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                : 'bg-red-500/10 border border-red-500/20 text-red-400'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {engineHealthy ? 'BI ENGINE: ONLINE' : 'BI ENGINE: OFFLINE'}
          </div>

          <button
            onClick={loadDashboardData}
            disabled={loading}
            className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold border border-zinc-700 flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {/* Snapshot Metadata Banner */}
      <div className={`p-3.5 rounded-lg border flex flex-wrap items-center justify-between text-xs gap-3 ${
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
        <div className="bg-red-950/20 border border-red-900/50 p-3 rounded-lg text-red-400 text-sm">
          {error}
        </div>
      )}

      {/* System Health Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* System Health Card (Authoritative from Snapshot) */}
        <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-xl flex flex-col justify-between hover:border-zinc-700 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-zinc-400 text-sm font-medium">
              System Health
            </span>
            <Activity className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-zinc-100 font-mono">
              {systemSummary?.healthScore !== null && systemSummary?.healthScore !== undefined
                ? `${systemSummary.healthScore}%`
                : 'UNAVAILABLE'}
            </div>
            <div className="text-xs text-emerald-500 mt-1 flex items-center gap-1 font-mono">
              {systemSummary
                ? `${systemSummary.healthyServiceCount}/${systemSummary.serviceCount} Services Healthy`
                : 'Gateway snapshot score'}
            </div>
          </div>
        </div>

        {/* Recent Incidents Card (Renamed from Active Incidents) */}
        <div className="bg-red-950/20 border border-red-900/50 p-5 rounded-xl flex flex-col justify-between shadow-[0_0_15px_rgba(239,68,68,0.05)] hover:border-red-900 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-red-400 text-sm font-medium">
              Recent Incidents
            </span>
            <ShieldAlert className="w-5 h-5 text-red-500 animate-pulse" />
          </div>
          <div>
            <div className="text-3xl font-bold text-red-400 font-mono">
              {incidents.length} Recorded
            </div>
            <div className="text-xs text-red-500/80 mt-1 font-mono">
              {incidents.length > 0
                ? `${incidents.filter(i => i.severity === 'P1' || i.severity === 'CRITICAL' || i.severity === 'HIGH').length} High/P1 Severity`
                : 'No recent incidents'}
            </div>
          </div>
        </div>

        {/* Current Burn Rate Card (Projected Financial Model) */}
        <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-xl flex flex-col justify-between hover:border-zinc-700 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-zinc-400 text-sm font-medium">
              Burn Rate (Projected)
            </span>
            <TrendingUp className="w-5 h-5 text-orange-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-zinc-100 font-mono">
              {formatCurrency(totalBurnRate)}
              <span className="text-sm text-zinc-500">/min</span>
            </div>
            <div className="text-xs text-zinc-500 mt-1 font-mono">
              PROJECTED / FINANCIAL MODEL
            </div>
          </div>
        </div>

        {/* Projected Savings Card */}
        <div className="bg-emerald-950/20 border border-emerald-900/50 p-5 rounded-xl flex flex-col justify-between hover:border-emerald-900 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-emerald-400 text-sm font-medium">
              Projected Savings
            </span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-emerald-400 font-mono">
              {formatCurrency(totalSavings)}
            </div>
            <div className="text-xs text-emerald-500 mt-1 font-mono">
              ESTIMATED (FINANCIAL MODEL)
            </div>
          </div>
        </div>
      </section>

      {/* Recent Incidents */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-zinc-100 flex items-center justify-between">
          <span>Recent Incidents ({incidents.length})</span>
          <span className="text-xs font-mono font-normal text-zinc-500">
            Authoritative Records
          </span>
        </h2>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          {incidents.length === 0 ? (
            <div className="p-6 text-center text-zinc-400 font-mono text-sm">
              No recent incidents recorded
            </div>
          ) : (
            <div className="divide-y divide-zinc-800">
              {incidents.slice(0, 5).map((incident) => (
                <div
                  key={incident.incident_id}
                  className="p-4 hover:bg-zinc-800/50 transition-colors"
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-start gap-3">
                      {incident.severity === 'P1' || incident.severity === 'CRITICAL' ? (
                        <ShieldAlert className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-yellow-500 mt-0.5 flex-shrink-0" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-zinc-100">
                          {incident.title}
                        </p>
                        <p className="text-xs text-zinc-500 font-mono">
                          {incident.service_type} • INCIDENT ID: {incident.incident_id}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs px-2.5 py-1 rounded font-mono uppercase font-bold ${
                        incident.severity === 'P1' || incident.severity === 'CRITICAL'
                          ? 'text-red-400 bg-red-400/10 border border-red-500/20'
                          : 'text-amber-400 bg-amber-400/10 border border-amber-500/20'
                      }`}
                    >
                      {incident.severity}
                    </span>
                  </div>
                  {incident.impact && (
                    <div className="ml-7 text-xs text-zinc-500 space-y-1 font-mono">
                      <div>
                        Burn Rate:{' '}
                        <span className="text-orange-400 font-bold">
                          {formatCurrency(
                            incident.impact.impact.burn_rate_per_minute
                          )}
                          /min
                        </span>
                      </div>
                      <div>
                        Projected Savings:{' '}
                        <span className="text-emerald-400 font-bold">
                          {formatCurrency(
                            incident.impact.impact.projected_savings_usd
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Trend Summary (Projected Financial Models) */}
      {latestTrend && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-zinc-100 flex items-center justify-between">
            <span>7-Day Financial Impact Trend</span>
            <span className="text-xs font-mono font-normal text-zinc-500">
              PROJECTED / FINANCIAL MODEL
            </span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Avg Burn Rate (Projected)</p>
              <p className="text-2xl font-bold text-zinc-100">
                {formatCurrency(latestTrend.average_burn_rate)}
                <span className="text-sm text-zinc-500">/min</span>
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Total Projected Savings</p>
              <p className="text-2xl font-bold text-emerald-400">
                {formatCurrency(latestTrend.total_projected_savings)}
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Incident Count (7-Day)</p>
              <p className="text-2xl font-bold text-zinc-100">
                {latestTrend.incident_count}
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
