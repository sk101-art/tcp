import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AtelierTheme = 'porcelain' | 'graphite';
export type DensityMode = 'comfortable' | 'compact';

export interface AppSettingsState {
  theme: AtelierTheme;
  density: DensityMode;
  reduceMotion: boolean;
  presentationMode: boolean;
  sidebarCollapsed: boolean;
  operatorName: string;
  copilotLength: 'concise' | 'detailed';
  copilotDepth: 'auto' | 'simple' | 'technical';
  setTheme: (theme: AtelierTheme) => void;
  toggleTheme: () => void;
  setDensity: (density: DensityMode) => void;
  setReduceMotion: (v: boolean) => void;
  setPresentationMode: (v: boolean) => void;
  setSidebarCollapsed: (v: boolean) => void;
  setOperatorName: (name: string) => void;
  setCopilotLength: (len: 'concise' | 'detailed') => void;
  setCopilotDepth: (depth: 'auto' | 'simple' | 'technical') => void;
  exportConfigJson: () => string;
  importConfigJson: (raw: string) => { ok: boolean; error?: string };
}

export const useAppStore = create<AppSettingsState>()(
  persist(
    (set, get) => ({
      theme: 'porcelain',
      density: 'comfortable',
      reduceMotion: false,
      presentationMode: false,
      sidebarCollapsed: false,
      operatorName: 'Sujay',
      copilotLength: 'concise',
      copilotDepth: 'auto',
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'porcelain' ? 'graphite' : 'porcelain' })),
      setDensity: (density) => set({ density }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setPresentationMode: (presentationMode) => set({ presentationMode }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setOperatorName: (operatorName) => set({ operatorName: operatorName.trim() || 'Operator' }),
      setCopilotLength: (copilotLength) => set({ copilotLength }),
      setCopilotDepth: (copilotDepth) => set({ copilotDepth }),
      exportConfigJson: () => {
        const s = get();
        return JSON.stringify(
          {
            version: 'atelier-1.0',
            theme: s.theme,
            density: s.density,
            reduceMotion: s.reduceMotion,
            operatorName: s.operatorName,
            copilotLength: s.copilotLength,
            copilotDepth: s.copilotDepth,
          },
          null,
          2,
        );
      },
      importConfigJson: (raw) => {
        try {
          const obj = JSON.parse(raw);
          if (!obj || typeof obj !== 'object') return { ok: false, error: 'Invalid JSON object' };
          set({
            theme: obj.theme === 'graphite' ? 'graphite' : 'porcelain',
            density: obj.density === 'compact' ? 'compact' : 'comfortable',
            reduceMotion: Boolean(obj.reduceMotion),
            operatorName: typeof obj.operatorName === 'string' && obj.operatorName.trim() ? obj.operatorName.trim() : get().operatorName,
            copilotLength: obj.copilotLength === 'detailed' ? 'detailed' : 'concise',
            copilotDepth: obj.copilotDepth === 'simple' || obj.copilotDepth === 'technical' ? obj.copilotDepth : 'auto',
          });
          return { ok: true };
        } catch (e: any) {
          return { ok: false, error: e?.message || 'Malformed JSON' };
        }
      },
    }),
    { name: 'autosre.app.settings' },
  ),
);
