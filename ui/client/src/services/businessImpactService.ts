/**
 * Service for fetching and managing incident data with Business Impact calculations
 */

export interface ImpactMetrics {
  burn_rate_per_minute: number;
  projected_savings_usd: number;
  estimated_manual_loss_usd: number;
  auto_sre_loss_usd: number;
  revenue_loss_usd: number;
  infrastructure_waste_usd: number;
  triage_overhead_usd: number;
}

export interface ConfidenceScore {
  score: number;
  level: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface IncidentImpact {
  calculation_id: string;
  incident_id: string;
  impact: ImpactMetrics;
  confidence: ConfidenceScore;
  service_type: string;
  burn_rate_per_minute: number;
  audit: {
    calculation_timestamp_utc: string;
  };
}

export interface BusinessProfile {
  organization_name: string;
  currency: string;
  monthly_infrastructure_cost: number;
  container_count: number;
  sre_hourly_rate: number;
  active_incident_engineers: number;
  services: Array<{
    service_type: string;
    default_mttr_minutes: number;
    [key: string]: any;
  }>;
}

const API_BASE = '/api';

export async function fetchBusinessProfile(): Promise<BusinessProfile | null> {
  try {
    const response = await fetch(`${API_BASE}/business/profile`);
    if (response.ok) {
      const data = await response.json();
      return data.profile || null;
    }
    return null;
  } catch (error) {
    console.error('Error fetching business profile:', error);
    return null;
  }
}

export async function updateBusinessProfile(
  profile: BusinessProfile
): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/business/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
    return response.ok;
  } catch (error) {
    console.error('Error updating business profile:', error);
    return false;
  }
}

export async function fetchIncidentImpact(
  incidentId: string
): Promise<IncidentImpact | null> {
  try {
    const response = await fetch(`${API_BASE}/incidents/${incidentId}/impact`);
    if (response.ok) {
      return await response.json();
    }
    return null;
  } catch (error) {
    console.error(`Error fetching impact for incident ${incidentId}:`, error);
    return null;
  }
}

export interface IncidentImpactResult {
  impact: IncidentImpact | null;
  error?: string;
  missing_fields?: string[];
  status?: number;
}

export async function calculateIncidentImpact(
  incidentData: {
    incident_id: string;
    correlation_id?: string;
    fault_type?: string;
    severity?: string;
    service_type?: string;
    degraded_count?: number;
    total_count?: number;
    incident_start_utc?: string;
    auto_sre_elapsed_minutes?: number;
    incident_context?: Record<string, any>;
  }
): Promise<IncidentImpactResult> {
  try {
    const response = await fetch(
      `${API_BASE}/incidents/${incidentData.incident_id}/calculate-impact`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(incidentData),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      return { impact: data as IncidentImpact, status: response.status };
    }
    return {
      impact: null,
      error: data.error || `HTTP ${response.status}`,
      missing_fields: data.missing_fields,
      status: response.status,
    };
  } catch (error: any) {
    console.error(
      `Error calculating impact for incident ${incidentData.incident_id}:`,
      error
    );
    return {
      impact: null,
      error: error?.message || 'Network error while calling Business Impact calculation',
      status: 500,
    };
  }
}

