/** Shared en-US currency & compact range formatter (no cents >= $1,000, compact $59k-$227k ranges). */

export function formatKpiMoney(value: number, currency: string = 'USD'): string {
  const sym = currency === 'INR' ? '₹' : '$';
  const sign = value < 0 ? '-' : '';
  const formatted = Math.abs(Math.round(value)).toLocaleString('en-US');
  return `${sign}${sym}${formatted}`;
}

export function formatMoney(value: number, currency: string = 'USD'): string {
  const sym = currency === 'INR' ? '₹' : '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const digits = abs >= 1000 ? 0 : 2;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${sign}${sym}${formatted}`;
}

export function formatCompact(value: number, currency: string = 'USD'): string {
  const sym = currency === 'INR' ? '₹' : '$';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${sym}${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1000) {
    return `${sym}${Math.round(value / 1000).toLocaleString('en-US')}k`;
  }
  return formatMoney(value, currency);
}

export function formatMoneyRange(low: number, high: number, currency: string = 'USD'): string {
  return `${formatCompact(low, currency)}–${formatCompact(high, currency)}`;
}
