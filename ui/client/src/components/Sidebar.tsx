import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Flame,
  LayoutDashboard,
  Lock,
  Network,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';

export type ViewMode =
  | 'mission-control'
  | 'live-theater'
  | 'incidents'
  | 'topology'
  | 'copilot'
  | 'knowledge'
  | 'business-impact'
  | 'reports'
  | 'skills'
  | 'learning'
  | 'policy'
  | 'audit'
  | 'settings'
  | 'fault-lab';

interface NavItem {
  id: ViewMode;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'Operate' | 'Understand' | 'Learn' | 'Govern';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'mission-control', label: 'Mission Control', icon: LayoutDashboard, group: 'Operate' },
  { id: 'live-theater', label: 'Live Theater', icon: Flame, group: 'Operate' },
  { id: 'incidents', label: 'Incidents', icon: ShieldAlert, group: 'Operate' },
  { id: 'topology', label: 'Topology & Infra', icon: Network, group: 'Operate' },
  { id: 'fault-lab', label: 'Fault Lab', icon: Activity, group: 'Operate' },
  { id: 'copilot', label: 'Copilot', icon: Bot, group: 'Understand' },
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen, group: 'Understand' },
  { id: 'business-impact', label: 'Impact', icon: CircleDollarSign, group: 'Understand' },
  { id: 'reports', label: 'Reports', icon: BarChart3, group: 'Understand' },
  { id: 'skills', label: 'Skills', icon: Zap, group: 'Learn' },
  { id: 'learning', label: 'Learning', icon: Sparkles, group: 'Learn' },
  { id: 'policy', label: 'Policies', icon: Lock, group: 'Govern' },
  { id: 'audit', label: 'Audit', icon: FileText, group: 'Govern' },
];

const GROUPS: Array<NavItem['group']> = ['Operate', 'Understand', 'Learn', 'Govern'];

interface SidebarProps {
  viewMode: ViewMode;
  onSelectView: (mode: ViewMode) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ viewMode, onSelectView }) => {
  const { sidebarCollapsed, setSidebarCollapsed, operatorName, presentationMode } = useAppStore();
  const initials = (operatorName || 'OP')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside
      aria-label="Primary navigation"
      className={`atelier-linen-grain my-3 ml-3 flex h-[calc(100%-1.5rem)] shrink-0 flex-col rounded-[24px] border border-[var(--silver)] bg-[var(--linen)] text-[var(--graphite)] shadow-[var(--shadow-2),var(--inset-hi)] transition-all duration-200 ${
        sidebarCollapsed ? 'w-[72px]' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--cobalt-ink)] bg-[var(--cobalt)] text-white shadow-[var(--shadow-1),inset_0_1px_0_rgba(255,255,255,0.35)]">
            <Shield className="h-4 w-4" />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="atelier-serif truncate text-xl leading-none text-[var(--graphite)]">
                Auto-SRE
              </div>
              <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--muted)]">
                Atelier Control
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--silver)] bg-[var(--crystal)] text-[var(--muted)] shadow-[var(--shadow-1)] hover:text-[var(--graphite)]"
        >
          {sidebarCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Scrollable Navigation Groups */}
      <nav className="flex-1 space-y-3 overflow-y-auto px-3 py-2">
        {GROUPS.map((group) => (
          <div key={group}>
            {!sidebarCollapsed && (
              <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--faint)]">
                {group}
              </p>
            )}
            <div className="space-y-1">
              {NAV_ITEMS.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    title={sidebarCollapsed ? label : undefined}
                    onClick={() => onSelectView(id)}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-full px-3 py-2 text-left text-[13px] font-medium transition-all ${
                      active
                        ? 'border border-[var(--silver)] bg-[var(--crystal)] text-[var(--graphite)] shadow-[var(--shadow-1),var(--inset-hi)]'
                        : 'border border-transparent text-[var(--graphite-2)] hover:bg-[var(--crystal)]/60 hover:text-[var(--graphite)]'
                    } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                  >
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[var(--cobalt-ink)]' : 'text-[var(--muted)]'}`} />
                    {!sidebarCollapsed && <span className="truncate">{label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Settings & Local Profile */}
      <div className="border-t border-[var(--line)] p-3">
        <button
          type="button"
          onClick={() => onSelectView('settings')}
          title={sidebarCollapsed ? 'Settings' : undefined}
          className={`flex w-full cursor-pointer items-center gap-3 rounded-full px-3 py-2 text-left text-[13px] font-medium transition-all ${
            viewMode === 'settings'
              ? 'border border-[var(--silver)] bg-[var(--crystal)] text-[var(--graphite)] shadow-[var(--shadow-1),var(--inset-hi)]'
              : 'border border-transparent text-[var(--graphite-2)] hover:bg-[var(--crystal)]/60'
          } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
        >
          <Settings className="h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
          {!sidebarCollapsed && <span>Settings</span>}
        </button>

        {!presentationMode && (
          <div className={`mt-2 flex items-center gap-2.5 px-2 py-1.5 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--silver)] bg-[var(--crystal)] text-[11px] font-semibold text-[var(--graphite)] shadow-[var(--shadow-1)]">
              {initials}
            </span>
            {!sidebarCollapsed && (
              <span className="truncate text-xs text-[var(--muted)]">{operatorName}</span>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
