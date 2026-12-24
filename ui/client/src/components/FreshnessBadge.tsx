import React from 'react';
import { Clock } from 'lucide-react';

interface FreshnessBadgeProps {
  measuredAt?: string | null;
  ageSeconds?: number | null;
  stale?: boolean;
  label?: string;
}

export function FreshnessBadge({ measuredAt, ageSeconds, stale, label }: FreshnessBadgeProps) {
  let computedAge = ageSeconds;
  if (computedAge === undefined && measuredAt) {
    const ms = Date.parse(measuredAt);
    if (!Number.isNaN(ms)) {
      computedAge = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    }
  }
  const isStale = Boolean(stale) || (computedAge !== null && computedAge !== undefined && computedAge > 15);

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
        isStale
          ? 'bg-[var(--surface-1)] border-zinc-600 text-[var(--ink-2)]'
          : 'bg-[var(--ok-wash)] border-[var(--ok)]/25 text-[var(--ok)]'
      }`}
      title={measuredAt ? `Measured at ${measuredAt}` : 'No fresh measurement'}
    >
      <Clock className="w-3 h-3" />
      {label ? `${label}: ` : ''}
      {computedAge !== null && computedAge !== undefined ? `updated ${computedAge}s ago` : 'no data'}
      {isStale ? ' · STALE' : ''}
    </span>
  );
}
