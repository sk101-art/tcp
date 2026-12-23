import React from 'react';

export const ReplayBadge: React.FC<{ replayed?: boolean }> = ({ replayed }) => {
  if (!replayed) return null;
  return (
    <span
      data-testid="replay-badge"
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-bold uppercase tracking-wider bg-amber-500/20 text-[#8A5D0B] border border-amber-400/60"
    >
      REPLAY
    </span>
  );
};
