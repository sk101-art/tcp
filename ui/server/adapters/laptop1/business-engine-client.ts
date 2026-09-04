/**
 * Business Impact Engine Client for Node.js/Express
 * Communicates with Business Engine to fetch impact calculations
 */

const BUSINESS_ENGINE_URL =
  process.env.BUSINESS_ENGINE_URL || "http://127.0.0.1:8080";
const BUSINESS_ENGINE_TIMEOUT = parseInt(
  process.env.BUSINESS_ENGINE_TIMEOUT_SECONDS || "5",
  10
) * 1000;
const BUSINESS_ENGINE_ENABLED =
  process.env.BUSINESS_ENGINE_ENABLED?.toLowerCase() !== "false";

export interface BusinessProfile {
  organization_name: string;
  currency: string;
  monthly_infrastructure_cost: number;
  container_count: number;
  sre_hourly_rate: number;
  active_incident_engineers: number;
  services: Array<{
    service_type: string;
    transaction_value_usd?: number;
    transactions_per_minute?: number;
    success_rate_baseline?: number;
    default_mttr_minutes: number;
    sessions_per_minute?: number;
    value_per_session_usd?: number;
    order_value_usd?: number;
    orders_per_minute?: number;
  }>;
}

export interface ImpactCalculation {
  calculation_id: string;
  incident_id: string;
  impact: {
    burn_rate_per_minute: number;
    projected_savings_usd: number;
    estimated_manual_loss_usd: number;
    auto_sre_loss_usd: number;
    revenue_loss_usd: number;
    infrastructure_waste_usd: number;
    triage_overhead_usd: number;
  };
  confidence: {
    score: number;
    level: "HIGH" | "MEDIUM" | "LOW";
  };
  service_type: string;
  burn_rate_per_minute: number;
  audit: {
    calculation_timestamp_utc: string;
  };
}

export async function getBusinessProfile(): Promise<BusinessProfile | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    console.warn("[BE-Client] Business Engine disabled");
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/business-profile`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Profile fetch failed: ${response.status}`,
        await response.text()
      );
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch business profile: ${error}`);
    return null;
  }
}

export async function setBusinessProfile(
  profile: BusinessProfile
): Promise<boolean> {
  if (!BUSINESS_ENGINE_ENABLED) {
    console.warn("[BE-Client] Business Engine disabled");
    return false;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/business-profile`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Profile update failed: ${response.status}`,
        await response.text()
      );
      return false;
    }

    return true;
  } catch (error) {
    console.warn(`[BE-Client] Could not set business profile: ${error}`);
    return false;
  }
}

export async function getIncidentImpact(
  incidentId: string
): Promise<ImpactCalculation | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/incidents/${incidentId}/impact/latest`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      if (response.status !== 404) {
        console.warn(
          `[BE-Client] Impact fetch failed for ${incidentId}: ${response.status}`
        );
      }
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.warn(
      `[BE-Client] Could not fetch impact for ${incidentId}: ${error}`
    );
    return null;
  }
}

export async function calculateIncidentImpact(
  incidentId: string,
  correlationId: string,
  faultType: string,
  severity: string,
  serviceType: string,
  degradedCount: number,
  totalCount: number,
  incidentStartUtc: string,
  autoSreElapsedMinutes: number,
  incidentContext?: Record<string, any>
): Promise<ImpactCalculation | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  const payload = {
    incident_id: incidentId,
    correlation_id: correlationId,
    fault_type: faultType,
    severity,
    service_type: serviceType,
    degraded_count: degradedCount,
    total_count: totalCount,
    incident_start_utc: incidentStartUtc,
    calculation_time_utc: new Date().toISOString(),
    auto_sre_elapsed_minutes: autoSreElapsedMinutes,
    incident_context: incidentContext || {},
  };

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/impact/calculate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Calculation failed for ${incidentId}: ${response.status}`,
        await response.text()
      );
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.warn(
      `[BE-Client] Could not calculate impact for ${incidentId}: ${error}`
    );
    return null;
  }
}

export async function healthCheck(): Promise<boolean> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return true;
  }

  try {
    const response = await fetch(`${BUSINESS_ENGINE_URL}/healthz`, {
      signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
    });
    return response.ok;
  } catch (error) {
    return false;
  }
}
