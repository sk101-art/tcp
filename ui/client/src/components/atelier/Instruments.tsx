import React from 'react';

export const StatusLED: React.FC<{
  tone: 'ok' | 'warn' | 'err' | 'cobalt' | 'muted';
  pulse?: boolean;
  label?: string;
}> = ({ tone, pulse = false, label }) => {
  const colors: Record<string, string> = {
    ok: 'bg-[var(--ok)]',
    warn: 'bg-[var(--warn)]',
    err: 'bg-[var(--err)]',
    cobalt: 'bg-[var(--cobalt)]',
    muted: 'bg-[var(--faint)]',
  };
  return (
    <span
      aria-label={label}
      className={`relative inline-flex h-2.5 w-2.5 shrink-0 rounded-full ${colors[tone]} shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_0_0_1px_rgba(24,33,47,0.12)]`}
    >
      {pulse && (
        <span className={`absolute inset-0 rounded-full ${colors[tone]} opacity-55 animate-ping`} />
      )}
    </span>
  );
};

export const AnalogGauge: React.FC<{
  value: number;
  min?: number;
  max?: number;
  label: string;
  unit?: string;
  size?: number;
}> = ({ value, min = 0, max = 100, label, unit = '', size = 148 }) => {
  const pct = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));
  const angle = -110 + pct * 220;
  const cx = 80;
  const cy = 78;
  const r = 56;
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const a = ((-110 + i * 22) * Math.PI) / 180;
    const x1 = cx + Math.sin(a) * (r - 6);
    const y1 = cy - Math.cos(a) * (r - 6);
    const x2 = cx + Math.sin(a) * r;
    const y2 = cy - Math.cos(a) * r;
    return { x1, y1, x2, y2 };
  });

  return (
    <div className="inline-flex flex-col items-center" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}>
      <svg width={size} height={size * 0.78} viewBox="0 0 160 124">
        <circle cx={cx} cy={cy} r={r + 6} fill="var(--frost)" stroke="var(--silver)" strokeWidth="1" />
        {ticks.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="var(--faint)" strokeWidth={i % 5 === 0 ? 2 : 1} strokeLinecap="round" />
        ))}
        <g transform={`rotate(${angle} ${cx} ${cy})`} style={{ transition: 'transform 520ms var(--ease-spring)' }}>
          <line x1={cx} y1={cy + 6} x2={cx} y2={cy - r + 10} stroke="var(--cobalt-ink)" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        <circle cx={cx} cy={cy} r="5.5" fill="var(--crystal)" stroke="var(--silver)" strokeWidth="1.5" />
      </svg>
      <div className="-mt-3 text-center">
        <div className="atelier-mono text-lg font-semibold text-[var(--graphite)]">
          {value.toLocaleString(undefined, { maximumFractionDigits: 1 })}
          {unit}
        </div>
        <div className="text-[11px] text-[var(--muted)]">{label}</div>
      </div>
    </div>
  );
};

export const OdometerCounter: React.FC<{
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}> = ({ value, prefix = '', suffix = '', className = '' }) => (
  <span className={`atelier-mono inline-flex items-baseline gap-0.5 tabular-nums transition-all duration-300 ${className}`}>
    {prefix && <span className="text-[0.8em] text-[var(--muted)]">{prefix}</span>}
    <span>{value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
    {suffix && <span className="text-[0.75em] text-[var(--muted)]">{suffix}</span>}
  </span>
);