export async function checkBusinessEngineHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/business/health`);
    return response.ok && (await response.json()).status === 'healthy';
  } catch (error) {
    console.error('Error checking Business Engine health:', error);
    return false;
  }
}

export function formatCurrency(value: number): string {
  return `$${Math.max(0, value).toLocaleString(undefined, {
    maximumFractionDigits: 0,
  })}`;
}

export function getConfidenceBadgeColor(
  level: 'HIGH' | 'MEDIUM' | 'LOW'
): string {
  switch (level) {
    case 'HIGH':
      return 'text-[#22C55E] border-[#22C55E] bg-[#22C55E]/10';
    case 'MEDIUM':
      return 'text-[#F59E0B] border-[#F59E0B] bg-[#F59E0B]/10';
    case 'LOW':
      return 'text-[#EF4444] border-[#EF4444] bg-[#EF4444]/10';
    default:
      return 'text-[#FFFFFF] border-[#FFFFFF] bg-[#FFFFFF]/10';
  }
}

export function getROI(
  manualLoss: number,
  autoLoss: number
): number {
  if (autoLoss === 0) return 0;
  return Math.round((manualLoss - autoLoss) / autoLoss * 100);
}

// Enhanced APIs for all 10 UI pages

export interface IncidentWithImpact {
  incident_id: string;
  title: string;
  service_type: string;
  severity: string;
  status: string;
  start_time_utc: string;
  duration_minutes: number;
  impact?: IncidentImpact;
}

export async function fetchIncidentsWithImpact(
  limit: number = 50,
  offset: number = 0
): Promise<IncidentWithImpact[] | null> {
  try {
    const response = await fetch(
      `${API_BASE}/business/incidents-with-impact?limit=${limit}&offset=${offset}`
    );
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.incidents) && data.incidents.length > 0) {
        return data.incidents;
      }
    }
  } catch {
    // Business Impact Engine offline; fall back to Laptop 1 Gateway /api/incidents
  }

  try {
    const fallback = await fetch(`${API_BASE}/incidents?limit=${limit}&offset=${offset}`);
    if (!fallback.ok) return null;
    const body = await fallback.json();
    const rows = Array.isArray(body.data) ? body.data : Array.isArray(body.incidents) ? body.incidents : [];
    return rows.map((item: any) => ({
      incident_id: String(item.id || item.incident_id || ''),
      service: String(item.targetService || item.service || 'unknown'),
      severity: String(item.severity || 'MEDIUM'),
      status: String(item.status || 'DETECTED'),
      detected_at: String(item.latestTimestamp || item.earliestTimestamp || new Date().toISOString()),
      summary: String(item.logClusterTemplate || item.summary || ''),
      occurrence_count: Number(item.occurrenceCount || item.occurrence_count || 1),
    }));
  } catch (error) {
    console.error('Error fetching incidents fallback:', error);
    return null;
  }
}

export interface ImpactTrend {
  timestamp_utc: string;
  average_burn_rate: number;
  total_projected_savings: number;
  incident_count: number;
}

export async function fetchImpactTrending(
  timeRangeDays: number = 30
): Promise<ImpactTrend[] | null> {
  try {
    const response = await fetch(
      `${API_BASE}/business/impact-trending?days=${timeRangeDays}`
    );
    if (response.ok) {
      const data = await response.json();
      return data.trends || null;
    }
    return null;
  } catch (error) {
    console.error('Error fetching impact trending:', error);
    return null;
  }
}

export interface SLACompliance {
  service_type: string;
  target_sla_percent: number;
  actual_uptime_percent: number;
  compliance_status: 'COMPLIANT' | 'AT_RISK' | 'BREACHED';
  incidents_this_period: number;
  projected_recovery: string;
}

export async function fetchSLACompliance(): Promise<SLACompliance[] | null> {
  try {
    const response = await fetch(`${API_BASE}/business/sla-compliance`);
    if (response.ok) {
      const data = await response.json();
      return data.compliance || null;
    }
    return null;
  } catch (error) {
    console.error('Error fetching SLA compliance:', error);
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

export async function fetchROIProjections(): Promise<ROIProjection[] | null> {
  try {
    const response = await fetch(`${API_BASE}/business/roi-projections`);
    if (response.ok) {
      const data = await response.json();
      return data.projections || null;
    }
    return null;
  } catch (error) {
    console.error('Error fetching ROI projections:', error);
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

export async function fetchMonthlySummary(
  monthsBack: number = 12
): Promise<MonthlySummary[] | null> {
  try {
    const response = await fetch(
      `${API_BASE}/business/monthly-summary?months=${monthsBack}`
    );
    if (response.ok) {
      const data = await response.json();
      return data.summary || null;
    }
    return null;
  } catch (error) {
    console.error('Error fetching monthly summary:', error);
    return null;
  }
}
