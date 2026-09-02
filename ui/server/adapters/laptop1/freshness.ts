export type FreshnessStatus = "fresh" | "delayed" | "stale";

export function calculateFreshness(timestampStr: string): FreshnessStatus {
  try {
    const generatedAt = new Date(timestampStr).getTime();
    if (isNaN(generatedAt)) {
      return "stale";
    }
    
    const now = Date.now();
    const diffMs = now - generatedAt;
    const diffSeconds = diffMs / 1000;

    if (diffSeconds < 15) {
      return "fresh";
    } else if (diffSeconds <= 30) {
      return "delayed";
    } else {
      return "stale";
    }
  } catch (error) {
    return "stale";
  }
}
