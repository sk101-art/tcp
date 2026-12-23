import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  ts: string;
  provider?: string;
  model?: string;
  latencyMs?: number;
  workedStages?: string[];
  evidence?: Array<{
    ref?: string;
    evidence_id?: string;
    kind?: string;
    ts?: string;
    service?: string;
    text: string;
    source?: string;
  }>;
  steps?: Array<{ step?: number; phase?: string; summary?: string; status?: string }>;
  followUps?: string[];
  feedback?: 'up' | 'down' | null;
}

export interface CopilotSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  messages: CopilotMessage[];
}

interface CopilotStoreState {
  sessions: CopilotSession[];
  activeSessionId: string;
  createSession: () => string;
  selectSession: (id: string) => void;
  renameSession: (id: string, title: string) => void;
  deleteSession: (id: string) => void;
  appendMessage: (sessionId: string, msg: CopilotMessage) => void;
  setFeedback: (sessionId: string, msgId: string, fb: 'up' | 'down') => void;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function makeId(): string {
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const useCopilotStore = create<CopilotStoreState>()(
  persist(
    (set, get) => {
      const initialId = makeId();
      return {
        sessions: [
          {
            id: initialId,
            title: 'New conversation',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          },
        ],
        activeSessionId: initialId,
        createSession: () => {
          const id = makeId();
          const now = Date.now();
          set((s) => ({
            sessions: [
              { id, title: 'New conversation', createdAt: now, updatedAt: now, messages: [] },
              ...s.sessions.filter((x) => x.pinned || now - x.updatedAt < SEVEN_DAYS_MS),
            ],
            activeSessionId: id,
          }));
          return id;
        },
        selectSession: (id) => set({ activeSessionId: id }),
        renameSession: (id, title) =>
          set((s) => ({
            sessions: s.sessions.map((x) => (x.id === id ? { ...x, title: title.trim() || x.title } : x)),
          })),
        deleteSession: (id) =>
          set((s) => {
            const rest = s.sessions.filter((x) => x.id !== id);
            if (rest.length === 0) {
              const fresh = makeId();
              return {
                sessions: [{ id: fresh, title: 'New conversation', createdAt: Date.now(), updatedAt: Date.now(), messages: [] }],
                activeSessionId: fresh,
              };
            }
            return {
              sessions: rest,
              activeSessionId: s.activeSessionId === id ? rest[0].id : s.activeSessionId,
            };
          }),
        appendMessage: (sessionId, msg) =>
          set((s) => ({
            sessions: s.sessions.map((x) => {
              if (x.id !== sessionId) return x;
              const isFirstUser = x.messages.length === 0 && msg.role === 'user';
              const autoTitle = isFirstUser ? msg.text.slice(0, 42) : x.title;
              return {
                ...x,
                title: autoTitle,
                updatedAt: Date.now(),
                messages: [...x.messages, msg],
              };
            }),
          })),
        setFeedback: (sessionId, msgId, fb) =>
          set((s) => ({
            sessions: s.sessions.map((x) =>
              x.id === sessionId
                ? { ...x, messages: x.messages.map((m) => (m.id === msgId ? { ...m, feedback: fb } : m)) }
                : x,
            ),
          })),
      };
    },
    { name: 'autosre.copilot.sessions' },
  ),
);
