import React, { useState, useEffect, useRef } from 'react';
import { ChatMessage } from '../types';
import { Bot, User, FileText, ChevronDown, ChevronUp, Sparkles, Activity, ArrowUpRight, Zap, ShieldAlert, Cpu } from 'lucide-react';
import { Streamdown } from 'streamdown';

interface ChatAreaProps {
  messages: ChatMessage[];
  isThinking: boolean;
  onQuickPrompt: (prompt: string) => void;
}

export const ChatArea: React.FC<ChatAreaProps> = ({ messages, isThinking, onQuickPrompt }) => {
  const [expandedPhases, setExpandedPhases] = useState<Record<string, boolean>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const togglePhases = (msgId: string) => {
    setExpandedPhases(prev => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isThinking]);

  const quickPrompts = [
    { title: 'Check cluster health', icon: <Activity className="w-3.5 h-3.5 text-[#000000]" />, prompt: 'Check overall production cluster health across us-east-1 and list active resource bottlenecks.' },
    { title: 'Analyze recent errors', icon: <ShieldAlert className="w-3.5 h-3.5 text-[#000000]" />, prompt: 'Analyze recent error logs and 504 gateway timeout signatures from api-gateway-prod.' },
    { title: 'Run DB diagnostics', icon: <Cpu className="w-3.5 h-3.5 text-[#000000]" />, prompt: 'Run diagnostic check on PostgreSQL connection pools and Redis cache latency.' },
    { title: 'Generate auto-remediation playbook', icon: <Zap className="w-3.5 h-3.5 text-[#000000]" />, prompt: 'Generate an automated remediation playbook for memory spikes and connection thread starvation.' }
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto w-full pb-6">
      {/* Quick Action Chips Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none pt-1">
        <span className="text-[11px] font-mono text-[#FFFFFF] uppercase tracking-wider shrink-0 flex items-center gap-1.5 font-bold drop-shadow-[0_0_8px_rgba(255,255,255,0.6)]">
          <Sparkles className="w-3.5 h-3.5 text-[#FFFFFF]" /> Quick SRE Actions:
        </span>
        {quickPrompts.map((qp, idx) => (
          <button
            key={idx}
            onClick={() => onQuickPrompt(qp.prompt)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#00E5FF] text-xs text-[#000000] shrink-0 border border-[#00E5FF] hover:bg-[#FFFFFF] transition-all shadow-[0_0_15px_rgba(0,229,255,0.2)] font-medium"
          >
            {qp.icon}
            <span>{qp.title}</span>
          </button>
        ))}
      </div>

      {/* Welcome Hero */}
      {messages.length <= 1 && (
        <div className="glass-panel p-6 rounded-3xl border border-[#00E5FF]/75 bg-[#1E1E1E] shadow-[0_0_40px_rgba(0,0,0,0.45)] relative overflow-hidden mb-4">
          <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-[#1E1E1E]/10 rounded-full blur-3xl pointer-events-none" />
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-2xl bg-[#00E5FF] flex items-center justify-center shadow-lg shadow-[#090909]/25 border border-[#090909]/30 text-[#090909]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#FFFFFF] tracking-wide">Autonomous SRE Copilot</h2>
              <p className="text-xs text-[#FFFFFF]/70 font-mono">CLOUD OBSERVABILITY OBSERVATORY v2.4</p>
            </div>
          </div>
          <p className="text-[#FFFFFF] text-xs sm:text-sm leading-relaxed max-w-2xl mb-4 font-medium">
            Ask complex queries, inspect multi-region topology nodes, analyze error logs, or trigger automated incident response workflows instantly.
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {quickPrompts.map((qp, idx) => (
              <button
                key={idx}
                onClick={() => onQuickPrompt(qp.prompt)}
                className="flex items-center justify-between p-3 rounded-xl bg-[#00E5FF] text-left text-xs text-[#000000] group border border-[#00E5FF] hover:bg-[#FFFFFF] transition-all shadow-[0_0_15px_rgba(0,229,255,0.15)] hover:shadow-[0_0_25px_rgba(0,229,255,0.3)]"
              >
                <div className="flex items-center gap-2 truncate">
                  {qp.icon}
                  <span className="truncate font-medium group-hover:text-[#000000] transition-colors">{qp.prompt}</span>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#000000] shrink-0 opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="space-y-4">
        {messages.map((msg) => {
          const isUser = msg.sender === 'user';
          const hasPhases = msg.phases && msg.phases.length > 0;
          const isPhasesOpen = expandedPhases[msg.id];

          return (
            <div key={msg.id} className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
              {!isUser && (
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFFFFF] to-[#00E5FF] flex items-center justify-center text-[#090909] shadow-lg shadow-[#FFFFFF]/30 shrink-0 mt-1 border border-[#00E5FF]">
                  <Bot className="w-4 h-4" />
                </div>
              )}

              <div className={`max-w-3xl space-y-2.5 ${isUser ? 'items-end' : 'items-start'}`}>
                <div
                  className={`p-4 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-xl backdrop-blur-xl ${
                    isUser
                      ? 'bg-[#00E5FF] text-[#090909] rounded-tr-none border border-[#00E5FF] shadow-[0_0_35px_rgba(9,9,9,0.32)]'
                      : 'glass-panel text-[#FFFFFF] rounded-tl-none border border-[#00E5FF]/40 shadow-[0_16px_40px_rgba(9,9,9,0.6)]'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap gap-2">
                      {msg.attachments.map((att, i) => (
                        <div key={i} className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#1E1E1E]/10 border border-[#00E5FF]/30 text-[11px] text-[#FFFFFF] font-mono shadow-[0_0_10px_rgba(255,255,255,0.15)]">
                          <FileText className="w-3 h-3 text-[#FFFFFF]" />
                          <span className="truncate max-w-[180px]">{att.name}</span>
                          {att.size && <span className="text-[#FFFFFF] text-[10px]">({att.size})</span>}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className={`prose max-w-none text-xs sm:text-sm font-sans ${isUser ? '!text-[#090909]' : '!text-[#FFFFFF]'}`} style={{ color: isUser ? '#090909' : '#FFFFFF' }}>
                    <Streamdown>{msg.content}</Streamdown>
                  </div>

                  <div className={`mt-1.5 text-[10px] font-mono text-right ${isUser ? 'text-[#090909]' : 'text-[#FFFFFF]'}`}>
                    {msg.timestamp}
                  </div>
                </div>

                {/* View AI Phases Button & Expansion */}
                {!isUser && hasPhases && (
                  <div className="space-y-2">
                    <button
                      onClick={() => togglePhases(msg.id)}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#00E5FF] border border-[#00E5FF] text-[#000000] text-xs font-medium transition-all shadow-[0_0_15px_rgba(0,229,255,0.2)] hover:bg-[#FFFFFF] hover:shadow-[0_0_25px_rgba(0,229,255,0.4)]"
                    >
                      <Activity className="w-3.5 h-3.5 text-[#000000] animate-pulse" />
                      <span>View AI Phases ({msg.phases?.length})</span>
                      {isPhasesOpen ? <ChevronUp className="w-3.5 h-3.5 ml-1" /> : <ChevronDown className="w-3.5 h-3.5 ml-1" />}
                    </button>

                    {isPhasesOpen && (
                      <div className="glass-panel p-3.5 rounded-2xl border border-[#00E5FF]/40 space-y-2.5 bg-[#090909]/95 shadow-[0_0_30px_rgba(255,255,255,0.25)] animate-fadeIn">
                        <div className="flex items-center justify-between pb-1.5 border-b border-[#00E5FF]/20 text-[11px] font-mono text-[#FFFFFF] font-bold">
                          <span className="uppercase tracking-wider">Chain of Thought / Execution Pipeline</span>
                          <span>Total: 730ms</span>
                        </div>

                        <div className="space-y-2.5">
                          {msg.phases?.map((phase, idx) => (
                            <div key={phase.id} className="relative pl-5 pb-2.5 border-l-2 border-[#00E5FF]/50 last:pb-0">
                              <div className="absolute -left-1.5 top-0 w-3 h-3 rounded-full bg-[#1E1E1E] shadow-[0_0_10px_#00E5FF]" />
                              <div className="flex items-center justify-between text-xs font-medium text-[#FFFFFF] font-sans font-bold">
                                <span>Phase {idx + 1}: {phase.title}</span>
                                <span className="text-[10px] font-mono text-[#090909] bg-[#FFFFFF] px-1.5 py-0.5 rounded shadow-sm font-bold">
                                  {phase.duration}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#FFFFFF] mt-0.5 font-sans">{phase.description}</p>
                              {phase.details && (
                                <div className="mt-1.5 space-y-1 bg-[#1E1E1E]/5 p-2 rounded-lg border border-[#00E5FF]/20 font-mono text-[10px] text-[#FFFFFF]">
                                  {phase.details.map((det, dIdx) => (
                                    <div key={dIdx} className="flex items-center gap-1.5">
                                      <span className="text-[#FFFFFF]">›</span>
                                      <span>{det}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {isUser && (
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#FFFFFF] to-[#FFFFFF] flex items-center justify-center text-[#090909] shadow-lg shadow-[0_0_20px_rgba(0,229,255,0.4)] shrink-0 mt-1 border border-[#00E5FF]">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          );
        })}

        {/* Typing Indicator & Thinking State */}
        {isThinking && (
          <div className="flex gap-3 items-center animate-fadeIn">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFFFFF] to-[#00E5FF] flex items-center justify-center text-[#090909] shadow-[0_0_25px_rgba(0,229,255,0.5)] shrink-0 animate-pulse border border-[#00E5FF]">
              <Bot className="w-4 h-4" />
            </div>
            <div className="glass-panel px-4 py-2.5 rounded-2xl flex items-center gap-2.5 border border-[#00E5FF]/40 bg-[#090909]/90 shadow-[0_0_30px_rgba(255,255,255,0.25)]">
              <div className="flex gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#1E1E1E] animate-bounce shadow-[0_0_10px_#00E5FF]" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 rounded-full bg-[#1E1E1E] animate-bounce shadow-[0_0_10px_#00E5FF]" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 rounded-full bg-[#1E1E1E] animate-bounce shadow-[0_0_10px_#00E5FF]" style={{ animationDelay: '300ms' }} />
              </div>
              <span className="text-[11px] font-mono text-[#FFFFFF] uppercase tracking-wider font-bold">AI Copilot is typing & analyzing telemetry...</span>
            </div>
          </div>
        )}

        {/* Auto-scroll anchor */}
        <div ref={messagesEndRef} />
      </div>
    </div>
  );
};
