/* Premium desktop rail: slate navigation column, cream text, taupe actions, and brown account anchor. */
import React, { useState } from 'react';
import {
  Activity,
  HelpCircle,
  LayoutDashboard,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Shield,
  TrendingUp,
  User,
  X,
  AlertCircle,
  BarChart3,
  BookOpen,
  Lock,
  Zap,
  Radio,
  Server,
} from 'lucide-react';
import { initialChatHistory } from '../data/mockData';
import { toast } from 'sonner';

type ViewMode =
  | 'chat'
  | 'mission-control'
  | 'live-theater'
  | 'incidents'
  | 'dashboard'
  | 'business-impact'
  | 'infrastructure'
  | 'audit'
  | 'copilot'
  | 'learning'
  | 'policy'
  | 'reports';

interface SidebarProps {
  onNewChat: () => void;
  activeChatId: string;
  onSelectChat: (id: string) => void;
  viewMode: ViewMode;
  onToggleView: (mode: ViewMode) => void;
  userEmail: string;
  isLoggedIn: boolean;
  onOpenAccount: () => void;
}

const navigation: Array<{ id: ViewMode; label: string; icon: React.ElementType; category: string }> = [
  { id: 'mission-control', label: 'Mission Control', icon: Radio, category: 'Overview' },
  { id: 'live-theater', label: 'Live Theater', icon: Activity, category: 'Overview' },
  { id: 'incidents', label: 'Incident Center', icon: AlertCircle, category: 'Overview' },
  { id: 'business-impact', label: 'Impact Analysis', icon: TrendingUp, category: 'Analysis' },
  { id: 'dashboard', label: 'Infrastructure', icon: Server, category: 'Analysis' },
  { id: 'audit', label: 'Audit Logs', icon: Shield, category: 'Compliance' },
  { id: 'copilot', label: 'Copilot', icon: MessageSquare, category: 'Tools' },
  { id: 'learning', label: 'Learning', icon: BookOpen, category: 'Intelligence' },
  { id: 'policy', label: 'Policies', icon: Lock, category: 'Management' },
  { id: 'reports', label: 'Reports', icon: BarChart3, category: 'Analytics' },
];

