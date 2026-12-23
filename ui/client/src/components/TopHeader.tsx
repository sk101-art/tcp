import React from 'react';
import { MonitorPlay, Moon, Sun } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { Badge, StatusLED } from './atelier';

interface TopHeaderProps {
  pageTitle: string;
  activeIncidentsCount: number;
  healthyServices?: number | null;
  totalServices?: number | null;
  operationSummary?: string | null;
  onOpenTheater?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  pageTitle,
  activeIncidentsCount,
  healthyServices,
  totalServices,
  operationSummary,
  onOpenTheater,
}) => {
  const { theme, toggleTheme, presentationMode, setPresentationMode } = useAppStore();
  const hasCounts = typeof healthyServices === 'number' && typeof totalServices === 'number' && totalServices > 0;
  const degraded = hasCounts ? healthyServices! < totalServices! : activeIncidentsCount > 0;
  const healthLabel = hasCounts
    ? `${healthyServices} of ${totalServices} services healthy`
    : activeIncidentsCount > 0
      ? `${activeIncidentsCount} incident active`
      : 'All systems healthy';

  return (
    <header
      aria-label="Global controls"
      className="mx-4 mt-3 mb-2 flex min-h-14 shrink-0 items-center justify-between gap-3 rounded-[20px] border border-[var(--silver)] bg-[var(--crystal)] px-5 py-2 shadow-[var(--shadow-1),var(--inset-hi)]"
    >
      <div className="flex min-w-0 items-center gap-4">
        <span className="atelier-serif truncate text-xl text-[var(--graphite)]">{pageTitle}</span>
        <div className="hidden h-4 w-px bg-[var(--line)] sm:block" />
        <div className="hidden items-center gap-2 text-xs text-[var(--graphite-2)] sm:flex">
          <StatusLED tone={degraded ? 'warn' : 'ok'} pulse={degraded} label="Global health" />
          <span className="font-medium">{healthLabel}</span>
        </div>

        {operationSummary && (
          <button
            type="button"
            onClick={onOpenTheater}
            className="hidden cursor-pointer items-center gap-2 rounded-full border border-[var(--cobalt)]/30 bg-[var(--cobalt-wash)] px-3 py-1 text-xs font-medium text-[var(--cobalt-ink)] md:inline-flex"
          >
            <StatusLED tone="cobalt" pulse />
            <span className="max-w-[260px] truncate">{operationSummary}</span>
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setPresentationMode(!presentationMode)}
          title="Toggle Presentation Mode (1920x1080 recording layout)"
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
            presentationMode
              ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt)] text-white shadow-[var(--shadow-1)]'
              : 'border-[var(--silver)] bg-[var(--porcelain)] text-[var(--graphite-2)] hover:bg-[var(--crystal)]'
          }`}
        >
          <MonitorPlay className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{presentationMode ? 'Presenting' : 'Present'}</span>
        </button>

        <button
          type="button"
          aria-label="Toggle appearance theme"
          onClick={toggleTheme}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--silver)] bg-[var(--porcelain)] px-3 text-xs font-medium text-[var(--graphite-2)] shadow-[var(--shadow-1)] hover:bg-[var(--crystal)]"
        >
          {theme === 'porcelain' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{theme === 'porcelain' ? 'Porcelain' : 'Graphite'}</span>
        </button>

        {presentationMode && <Badge tone="cobalt">1080p Ready</Badge>}
      </div>
    </header>
  );
};
