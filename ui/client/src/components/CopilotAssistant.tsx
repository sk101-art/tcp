import { BUSINESS_SERVICES } from '../lib/businessHealth';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  Copy,
  History,
  Plus,
  RotateCcw,
  Send,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '../stores/appStore';
import { CopilotMessage, useCopilotStore } from '../stores/copilotStore';
import { AtelierButton, Badge, Panel, Well } from './atelier';

const WORKING_STAGES = [
  'Understanding your question',
  'Finding the run',
  'Reading evidence',
  'Checking what is missing',
  'Writing the answer',
  'Verifying citations',
];

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export const CopilotAssistant: React.FC = () => {
  const { operatorName, copilotDepth, setCopilotDepth } = useAppStore();
  const {
    sessions,
    activeSessionId,
    createSession,
    selectSession,
    deleteSession,
    appendMessage,
    setFeedback,
  } = useCopilotStore();

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId],
  );

  const [input, setInput] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [statusData, setStatusData] = useState<any>(null);
  const [downService, setDownService] = useState<string | null>(null);
  const [hoveredCitation, setHoveredCitation] = useState<any>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/copilot/status').then((r) => (r.ok ? r.json() : null)).then(setStatusData).catch(() => null);
    fetch('/api/business/live')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const svcs = Object.values(d?.services || {}) as any[];
        // Only customer-facing services count as "down" (not NATS/monitoring/shadow copies).
        const bad = svcs.find(
          (s) => BUSINESS_SERVICES.has(String(s.name || '').toLowerCase()) && ['down', 'degraded', 'unhealthy'].includes(String(s.health || '').toLowerCase()),
        );
        setDownService(bad ? bad.name : null);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, sending]);

  useEffect(() => {
    if (!sending) return;
    setStageIdx(0);
    const t = window.setInterval(() => {
      setStageIdx((i) => Math.min(WORKING_STAGES.length - 1, i + 1));
    }, 900);
    return () => window.clearInterval(t);
  }, [sending]);

  const suggestions = useMemo(() => {
    const first = downService ? `Why is ${downService} down?` : 'Summarize the last run';
    return [
      first,
      'What did the last incident cost?',
      'Which fixes has Auto-SRE learned?',
      'Is anything at risk right now?',
    ];
  }, [downService]);

  const sendQuestion = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || sending || !activeSession) return;
    setInput('');
    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    appendMessage(activeSession.id, userMsg);
    setSending(true);

    try {
      const res = await fetch('/api/copilot/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: activeSession.id,
          message: q,
          depth: copilotDepth,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const aiMsg: CopilotMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: String(data.answer || ''),
        ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider,
        model: data.model,
        latencyMs: data.latency_ms,
        workedStages: WORKING_STAGES.slice(0, Math.max(2, stageIdx + 1)),
        evidence: Array.isArray(data.evidence) ? data.evidence : [],
        steps: Array.isArray(data.steps) ? data.steps : [],
        followUps: Array.isArray(data.follow_ups) ? data.follow_ups : [],
      };
      appendMessage(activeSession.id, aiMsg);
    } catch (e: any) {
      appendMessage(activeSession.id, {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: `Unable to reach Copilot engine: ${e?.message || 'network error'}`,
        ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } finally {
      setSending(false);
    }
  };

  const messages = activeSession?.messages || [];

  return (
    <div className="relative flex h-[calc(100vh-8.5rem)] gap-4">
      {/* History Drawer */}
      {drawerOpen && (
        <Panel className="flex w-64 shrink-0 flex-col justify-between" padding="sm">
          <div className="space-y-2 overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-[var(--graphite)]">Conversations</span>
              <AtelierButton size="sm" onClick={() => createSession()}>
                <Plus className="h-3.5 w-3.5" /> New
              </AtelierButton>
            </div>
            <div className="space-y-1">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                    s.id === activeSession?.id
                      ? 'bg-[var(--cobalt-wash)] font-medium text-[var(--cobalt-ink)]'
                      : 'text-[var(--graphite-2)] hover:bg-[var(--frost)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectSession(s.id)}
                    className="min-w-0 flex-1 cursor-pointer truncate text-left"
                  >
                    {s.title}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete session"
                    onClick={() => deleteSession(s.id)}
                    className="ml-1 cursor-pointer text-[var(--faint)] hover:text-[var(--err)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      )}

      {/* Main Centered Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-2 flex items-center justify-between">
          <AtelierButton size="sm" onClick={() => setDrawerOpen((v) => !v)}>
            <History className="h-3.5 w-3.5" /> History ({sessions.length})
          </AtelierButton>
          <AtelierButton size="sm" onClick={() => createSession()}>
            <Plus className="h-3.5 w-3.5" /> New chat
          </AtelierButton>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-4">
          <div className="mx-auto max-w-[760px] space-y-6">
            {messages.length === 0 ? (
              <div className="py-12 text-center">
                <h1 className="atelier-serif text-[40px] text-[var(--graphite)]">
                  {timeGreeting()}, {operatorName}.
                </h1>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Ask about live incidents, past runs, costs or decisions.
                </p>
                <div className="mt-8 grid gap-3 text-left sm:grid-cols-2">
                  {suggestions.map((q) => (
                    <Panel
                      key={q}
                      lift
                      padding="sm"
                      onClick={() => void sendQuestion(q)}
                      className="cursor-pointer"
                    >
                      <div className="text-sm font-medium text-[var(--graphite)]">{q}</div>
                    </Panel>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'space-y-2'}>
                  {m.role === 'user' ? (
                    <div className="atelier-well max-w-[80%] rounded-2xl px-4 py-2.5 text-sm text-[var(--graphite)]">
                      {m.text}
                    </div>
                  ) : (
                    <div className="group space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--silver)] bg-[var(--crystal)] text-[var(--cobalt-ink)] shadow-[var(--shadow-1)]">
                          <Bot className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-2 text-[15px] leading-relaxed text-[var(--graphite)]">
                          {m.latencyMs != null && (
                            <details className="text-xs text-[var(--muted)]">
                              <summary className="cursor-pointer select-none">
                                Worked for {(m.latencyMs / 1000).toFixed(2)}s · read {m.evidence?.length || 0} records
                              </summary>
                              <div className="mt-1 space-y-0.5 pl-3 text-[11px]">
                                {(m.workedStages || []).map((st) => (
                                  <div key={st}>• {st}</div>
                                ))}
                              </div>
                            </details>
                          )}

                          <div className="whitespace-pre-wrap">{m.text}</div>

                          {m.steps && m.steps.length > 0 && (
                            <Well padding="sm" className="space-y-1 text-xs">
                              {m.steps.map((st, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-2">
                                  <span>
                                    <span className="atelier-mono text-[var(--muted)]">[{st.phase}]</span> {st.summary}
                                  </span>
                                  <Badge tone="neutral">{st.status}</Badge>
                                </div>
                              ))}
                            </Well>
                          )}

                          {m.evidence && m.evidence.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {m.evidence.map((ev, i) => (
                                <button
                                  key={ev.evidence_id || i}
                                  type="button"
                                  onMouseEnter={() => setHoveredCitation(ev)}
                                  onMouseLeave={() => setHoveredCitation(null)}
                                  className="cursor-pointer rounded-full border border-[var(--silver)] bg-[var(--crystal)] px-2 py-0.5 text-[11px] font-medium text-[var(--cobalt-ink)] shadow-[var(--shadow-1)]"
                                >
                                  [{i + 1}] {ev.kind || ev.source || 'evidence'}
                                </button>
                              ))}
                            </div>
                          )}

                          {hoveredCitation && (
                            <Well padding="sm" className="text-xs text-[var(--graphite-2)]">
                              <div className="font-semibold">{hoveredCitation.kind} · {hoveredCitation.service}</div>
                              <div className="mt-0.5">{hoveredCitation.text}</div>
                            </Well>
                          )}

                          {m.followUps && m.followUps.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {m.followUps.map((f) => (
                                <AtelierButton key={f} size="sm" onClick={() => void sendQuestion(f)}>
                                  {f}
                                </AtelierButton>
                              ))}
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-1 text-[11px] text-[var(--faint)] opacity-0 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(m.text);
                                toast.success('Copied');
                              }}
                              className="cursor-pointer hover:text-[var(--graphite)]"
                              title="Copy"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setFeedback(activeSession.id, m.id, 'up')}
                              className={`cursor-pointer ${m.feedback === 'up' ? 'text-[var(--ok)]' : 'hover:text-[var(--graphite)]'}`}
                              title="Helpful"
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setFeedback(activeSession.id, m.id, 'down')}
                              className={`cursor-pointer ${m.feedback === 'down' ? 'text-[var(--err)]' : 'hover:text-[var(--graphite)]'}`}
                              title="Needs work"
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const lastUser = [...messages].reverse().find((x) => x.role === 'user');
                                if (lastUser) void sendQuestion(lastUser.text);
                              }}
                              className="cursor-pointer hover:text-[var(--graphite)]"
                              title="Regenerate"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <span>· {m.provider === 'engine' ? 'Engine' : m.provider}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-center gap-3 text-xs text-[var(--muted)]">
                <Bot className="h-4 w-4 text-[var(--cobalt-ink)]" />
                <span className="animate-pulse">{WORKING_STAGES[stageIdx]}…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="mx-auto w-full max-w-[760px] pt-2">
          <Panel padding="sm" className="relative">
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuestion(input);
                  }
                }}
                placeholder="Ask about incidents, costs, or safety decisions..."
                className="max-h-36 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-[var(--graphite)] outline-none placeholder:text-[var(--faint)]"
              />
              <select
                value={copilotDepth}
                onChange={(e) => setCopilotDepth(e.target.value as any)}
                className="atelier-well h-9 rounded-full px-2.5 text-xs outline-none"
                aria-label="Answer depth"
              >
                <option value="auto">Auto</option>
                <option value="simple">Simple</option>
                <option value="technical">Technical</option>
              </select>
              <button
                type="button"
                onClick={() => setModelPopoverOpen((v) => !v)}
                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-[var(--silver)] bg-[var(--porcelain)] px-2.5 text-xs text-[var(--muted)]"
              >
                <span>Model</span>
                <ChevronDown className="h-3 w-3" />
              </button>
              <AtelierButton variant="primary" size="sm" onClick={() => void sendQuestion(input)} disabled={sending || !input.trim()}>
                <Send className="h-3.5 w-3.5" />
              </AtelierButton>
            </div>

            {modelPopoverOpen && statusData && (
              <Well padding="sm" className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                {Object.entries(statusData.providers || {}).map(([name, info]: [string, any]) => (
                  <div key={name}>
                    <div className="font-semibold">{name}</div>
                    <div className="text-[var(--muted)]">{info.state} · {info.requests_today ?? 0}/{info.daily_budget || '∞'}</div>
                  </div>
                ))}
              </Well>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
};
