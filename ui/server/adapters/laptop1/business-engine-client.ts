/**
 * Business Impact Engine Client for Node.js/Express
 * Communicates with Business Engine to fetch impact calculations
 */

const BUSINESS_ENGINE_URL =
  process.env.BUSINESS_ENGINE_URL || "http://127.0.0.1:8095";
const BUSINESS_ENGINE_TIMEOUT = parseInt(
  process.env.BUSINESS_ENGINE_TIMEOUT_SECONDS || "5",
  10
) * 1000;
const BUSINESS_ENGINE_ENABLED =
  process.env.BUSINESS_ENGINE_ENABLED?.toLowerCase() !== "false";

export interface BusinessProfile {
  currency?: string;
  monthly_infrastructure_cost?: number | string;
  total_active_container_count?: number;
  sre_hourly_cost?: number | string;
  active_incident_engineers?: number;
  service_inputs?: Record<
    string,
    {
      failed_orders_per_minute?: number | string;
      average_order_value?: number | string;
      cart_recovery_rate?: number | string;
      [key: string]: any;
    }
  >;
  infrastructure_degradation_multiplier?: number | string;
  manual_fix_time_override_minutes?: number | null;
  organization_name?: string;
  monthly_infrastructure_cost_usd?: number | string;
  total_active_containers?: number;
  container_count?: number;
  sre_hourly_rate_usd?: number | string;
  sre_hourly_rate?: number | string;
  incident_engineers?: number;
  loss_multiplier?: number | string;
  manual_fix_minutes_override?: number | null;
  failed_orders_per_minute?: number | string;
  avg_order_value_usd?: number | string;
  order_value_usd?: number | string;
  cart_recovery_rate?: number | string;
  services?: Array<{
    service_type: string;
    transaction_value_usd?: number;
    transactions_per_minute?: number;
    success_rate_baseline?: number;
    default_mttr_minutes?: number;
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

export class BusinessEngineHttpError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`Business Engine request failed with HTTP ${status}`);
    this.name = "BusinessEngineHttpError";
    this.status = status;
    this.body = body;
  }
}

