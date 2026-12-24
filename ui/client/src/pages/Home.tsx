import React, { useEffect, useState } from 'react';
import { Sidebar, ViewMode } from '../components/Sidebar';
import { TopHeader } from '../components/TopHeader';
import { TopologyCanvas } from '../components/topology/TopologyCanvas';
import { LiveIncidentTheater } from '../components/LiveIncidentTheater';
import { BusinessImpactTab } from '../components/BusinessImpactTab';
import { MissionControlDashboard } from '../components/MissionControlDashboard';
import { IncidentCenter } from '../components/IncidentCenter';
import { AuditLog } from '../components/AuditLog';
import { CopilotAssistant } from '../components/CopilotAssistant';
import { KnowledgeExplorer } from '../components/KnowledgeExplorer';
import { LearningModels } from '../components/LearningModels';
import { SkillsPage } from '../components/SkillsPage';
import { PolicyManagement } from '../components/PolicyManagement';
import { ReportsAnalytics } from '../components/ReportsAnalytics';
import { SettingsPage } from '../components/SettingsPage';
import { FaultLabPage } from '../components/FaultLabPage';
import { ReplayBadge } from '../components/ReplayBadge';
import { Panel } from '../components/atelier';
import { useAppStore } from '../stores/appStore';

const PAGE_TITLES: Record<ViewMode, string> = {
  'mission-control': 'Mission Control',
  'live-theater': 'Live Incident Theater',
  incidents: 'Incident Center',
  topology: 'Topology & Infrastructure',
  'fault-lab': 'Fault Lab',
  copilot: 'Copilot',
  knowledge: 'Knowledge Explorer',
  'business-impact': 'Business Impact',
  reports: 'Reports',
  skills: 'Skills',
  learning: 'Learning',
  policy: 'Policies',
  audit: 'Audit Log',
  settings: 'Settings',
};

export default function Home() {
  const { theme, reduceMotion, presentationMode, setPresentationMode } = useAppStore();
  const [viewMode, setViewMode] = useState<ViewMode>('mission-control');
  const [isReplayMode, setIsReplayMode] = useState(false);
  const [activeIncidentsCount, setActiveIncidentsCount] = useState(0);
  const [healthyServices, setHealthyServices] = useState<number | null>(null);
  const [totalServices, setTotalServices] = useState<number | null>(null);
  const [operationSummary, setOperationSummary] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('present') === '1') {
      setPresentationMode(true);
    }
    const v = params.get('view') as ViewMode | null;
    if (v && v in PAGE_TITLES) {
      setViewMode(v);
    }
  }, [setPresentationMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-reduce-motion', String(reduceMotion));
    root.setAttribute('data-present', String(presentationMode));
  }, [theme, reduceMotion, presentationMode]);

  useEffect(() => {
    let active = true;
    const poll = () => {
      fetch('/api/engine/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d) return;
          setIsReplayMode(Boolean(d.replayed || d.demo_mode === 'replay'));
          const st = String(d.state || '').toUpperCase();
          const running = st && !['IDLE', 'STOPPED', 'COMPLETED', 'FAILED', 'BLOCKED'].includes(st);
          setActiveIncidentsCount(running ? 1 : 0);
          setOperationSummary(running ? `${st.replace(/_/g, ' ')} · ${d.run_id || ''}` : null);
        })
        .catch(() => {});
      fetch('/api/business/live')
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => {
          if (!active || !b?.services) return;
          const svcs = (Object.values(b.services) as any[]).filter(
            (c: any) => !String(c.name || '').startsWith('shadow-'),
          );
          const bizSet = new Set(['api-gateway', 'auth-service', 'order-service', 'payment-service', 'postgres-db', 'redis', 'rabbitmq']);
          const biz = svcs.filter((c: any) => bizSet.has(String(c.name || '').toLowerCase()));
          if (biz.length > 0) {
            const h = biz.filter((c: any) => String(c.health || '').toLowerCase() === 'healthy').length;
            setHealthyServices(h);
            setTotalServices(bizSet.size);
          }
        })
        .catch(() => {});
    };
    poll();
    const t = window.setInterval(poll, 5000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, []);

  return (
    <div className="command-stage flex h-screen w-screen overflow-hidden bg-[var(--porcelain)] text-[var(--graphite)]">
      <Sidebar viewMode={viewMode} onSelectView={setViewMode} />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopHeader
          pageTitle={PAGE_TITLES[viewMode] || 'Auto-SRE'}
          activeIncidentsCount={activeIncidentsCount}
          healthyServices={healthyServices}
          totalServices={totalServices}
          operationSummary={operationSummary}
          onOpenTheater={() => setViewMode('live-theater')}
        />

        {isReplayMode && (
          <div className="mx-4 mb-2 flex items-center justify-between rounded-xl border border-[var(--warn)]/30 bg-[var(--warn-wash)] px-4 py-1.5 text-xs text-[var(--warn)]">
            <span className="font-medium">REPLAY MODE ACTIVE — Recorded session playback</span>
            <ReplayBadge replayed />
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 pb-8 pt-2">
          <div className="mx-auto w-full max-w-[1440px]">
            {viewMode === 'mission-control' && <MissionControlDashboard />}
            {viewMode === 'live-theater' && <LiveIncidentTheater />}
            {viewMode === 'incidents' && <IncidentCenter />}
            {viewMode === 'topology' && <TopologyCanvas />}
            {viewMode === 'fault-lab' && <FaultLabPage />}
            {viewMode === 'copilot' && <CopilotAssistant />}
            {viewMode === 'knowledge' && <KnowledgeExplorer />}
            {viewMode === 'business-impact' && <BusinessImpactTab />}
            {viewMode === 'reports' && <ReportsAnalytics />}
            {viewMode === 'skills' && <SkillsPage />}
            {viewMode === 'learning' && <LearningModels />}
            {viewMode === 'policy' && <PolicyManagement />}
            {viewMode === 'audit' && <AuditLog />}
            {viewMode === 'settings' && (
              <SettingsPage onOpenImpact={() => setViewMode('business-impact')} />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
