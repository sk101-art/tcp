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
): Promise<IncidentImpact | null> {
  try {
    const response = await fetch(
      `${API_BASE}/incidents/${incidentData.incident_id}/calculate-impact`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(incidentData),
      }
    );
    if (response.ok) {
      return await response.json();
    }
    return null;
  } catch (error) {
    console.error(
      `Error calculating impact for incident ${incidentData.incident_id}:`,
      error
    );
    return null;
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
