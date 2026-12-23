import React from 'react';
import { Badge } from './Controls';

type BadgeTone = 'ok' | 'warn' | 'err' | 'cobalt' | 'neutral';

export interface StatusBadgeProps {
  status?: string | null;
  className?: string;
}

const STATUS_MAP: Record<string, { label: string; tone: BadgeTone }> = {
  RECOVERED: { label: 'RECOVERED', tone: 'ok' },
  VERIFIED: { label: 'VERIFIED', tone: 'ok' },
  APPROVED: { label: 'APPROVED', tone: 'ok' },
  SUCCEEDED: { label: 'SUCCEEDED', tone: 'ok' },
  PASSED: { label: 'PASSED', tone: 'ok' },
  HEALTHY: { label: 'HEALTHY', tone: 'ok' },
  NEEDS_APPROVAL: { label: 'NEEDS_APPROVAL', tone: 'cobalt' },
  IN_PROGRESS: { label: 'IN PROGRESS', tone: 'cobalt' },
  RUNNING: { label: 'IN PROGRESS', tone: 'cobalt' },
  PENDING_APPROVAL: { label: 'NEEDS_APPROVAL', tone: 'cobalt' },
  CANDIDATE: { label: 'CANDIDATE', tone: 'cobalt' },
  BLOCKED: { label: 'BLOCKED', tone: 'warn' },
  VETO: { label: 'VETO', tone: 'warn' },
  DEGRADED: { label: 'DEGRADED', tone: 'warn' },
  FAILED: { label: 'FAILED', tone: 'err' },
  ERROR: { label: 'FAILED', tone: 'err' },
  REJECTED: { label: 'FAILED', tone: 'err' },
  DEMOTED: { label: 'DEMOTED', tone: 'err' },
  ABANDONED: { label: 'NO DATA', tone: 'neutral' },
  NO_DATA: { label: 'NO DATA', tone: 'neutral' },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className }) => {
  const key = String(status || 'NO_DATA').trim().toUpperCase().replace(/\s+/g, '_');
  const mapped = STATUS_MAP[key] || { label: key.replace(/_/g, ' '), tone: 'neutral' as BadgeTone };
  return (
    <Badge tone={mapped.tone} className={className}>
      {mapped.label}
    </Badge>
  );
};
