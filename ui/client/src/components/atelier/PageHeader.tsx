import React from 'react';

export interface PageHeaderProps {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  eyebrow,
  title,
  description,
  actions,
}) => (
  <div className="flex flex-wrap items-end justify-between gap-4 pb-2">
    <div>
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
        {eyebrow}
      </p>
      <h1 className="atelier-serif text-[40px] leading-[1.1] text-[var(--ink-1)] mt-1">
        {title}
      </h1>
      <p className="text-[15px] text-[var(--ink-2)] mt-1.5 max-w-2xl">
        {description}
      </p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);
