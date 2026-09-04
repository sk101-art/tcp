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

export interface IncidentWithImpact {
  incident_id: string;
  title: string;
  service_type: string;
  severity: string;
  status: string;
  start_time_utc: string;
  duration_minutes: number;
  impact?: ImpactCalculation;
}

export async function getIncidentsWithImpact(
  limit: number = 50,
  offset: number = 0
): Promise<IncidentWithImpact[] | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/incidents?limit=${limit}&offset=${offset}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Incidents fetch failed: ${response.status}`
      );
      return null;
    }

    const data = await response.json();
    return data.incidents || [];
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch incidents: ${error}`);
    return null;
  }
}

export interface ImpactTrend {
  timestamp_utc: string;
  average_burn_rate: number;
  total_projected_savings: number;
  incident_count: number;
}

export async function getImpactTrending(
  timeRangeDays: number = 30
): Promise<ImpactTrend[] | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/impact/trending?days=${timeRangeDays}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Trending fetch failed: ${response.status}`
      );
      return null;
    }

    const data = await response.json();
    return data.trends || [];
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch impact trends: ${error}`);
    return null;
  }
}

export interface SLACompliance {
  service_type: string;
  target_sla_percent: number;
  actual_uptime_percent: number;
  compliance_status: "COMPLIANT" | "AT_RISK" | "BREACHED";
  incidents_this_period: number;
  projected_recovery: string;
}

export async function getSLACompliance(): Promise<SLACompliance[] | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/sla/compliance`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] SLA compliance fetch failed: ${response.status}`
      );
      return null;
    }

    const data = await response.json();
    return data.compliance || [];
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch SLA compliance: ${error}`);
    return null;
  }
}

export interface ROIProjection {
  scenario: string;
  manual_loss_monthly: number;
  auto_sre_loss_monthly: number;
  projected_savings_monthly: number;
  roi_percent: number;
  confidence: number;
}

export async function getROIProjections(): Promise<ROIProjection[] | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/impact/roi-projections`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] ROI projections fetch failed: ${response.status}`
      );
      return null;
    }

    const data = await response.json();
    return data.projections || [];
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch ROI projections: ${error}`);
    return null;
  }
}

export interface MonthlySummary {
  month_utc: string;
  total_incidents: number;
  total_savings_usd: number;
  average_burn_rate: number;
  average_confidence: number;
  sre_hours_saved: number;
}

export async function getMonthlySummary(
  monthsBack: number = 12
): Promise<MonthlySummary[] | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/impact/monthly-summary?months=${monthsBack}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(BUSINESS_ENGINE_TIMEOUT),
      }
    );

    if (!response.ok) {
      console.warn(
        `[BE-Client] Monthly summary fetch failed: ${response.status}`
      );
      return null;
    }

    const data = await response.json();
    return data.summary || [];
  } catch (error) {
    console.warn(`[BE-Client] Could not fetch monthly summary: ${error}`);
    return null;
  }
}
