export const BUSINESS_SERVICES = new Set([
  'api-gateway',
  'auth-service',
  'order-service',
  'payment-service',
  'postgres-db',
  'redis',
  'rabbitmq',
]);

export interface BusinessHealthSummary {
  healthy: number;
  total: number;
  label: string;
  infraHealthy: number;
  infraTotal: number;
}

export function selectBusinessHealth(snapshot: any): BusinessHealthSummary {
  const rawList: any[] = snapshot?.services ? Object.values(snapshot.services) : [];
  const filtered = rawList.filter((s) => !String(s?.name || '').startsWith('shadow-'));
  const biz = filtered.filter((s) => BUSINESS_SERVICES.has(String(s?.name || '').toLowerCase()));
  const infra = filtered.filter((s) => !BUSINESS_SERVICES.has(String(s?.name || '').toLowerCase()));

  const healthy = biz.filter((s) => String(s?.status || s?.health || '').toLowerCase() === 'healthy').length;
  const total = BUSINESS_SERVICES.size;
  const infraHealthy = infra.filter((s) => String(s?.status || s?.health || '').toLowerCase() === 'healthy').length;
  const infraTotal = infra.length;

  return {
    healthy,
    total,
    label: `${healthy} of ${total} services healthy`,
    infraHealthy,
    infraTotal,
  };
}
