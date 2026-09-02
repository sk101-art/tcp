export type FreshnessStatus = "fresh" | "delayed" | "stale";
export type FreshnessTier = "operational" | "batch";

export function calculateFreshness(
  timestampStr: string | null | undefined,
  tier: FreshnessTier = "operational"
): FreshnessStatus {
  if (!timestampStr) return "stale";

  try {
    const generatedAt = new Date(timestampStr).getTime();
    if (isNaN(generatedAt)) {
      return "stale";
    }

    const now = Date.now();
    const diffSeconds = (now - generatedAt) / 1000;

    if (diffSeconds < 0) {
      // Future timestamp clock skew tolerance up to 5s
      return "fresh";
    }

    if (tier === "batch") {
      if (diffSeconds < 60) {
        return "fresh";
      } else if (diffSeconds <= 300) {
        return "delayed";
      } else {
        return "stale";
      }
    }

    // Default: operational tier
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
