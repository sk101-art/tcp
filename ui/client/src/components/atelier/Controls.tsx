import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}

export const AtelierButton: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...rest
}) => {
  const base = 'atelier-btn inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const sizing = size === 'sm' ? 'h-8 px-3.5 text-xs' : 'h-10 px-4 text-sm';
  const styles: Record<string, string> = {
    primary:
      'bg-[var(--cobalt)] text-white border border-[var(--cobalt-ink)] shadow-[var(--shadow-1),inset_0_1px_0_rgba(255,255,255,0.35)] hover:bg-[var(--cobalt-ink)]',
    secondary:
      'bg-[var(--crystal)] text-[var(--graphite)] border border-[var(--silver)] shadow-[var(--shadow-1),var(--inset-hi)] hover:bg-[var(--porcelain)]',
    danger:
      'bg-[var(--err-wash)] text-[var(--err)] border border-[var(--err)]/30 shadow-[var(--shadow-1)] hover:bg-[var(--err)] hover:text-[var(--ink-1)]',
    ghost:
      'bg-transparent text-[var(--graphite-2)] border border-transparent hover:bg-[var(--frost)]',
  };
  return (
    <button className={`${base} ${sizing} ${styles[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
};

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  id?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, label, id }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ${
      checked
        ? 'border-[var(--cobalt-ink)] bg-[var(--cobalt)] shadow-[inset_0_1px_3px_rgba(0,0,0,0.2)]'
        : 'border-[var(--silver)] bg-[var(--frost)] shadow-[var(--inset-well)]'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-[0_1px_3px_rgba(24,33,47,0.3)] transition-transform duration-200 ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = 'View options',
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (val: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="atelier-well inline-flex flex-wrap items-center gap-1 rounded-full p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
              active
                ? 'bg-[var(--crystal)] text-[var(--graphite)] shadow-[var(--shadow-1),var(--inset-hi)] border border-[var(--silver)]'
                : 'text-[var(--muted)] hover:text-[var(--graphite)] border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const Badge: React.FC<{
  tone?: 'neutral' | 'ok' | 'warn' | 'err' | 'cobalt';
  children: React.ReactNode;
  title?: string;
  className?: string;
}> = ({ tone = 'neutral', children, title, className = '' }) => {
  const tones: Record<string, string> = {
    neutral: 'bg-[var(--frost)] text-[var(--graphite-2)] border-[var(--silver)]',
    ok: 'bg-[var(--ok-wash)] text-[var(--ok)] border-[var(--ok)]/25',
    warn: 'bg-[var(--warn-wash)] text-[var(--warn)] border-[var(--warn)]/25',
    err: 'bg-[var(--err-wash)] text-[var(--err)] border-[var(--err)]/25',
    cobalt: 'bg-[var(--cobalt-wash)] text-[var(--cobalt-ink)] border-[var(--cobalt)]/25',
  };
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
};

export const SkeletonLine: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`atelier-skeleton rounded-md ${className}`} />
);
