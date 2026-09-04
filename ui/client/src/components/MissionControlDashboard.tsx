import React, { useState, useEffect } from 'react';
import {
  Activity,
  ShieldAlert,
  TrendingUp,
  Clock,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Database,
  Loader,
} from 'lucide-react';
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

export function MissionControlDashboard() {
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [incidents, setIncidents] = useState<IncidentWithImpact[]>([]);
  const [trends, setTrends] = useState<ImpactTrend[]>([]);
  const [engineHealthy, setEngineHealthy] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadDashboardData = async () => {
      try {
        setLoading(true);
        setError(null);

        const [profileData, incidentsData, trendsData, healthStatus] =
          await Promise.all([
            fetchBusinessProfile(),
            fetchIncidentsWithImpact(5),
            fetchImpactTrending(7),
            checkBusinessEngineHealth(),
          ]);

        setProfile(profileData);
        setIncidents(incidentsData || []);
        setTrends(trendsData || []);
        setEngineHealthy(healthStatus);
      } catch (err) {
        setError('Failed to load dashboard data');
        console.error('Dashboard load error:', err);
      } finally {
        setLoading(false);
      }
    };

    loadDashboardData();
    const interval = setInterval(loadDashboardData, 30000);
    return () => clearInterval(interval);
  }, []);

  const criticalIncidents = incidents.filter((i) => i.severity === 'P1').length;
  const resolvedIncidents = incidents.filter(
    (i) => i.status === 'RESOLVED'
  ).length;
  const totalBurnRate = incidents.reduce(
    (sum, i) => sum + (i.impact?.impact.burn_rate_per_minute || 0),
    0
  );
  const totalSavings = incidents.reduce(
    (sum, i) => sum + (i.impact?.impact.projected_savings_usd || 0),
    0
  );

  const latestTrend = trends[trends.length - 1];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader className="w-8 h-8 animate-spin text-zinc-400" />
        <span className="ml-3 text-zinc-400">Loading Mission Control...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
            Mission Control
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Global system overview and active incident summary
          </p>
        </div>
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-bold ${
            engineHealthy
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-red-500/10 border border-red-500/20 text-red-400'
          }`}
        >
          <Zap className="w-4 h-4" />
          {engineHealthy ? 'AUTONOMY: FULL' : 'ENGINE OFFLINE'}
        </div>
      </div>

      {error && (
        <div className="bg-red-950/20 border border-red-900/50 p-3 rounded-lg text-red-400 text-sm">
          {error}
        </div>
      )}

      {/* System Health Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* System Health */}
        <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-xl flex flex-col justify-between hover:border-zinc-700 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-zinc-400 text-sm font-medium">
              System Health
            </span>
            <Activity className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-zinc-100">
              {profile ? Math.round((resolvedIncidents / Math.max(incidents.length, 1)) * 100) : '--'}
              %
            </div>
            <div className="text-xs text-emerald-500 mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Autonomy Active
            </div>
          </div>
        </div>

        {/* Active Incidents */}
        <div className="bg-red-950/20 border border-red-900/50 p-5 rounded-xl flex flex-col justify-between shadow-[0_0_15px_rgba(239,68,68,0.05)] hover:border-red-900 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-red-400 text-sm font-medium">
              Active Incidents
            </span>
            <ShieldAlert className="w-5 h-5 text-red-500 animate-pulse" />
          </div>
          <div>
            <div className="text-3xl font-bold text-red-400">
              {criticalIncidents}
            </div>
            <div className="text-xs text-red-500/80 mt-1 font-mono">
              {criticalIncidents > 0 ? 'P1 ONGOING' : 'HEALTHY'}
            </div>
          </div>
        </div>

        {/* Current Burn Rate */}
        <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-xl flex flex-col justify-between hover:border-zinc-700 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-zinc-400 text-sm font-medium">
              Burn Rate
            </span>
            <TrendingUp className="w-5 h-5 text-orange-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-zinc-100">
              {formatCurrency(totalBurnRate)}
              <span className="text-sm text-zinc-500">/min</span>
            </div>
            <div className="text-xs text-zinc-500 mt-1">Financial Impact</div>
          </div>
        </div>

        {/* Monthly Savings */}
        <div className="bg-emerald-950/20 border border-emerald-900/50 p-5 rounded-xl flex flex-col justify-between hover:border-emerald-900 transition-colors">
          <div className="flex justify-between items-start mb-4">
            <span className="text-emerald-400 text-sm font-medium">
              Projected Savings
            </span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <div className="text-3xl font-bold text-emerald-400">
              {formatCurrency(totalSavings)}
            </div>
            <div className="text-xs text-emerald-500 mt-1">This Period</div>
          </div>
        </div>
      </section>

      {/* Recent Incidents */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-zinc-100">
          Recent Incidents
        </h2>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          {incidents.length === 0 ? (
            <div className="p-6 text-center text-zinc-400">
              No recent incidents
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
                      {incident.severity === 'P1' ? (
                        <ShieldAlert className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-yellow-500 mt-0.5 flex-shrink-0" />
                      )}
                      <div>
                        <p className="text-sm font-medium text-zinc-100">
                          {incident.title}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {incident.service_type} • {incident.duration_minutes}m
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs px-2 py-1 rounded font-mono ${
                        incident.status === 'RESOLVED'
                          ? 'text-emerald-400 bg-emerald-400/10'
                          : 'text-cyan-400 bg-cyan-400/10'
                      }`}
                    >
                      {incident.status}
                    </span>
                  </div>
                  {incident.impact && (
                    <div className="ml-7 text-xs text-zinc-500 space-y-1">
                      <div>
                        Burn Rate:{' '}
                        <span className="text-orange-400">
                          {formatCurrency(
                            incident.impact.impact.burn_rate_per_minute
                          )}
                          /min
                        </span>
                      </div>
                      <div>
                        Savings:{' '}
                        <span className="text-emerald-400">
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

      {/* Trend Summary */}
      {latestTrend && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-zinc-100">7-Day Trend</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Avg Burn Rate</p>
              <p className="text-2xl font-bold text-zinc-100">
                {formatCurrency(latestTrend.average_burn_rate)}
                <span className="text-sm text-zinc-500">/min</span>
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Total Savings</p>
              <p className="text-2xl font-bold text-emerald-400">
                {formatCurrency(latestTrend.total_projected_savings)}
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl">
              <p className="text-zinc-400 text-sm mb-2">Incident Count</p>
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
