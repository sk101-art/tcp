import React from 'react';

interface SimulatedBadgeProps {
  simulated?: boolean;
  className?: string;
}

export const SimulatedBadge: React.FC<SimulatedBadgeProps> = ({
  simulated,
  className = '',
}) => {
  if (!simulated) return null;
  return (
    <span
      data-testid="simulated-badge"
      className={`inline-flex items-center rounded-full border border-amber-500/60 bg-[var(--warn-wash)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--warn)] ${className}`}
      title="Data or outcome produced by simulator"
    >
      SIMULATED
    </span>
  );
};

export default SimulatedBadge;
