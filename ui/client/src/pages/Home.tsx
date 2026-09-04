/* Premium four-color observatory: dark-brown workspace, alternating cream/slate panels, taupe controls, dynamic contrast. */
import React, { useState } from 'react';
import { Sidebar } from '../components/Sidebar';
import { ChatArea } from '../components/ChatArea';
import { ChatInputBar } from '../components/ChatInputBar';
import { TopologyDashboard } from '../components/TopologyDashboard';
import { SimulatorTab } from '../components/SimulatorTab';
import { BusinessImpactTab } from '../components/BusinessImpactTab';
import { MissionControlDashboard } from '../components/MissionControlDashboard';
import { IncidentCenter } from '../components/IncidentCenter';
import { AccountModal } from '../components/AccountModal';
import { initialMessages, initialChatHistory } from '../data/mockData';
import { ChatMessage } from '../types';
import { toast } from 'sonner';

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [chatHistory, setChatHistory] = useState(initialChatHistory);
  const [activeChatId, setActiveChatId] = useState('h1');
  const [isThinking, setIsThinking] = useState(false);
  const [viewMode, setViewMode] = useState<
    'chat' |
    'mission-control' |
    'incidents' |
    'dashboard' |
    'simulator' |
    'business-impact' |
    'infrastructure' |
    'audit' |
    'copilot' |
    'learning' |
    'policy' |
    'reports'
  >('mission-control');
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [userEmail, setUserEmail] = useState('sarah.jenkins.sre@gmail.com');
  const [isLoggedIn, setIsLoggedIn] = useState(true);

  const handleSendMessage = (text: string, attachments?: any[]) => {
    const newUserMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachments: attachments && attachments.length > 0 ? attachments : undefined
    };

    setMessages((prev) => [...prev, newUserMsg]);
    setIsThinking(true);

    setTimeout(() => {
      setIsThinking(false);
      const aiResponse: ChatMessage = {
        id: `msg-ai-${Date.now()}`,
        sender: 'ai',
        content: `I have ingested your query regarding "${text}". \n\nTelemetry diagnostics indicate that ` +
          (text.toLowerCase().includes('error') || text.toLowerCase().includes('fail')
            ? 'an upstream service thread pool exhaustion in `auth-service-v2` is causing cascading 504 gateway timeouts. Recommended action: scale out pods and flush Redis cache.'
            : 'all cluster nodes are operating within normal SLO thresholds (P99 latency: 42ms).'),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        phases: [
          {
            id: 'p1',
            title: 'Telemetry Stream Ingestion',
            description: 'Analyzed Prometheus metrics and OpenTelemetry traces.',
            duration: '142ms',
            status: 'completed',
            details: ['Inspected 45k metric samples', 'Evaluated SLO compliance']
          },
          {
            id: 'p2',
            title: 'Root Cause Correlation',
            description: 'Correlated node memory pressure with thread pool starvation.',
            duration: '210ms',
            status: 'completed',
            details: ['Confidence score: 99.1%', 'Identified bottleneck service']
          }
        ]
      };
      setMessages((prev) => [...prev, aiResponse]);
    }, 1200);
  };

  const handleSelectChat = (id: string) => {
    setActiveChatId(id);
    const item = chatHistory.find(h => h.id === id);
    if (item) {
      toast.success(`Loaded session: ${item.title}`);
      setViewMode('chat');
    }
  };

  return (
    <div className="command-stage h-screen w-screen text-[#FFFFFF] flex flex-col relative overflow-hidden font-sans">
      <div className="workspace-shell flex-1 flex overflow-hidden relative z-10">
        {/* Left Sidebar */}
        <Sidebar
          activeChatId={activeChatId}
          onSelectChat={handleSelectChat}
          viewMode={viewMode}
          onToggleView={setViewMode}
          onNewChat={() => {
            setMessages(initialMessages);
            setViewMode('chat');
            toast.success('Started new SRE investigation session.');
          }}
          userEmail={userEmail}
          isLoggedIn={isLoggedIn}
          onOpenAccount={() => setIsAccountModalOpen(true)}
        />

        {/* Main Content Viewport uses the reclaimed top-bar space. */}
        <main className="flex-1 overflow-hidden p-3 sm:p-4 flex flex-col relative z-10">
          <div className="telemetry-rail shrink-0 mb-2 flex items-center justify-between gap-3 rounded-2xl px-3 py-2 sm:px-4" aria-label="Live system readout">
            <div className="flex min-w-0 items-center gap-2">
              <span className="signal-dot shrink-0" aria-hidden="true" />
              <span className="mono-label text-[#FFFFFF] truncate">Live control plane / {viewMode === 'chat' ? 'incident analysis' : viewMode.replace('-', ' ')}</span>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-[10px] font-mono text-[#FFFFFF]/80">
              <span>REGION <strong className="text-[#00E5FF]">US-E1</strong></span>
              <span>SLO <strong className="text-[#00E5FF]">99.82%</strong></span>
              <span>TRACE <strong className="text-[#00E5FF]">42MS</strong></span>
            </div>
          </div>
          {viewMode === 'chat' && (
            <div className="max-w-5xl mx-auto w-full flex-1 flex flex-col h-full overflow-hidden rounded-[26px] border border-[#00E5FF]/70 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="flex-1 overflow-y-auto px-2 py-1">
                <ChatArea
                  messages={messages}
                  isThinking={isThinking}
                  onQuickPrompt={(promptText) => handleSendMessage(promptText)}
                />
              </div>
              <div className="shrink-0 pb-2 px-2">
                <ChatInputBar
                  onSendMessage={handleSendMessage}
                  disabled={isThinking}
                />
              </div>
            </div>
          )}

          {viewMode === 'dashboard' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <TopologyDashboard />
            </div>
          )}

          {viewMode === 'simulator' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <SimulatorTab />
            </div>
          )}

          {viewMode === 'business-impact' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <BusinessImpactTab />
            </div>
          )}

          {viewMode === 'mission-control' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <MissionControlDashboard />
            </div>
          )}

          {viewMode === 'incidents' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <IncidentCenter />
            </div>
          )}

          {viewMode === 'infrastructure' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">Infrastructure Monitoring</p>
                <p className="text-sm">Coming soon - Real-time topology and resource visualization</p>
              </div>
            </div>
          )}

          {viewMode === 'audit' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">Audit Logs</p>
                <p className="text-sm">Coming soon - Compliance and action history tracking</p>
              </div>
            </div>
          )}

          {viewMode === 'copilot' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">AI Copilot</p>
                <p className="text-sm">Coming soon - Interactive incident diagnosis assistant</p>
              </div>
            </div>
          )}

          {viewMode === 'learning' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">Learning & ML Models</p>
                <p className="text-sm">Coming soon - Model performance and continuous learning metrics</p>
              </div>
            </div>
          )}

          {viewMode === 'policy' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">Policy Management</p>
                <p className="text-sm">Coming soon - Auto-remediation rules and safety gates</p>
              </div>
            </div>
          )}

          {viewMode === 'reports' && (
            <div className="max-w-7xl mx-auto w-full flex-1 overflow-y-auto pb-8 px-3 rounded-[26px] border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_20px_48px_rgba(9,9,9,0.38)]">
              <div className="p-6 text-center text-zinc-400">
                <p className="text-lg font-semibold mb-2">Reports & Analytics</p>
                <p className="text-sm">Coming soon - Executive reporting and KPI tracking</p>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Account & Google Auth Modal */}
      <AccountModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        userEmail={userEmail}
        setUserEmail={setUserEmail}
        isLoggedIn={isLoggedIn}
        setIsLoggedIn={setIsLoggedIn}
      />
    </div>
  );
}