export const Sidebar: React.FC<SidebarProps> = ({ onNewChat, activeChatId, onSelectChat, viewMode, onToggleView, userEmail, isLoggedIn, onOpenAccount }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const recentItems = initialChatHistory.filter((item) => item.date === 'Recent').filter((item) => item.title.toLowerCase().includes(searchQuery.toLowerCase())).slice(0, 2);

  return (
    <aside className="w-[calc(100%-1rem)] md:w-72 h-auto md:h-[calc(100%-1.5rem)] max-h-[42vh] md:max-h-none my-2 md:my-3 ml-2 md:ml-3 rounded-[22px] md:rounded-[28px] overflow-hidden glass-panel flex flex-col border border-[#00E5FF]/55 bg-[#1E1E1E] z-20 shrink-0 select-none shadow-[0_12px_32px_rgba(9,9,9,0.42)] isolate text-[#FFFFFF]">
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="space-y-4 p-4">
          <div className="flex items-center gap-3 px-2 py-1">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00E5FF]/70 bg-[#00E5FF] text-[#090909]"><Shield className="h-4 w-4" /></div>
            <div className="min-w-0"><h1 className="text-sm font-bold tracking-tight text-[#FFFFFF]">SRE Copilot</h1><p className="font-mono text-[10px] text-[#FFFFFF]/70">OBSERVABILITY v2.4</p></div>
          </div>

          <button onClick={onNewChat} className="group flex w-full items-center gap-3 rounded-xl bg-[#00E5FF] px-3 py-3 text-left text-xs font-bold text-[#000000] shadow-[0_8px_18px_rgba(9,9,9,0.22)] transition-colors hover:bg-[#FFFFFF]">
            <Plus className="h-4 w-4 shrink-0" /><span>New Incident Session</span>
          </button>

          <nav aria-label="Primary views" className="space-y-1 text-xs">
            {Array.from(new Set(navigation.map(n => n.category))).map((category) => (
              <div key={category}>
                <p className="px-2 py-1.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[#FFFFFF]/60">
                  {category}
                </p>
                <div className="space-y-0.5 mb-2">
                  {navigation
                    .filter((n) => n.category === category)
                    .map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        onClick={() => onToggleView(id)}
                        className={`group flex w-full items-center gap-3 border-l-2 px-3 py-2 text-left font-mono transition-colors ${
                          viewMode === id
                            ? 'border-[#00E5FF] bg-[#00E5FF] text-[#000000]'
                            : 'border-transparent text-[#FFFFFF] hover:border-[#00E5FF] hover:bg-[#090909]/35'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="text-xs">{label}</span>
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </nav>

          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-[#FFFFFF]" />
            <input type="text" placeholder="Search recent incidents" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="h-10 w-full rounded-xl border border-[#00E5FF]/60 bg-[#1E1E1E] pl-9 pr-8 font-mono text-xs text-[#FFFFFF] outline-none placeholder:text-[#FFFFFF]/70 focus:border-[#FFFFFF] focus:ring-2 focus:ring-[#00E5FF]/40" />
            {searchQuery && <button onClick={() => setSearchQuery('')} className="absolute right-2.5 top-2.5 text-[#FFFFFF]" aria-label="Clear search"><X className="h-4 w-4" /></button>}
          </div>
        </div>

        <div className="mx-4 border-t border-[#00E5FF]" role="separator" aria-label="Recent history separator" />

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <p className="mb-2 px-2 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#FFFFFF]">Recent history</p>
          <div className="space-y-1">
            {recentItems.map((item) => (
              <button key={item.id} onClick={() => onSelectChat(item.id)} className={`flex w-full items-center gap-3 border-l-2 px-3 py-2.5 text-left text-xs font-mono transition-colors ${activeChatId === item.id ? 'border-[#00E5FF] bg-[#00E5FF] text-[#000000]' : 'border-transparent text-[#FFFFFF] hover:border-[#00E5FF] hover:bg-[#090909]/35 hover:text-[#FFFFFF]'}`}>
                <MessageSquare className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{item.title}</span>
              </button>
            ))}
          </div>
          <button onClick={() => toast.info('History view is ready for the full incident archive.')} className="mt-3 flex w-full items-center gap-3 border-l-2 border-transparent px-3 py-2.5 text-left text-xs font-mono text-[#FFFFFF] transition-colors hover:border-[#00E5FF] hover:bg-[#1E1E1E]/35 hover:text-[#FFFFFF]"><MoreHorizontal className="h-4 w-4" /><span>View all history</span></button>
        </div>
      </div>

      <div className="border-t border-[#00E5FF]/55 bg-[#090909] p-4">
        <button onClick={onOpenAccount} className="group flex w-full items-center gap-3 border-l-2 border-transparent px-3 py-3 text-left transition-colors hover:border-[#FFFFFF] hover:bg-[#1E1E1E]/35">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00E5FF]/70 bg-[#00E5FF] font-mono text-xs font-bold text-[#000000]">{userEmail ? userEmail.substring(0, 2).toUpperCase() : 'SA'}</span>
          <span className="min-w-0"><span className="block truncate text-xs font-bold text-[#FFFFFF]">{isLoggedIn ? userEmail : 'Guest SRE'}</span><span className="block truncate font-mono text-[10px] text-[#FFFFFF]/70">{isLoggedIn ? 'Authenticated workspace' : 'Click to sign in'}</span></span>
        </button>
        <div className="flex items-center justify-around pt-3 font-mono text-[11px] text-[#FFFFFF]"><button onClick={onOpenAccount} className="flex items-center gap-1 hover:text-[#FFFFFF]"><User className="h-3 w-3" />Account</button><span className="text-[#00E5FF]">|</span><button onClick={onOpenAccount} className="flex items-center gap-1 hover:text-[#FFFFFF]"><Settings className="h-3 w-3" />Settings</button><span className="text-[#00E5FF]">|</span><button onClick={() => toast.info('SRE Observatory v2.4 (Active Incident Mode)')} className="flex items-center gap-1 hover:text-[#FFFFFF]"><HelpCircle className="h-3 w-3" />Help</button></div>
      </div>
    </aside>
  );
};
