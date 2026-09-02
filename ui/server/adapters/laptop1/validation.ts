export const SUPPORTED_WINDOWS = ["1m", "5m", "15m", "30m", "1h"] as const;
export type SupportedWindow = (typeof SUPPORTED_WINDOWS)[number];

export const SUPPORTED_METRICS = [
  "cpu",
  "memory",
  "networkRx",
  "networkTx",
] as const;
export type SupportedMetric = (typeof SUPPORTED_METRICS)[number];

export interface ValidationResult<T> {
  value?: T;
  error?: string;
}

export function parsePositiveIntQuery(
  rawVal: any,
  paramName: string,
  defaultValue: number,
  maxValue?: number
): ValidationResult<number> {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return { value: defaultValue };
  }

  const str = String(rawVal).trim();
  if (!/^\d+$/.test(str)) {
    return {
      error: `Query parameter '${paramName}' must be a positive integer, received '${str}'`,
    };
  }

  const num = parseInt(str, 10);
  if (isNaN(num) || num <= 0) {
    return {
      error: `Query parameter '${paramName}' must be greater than 0, received '${str}'`,
    };
  }

  if (maxValue !== undefined && num > maxValue) {
    // Safe maximum clamping as per documentation
    return { value: maxValue };
  }

  return { value: num };
}

export function parseNonNegativeIntQuery(
  rawVal: any,
  paramName: string,
  defaultValue?: number
): ValidationResult<number> {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return { value: defaultValue };
  }

  const str = String(rawVal).trim();
  if (!/^\d+$/.test(str)) {
    return {
      error: `Query parameter '${paramName}' must be a non-negative integer, received '${str}'`,
    };
  }

  const num = parseInt(str, 10);
  if (isNaN(num) || num < 0) {
    return {
      error: `Query parameter '${paramName}' must be >= 0, received '${str}'`,
    };
  }

  return { value: num };
}

export function parseWindowQuery(
  rawVal: any
): ValidationResult<SupportedWindow> {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return { value: undefined };
  }

  const str = String(rawVal).trim();
  if (!SUPPORTED_WINDOWS.includes(str as any)) {
    return {
      error: `Invalid window '${str}'. Supported windows: ${SUPPORTED_WINDOWS.join(", ")}`,
    };
  }

  return { value: str as SupportedWindow };
}

export function parseMetricQuery(
  rawVal: any
): ValidationResult<SupportedMetric> {
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    return { value: undefined };
  }

  const str = String(rawVal).trim();
  if (!SUPPORTED_METRICS.includes(str as any)) {
    return {
      error: `Invalid metric '${str}'. Supported metrics: ${SUPPORTED_METRICS.join(", ")}`,
    };
  }

  return { value: str as SupportedMetric };
}
