import React from 'react';

interface BoxProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  lift?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_MAP = {
  none: '',
  sm: 'p-3',
  md: 'p-5',
  lg: 'p-6',
};

export const Panel: React.FC<BoxProps> = ({
  children,
  lift = false,
  padding = 'md',
  className = '',
  ...rest
}) => (
  <div
    className={`atelier-panel ${lift ? 'atelier-card-lift' : ''} ${PAD_MAP[padding]} ${className}`}
    {...rest}
  >
    <div className="relative z-[1]">{children}</div>
  </div>
);

export const Well: React.FC<BoxProps> = ({
  children,
  padding = 'md',
  className = '',
  ...rest
}) => (
  <div className={`atelier-well ${PAD_MAP[padding]} ${className}`} {...rest}>
    {children}
  </div>
);

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  eyebrow,
  actions,
}) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-4">
    <div>
      {eyebrow && (
        <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--muted)]">
          {eyebrow}
        </p>
      )}
      <h1 className="atelier-serif text-[40px] leading-[1.08] text-[var(--graphite)]">
        {title}
      </h1>
      {description && (
        <p className="mt-1 text-sm text-[var(--muted)]">{description}</p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