async function readErrorBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function mapBusinessProfileToLiveSchema(rawProfile: any): any | null {
  if (!rawProfile || typeof rawProfile !== "object") {
    return null;
  }

  const p = rawProfile.profile?.profile ?? rawProfile.profile ?? rawProfile;

  const monthly_infrastructure_cost =
    p.monthly_infrastructure_cost ?? p.monthly_infrastructure_cost_usd;

  const total_active_container_count =
    p.total_active_container_count ?? p.total_active_containers ?? p.container_count;

  const sre_hourly_cost =
    p.sre_hourly_cost ?? p.sre_hourly_rate_usd ?? p.sre_hourly_rate;

  const active_incident_engineers =
    p.active_incident_engineers ?? p.incident_engineers;

  const infrastructure_degradation_multiplier =
    p.infrastructure_degradation_multiplier ?? p.loss_multiplier;

  const manual_fix_time_override_minutes =
    p.manual_fix_time_override_minutes ?? p.manual_fix_minutes_override;

  if (
    monthly_infrastructure_cost === undefined ||
    monthly_infrastructure_cost === null ||
    monthly_infrastructure_cost === "" ||
    total_active_container_count === undefined ||
    total_active_container_count === null ||
    total_active_container_count === "" ||
    sre_hourly_cost === undefined ||
    sre_hourly_cost === null ||
    sre_hourly_cost === "" ||
    active_incident_engineers === undefined ||
    active_incident_engineers === null ||
    active_incident_engineers === ""
  ) {
    return null;
  }

  const serviceInputs: Record<string, any> = {};

  if (p.service_inputs && typeof p.service_inputs === "object") {
    for (const [key, val] of Object.entries(p.service_inputs)) {
      if (val && typeof val === "object") {
        serviceInputs[key] = { ...val };
      }
    }
  }

  const orderServiceInArr = Array.isArray(p.services)
    ? p.services.find(
        (s: any) => s.service_type === "ORDER" || s.service === "ORDER"
      )
    : undefined;

  const existingOrder = serviceInputs.ORDER ?? {};

  const failed_orders_per_minute =
    existingOrder.failed_orders_per_minute ??
    p.failed_orders_per_minute ??
    orderServiceInArr?.orders_per_minute ??
    orderServiceInArr?.failed_orders_per_minute;

  const average_order_value =
    existingOrder.average_order_value ??
    p.average_order_value ??
    p.avg_order_value_usd ??
    p.order_value_usd ??
    orderServiceInArr?.avg_order_value_usd ??
    orderServiceInArr?.order_value_usd ??
    orderServiceInArr?.average_order_value;

  const cart_recovery_rate =
    existingOrder.cart_recovery_rate ??
    p.cart_recovery_rate ??
    orderServiceInArr?.cart_recovery_rate;

  const orderObj: Record<string, any> = {};
  if (failed_orders_per_minute !== undefined && failed_orders_per_minute !== null && failed_orders_per_minute !== "") {
    orderObj.failed_orders_per_minute = failed_orders_per_minute;
  }
  if (average_order_value !== undefined && average_order_value !== null && average_order_value !== "") {
    orderObj.average_order_value = average_order_value;
  }
  if (cart_recovery_rate !== undefined && cart_recovery_rate !== null && cart_recovery_rate !== "") {
    orderObj.cart_recovery_rate = cart_recovery_rate;
  }

  if (Object.keys(orderObj).length > 0) {
    serviceInputs.ORDER = orderObj;
  }

  if (Object.keys(serviceInputs).length === 0) {
    return null;
  }

  const liveProfile: Record<string, any> = {
    monthly_infrastructure_cost,
    total_active_container_count: Number(total_active_container_count),
    sre_hourly_cost,
    active_incident_engineers: Number(active_incident_engineers),
    service_inputs: serviceInputs,
  };

  if (
    !Number.isInteger(liveProfile.total_active_container_count) ||
    liveProfile.total_active_container_count <= 0
  ) {
    return null;
  }
  if (
    !Number.isInteger(liveProfile.active_incident_engineers) ||
    liveProfile.active_incident_engineers <= 0
  ) {
    return null;
  }

  if (p.currency !== undefined && p.currency !== null && p.currency !== "") {
    liveProfile.currency = p.currency;
  }

  if (
    infrastructure_degradation_multiplier !== undefined &&
    infrastructure_degradation_multiplier !== null &&
    infrastructure_degradation_multiplier !== ""
  ) {
    liveProfile.infrastructure_degradation_multiplier = infrastructure_degradation_multiplier;
  }

  if (
    manual_fix_time_override_minutes !== undefined &&
    manual_fix_time_override_minutes !== null &&
    manual_fix_time_override_minutes !== ""
  ) {
    const n = Number(manual_fix_time_override_minutes);
    if (!Number.isInteger(n) || n <= 0) {
      return null;
    }
    liveProfile.manual_fix_time_override_minutes = n;
  }

  return liveProfile;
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

  const mappedProfile = mapBusinessProfileToLiveSchema(profile);
  if (!mappedProfile) {
    console.warn("[BE-Client] Invalid or incomplete business profile; refusing to update");
    return false;
  }

  try {
    const response = await fetch(
      `${BUSINESS_ENGINE_URL}/api/v1/business-profile`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mappedProfile),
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
  faultType: string,
  severity: string,
  serviceType: string,
  degradedContainerCount: number,
  incidentStartUtc: string,
  autoSreElapsedMinutes: number | null,
  businessProfile: unknown
): Promise<ImpactCalculation | null> {
  if (!BUSINESS_ENGINE_ENABLED) {
    return null;
  }

  const mappedProfile = mapBusinessProfileToLiveSchema(businessProfile);
  if (!mappedProfile) {
    console.warn(
      `[BE-Client] Invalid or incomplete business profile for incident ${incidentId}`
    );
    return null;
  }

  const payload = {
    schema_version: "1.0.0",
    incident: {
      incident_id: incidentId,
      service: serviceType,
      fault_type: faultType,
      severity,
      incident_started_at: incidentStartUtc,
      calculation_time: new Date().toISOString(),
      degraded_container_count: degradedContainerCount,
    },
    business_profile: mappedProfile,
    auto_sre_elapsed_minutes: autoSreElapsedMinutes,
    field_provenance: [],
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
      const body = await readErrorBody(response);
      console.warn(
        `[BE-Client] Calculation failed for ${incidentId}: ${response.status}`,
        body
      );
      throw new BusinessEngineHttpError(response.status, body);
    }

    return await response.json();
  } catch (error) {
    if (error instanceof BusinessEngineHttpError) throw error;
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
