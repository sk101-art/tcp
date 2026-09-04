import React, { useState, useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  Lock,
  Search,
  Shield,
  Trash2,
  User,
} from 'lucide-react';

interface AuditEntry {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  actionType: 'incident' | 'approval' | 'change' | 'access' | 'config';
  severity: 'low' | 'medium' | 'high';
  service: string;
  details: string;
  status: 'success' | 'failed';
  resourceId: string;
}

const mockAuditLogs: AuditEntry[] = [
  {
    id: 'AUD-001',
    timestamp: '2026-09-05T14:32:15Z',
    user: 'sarah.jenkins@company.com',
    action: 'Auto-remediation Executed',
    actionType: 'incident',
    severity: 'high',
    service: 'auth-service-v2',
    details: 'Connection pool exhaustion resolved via scaling',
    status: 'success',
    resourceId: 'INC-9042',
  },
  {
    id: 'AUD-002',
    timestamp: '2026-09-05T14:20:30Z',
    user: 'ops-approval-bot',
    actionType: 'approval',
    action: 'Safety Gate Approved',
    severity: 'high',
    service: 'api-gateway',
    details: 'Manual approval for high-risk remediation',
    status: 'success',
    resourceId: 'INC-9043',
  },
  {
    id: 'AUD-003',
    timestamp: '2026-09-05T14:15:45Z',
    user: 'ops-admin@company.com',
    action: 'Policy Updated',
    actionType: 'config',
    severity: 'medium',
    service: 'payment-service',
    details: 'Updated auto-remediation threshold from 90% to 85%',
    status: 'success',
    resourceId: 'POL-018',
  },
  {
    id: 'AUD-004',
    timestamp: '2026-09-05T13:55:20Z',
    user: 'incident-bot',
    action: 'Incident Escalated',
    actionType: 'incident',
    severity: 'high',
    service: 'payment-service',
    details: 'Low confidence score blocked auto-remediation',
    status: 'failed',
    resourceId: 'INC-9044',
  },
  {
    id: 'AUD-005',
    timestamp: '2026-09-05T13:42:10Z',
    user: 'datadog-integration@company.com',
    action: 'Access Granted',
    actionType: 'access',
    severity: 'low',
    service: 'observability',
    details: 'Read access to metrics dashboard',
    status: 'success',
    resourceId: 'USR-234',
  },
  {
    id: 'AUD-006',
    timestamp: '2026-09-05T12:30:05Z',
    user: 'security-admin@company.com',
    action: 'Compliance Check',
    actionType: 'change',
    severity: 'medium',
    service: 'all-services',
    details: 'SOC 2 compliance audit completed',
    status: 'success',
    resourceId: 'AUDIT-SOC2-Q3',
  },
  {
    id: 'AUD-007',
    timestamp: '2026-09-05T11:15:40Z',
    user: 'sre-team@company.com',
    action: 'Configuration Rolled Back',
    actionType: 'change',
    severity: 'high',
    service: 'api-gateway',
    details: 'Reverted policy change due to unexpected side effects',
    status: 'success',
    resourceId: 'POL-017',
  },
  {
    id: 'AUD-008',
    timestamp: '2026-09-05T10:05:15Z',
    user: 'monitoring-system@company.com',
    action: 'Alert Triggered',
    actionType: 'incident',
    severity: 'high',
    service: 'redis-cache',
    details: 'Memory usage exceeded 85% threshold',
    status: 'success',
    resourceId: 'ALT-8934',
  },
];

export function AuditLog() {
  const [searchTerm, setSearchTerm] = useState('');
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return mockAuditLogs.filter((entry) => {
      if (
        searchTerm &&
        !entry.details.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !entry.user.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !entry.service.toLowerCase().includes(searchTerm.toLowerCase())
      ) {
        return false;
      }
      if (actionFilter && entry.actionType !== actionFilter) return false;
      if (severityFilter && entry.severity !== severityFilter) return false;
      if (statusFilter && entry.status !== statusFilter) return false;
      return true;
    });
  }, [searchTerm, actionFilter, severityFilter, statusFilter]);

  const getActionIcon = (type: string) => {
    switch (type) {
      case 'incident':
        return <AlertCircle className="w-4 h-4" />;
      case 'approval':
        return <Shield className="w-4 h-4" />;
      case 'access':
        return <Lock className="w-4 h-4" />;
      case 'config':
        return <Clock className="w-4 h-4" />;
      case 'change':
        return <User className="w-4 h-4" />;
      default:
        return <AlertCircle className="w-4 h-4" />;
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'high':
        return 'text-red-400 bg-red-400/10 border-red-400/20';
      case 'medium':
        return 'text-orange-400 bg-orange-400/10 border-orange-400/20';
      case 'low':
        return 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20';
      default:
        return 'text-zinc-400 bg-zinc-800 border-zinc-700';
    }
  };

  const getStatusColor = (status: string) => {
    return status === 'success'
      ? 'text-emerald-400 bg-emerald-400/10'
      : 'text-red-400 bg-red-400/10';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
          Audit Log
        </h1>
        <p className="text-sm text-zinc-500 mt-1">
          Comprehensive action history and compliance tracking
        </p>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <p className="text-sm text-zinc-400 mb-1">Total Actions</p>
          <p className="text-2xl font-bold text-zinc-100">{mockAuditLogs.length}</p>
        </div>
        <div className="bg-emerald-950/20 border border-emerald-900/50 p-4 rounded-lg">
          <p className="text-sm text-emerald-400 mb-1">Successful</p>
          <p className="text-2xl font-bold text-emerald-300">
            {mockAuditLogs.filter((a) => a.status === 'success').length}
          </p>
        </div>
        <div className="bg-red-950/20 border border-red-900/50 p-4 rounded-lg">
          <p className="text-sm text-red-400 mb-1">Failed</p>
          <p className="text-2xl font-bold text-red-300">
            {mockAuditLogs.filter((a) => a.status === 'failed').length}
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <button className="flex items-center gap-2 text-sm text-zinc-400 hover:text-zinc-300">
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          {/* Search */}
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by user, service, or details..."
              className="w-full pl-10 pr-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-cyan-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {/* Filter Buttons */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-400 uppercase">Action Type</p>
          <div className="flex flex-wrap gap-2">
            {['incident', 'approval', 'access', 'config', 'change'].map((type) => (
              <button
                key={type}
                onClick={() => setActionFilter(actionFilter === type ? null : type)}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                  actionFilter === type
                    ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
                    : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                {type.charAt(0).toUpperCase() + type.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-2 gap-3">
          {/* Severity */}
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase mb-2">Severity</p>
            <select
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
              value={severityFilter || ''}
              onChange={(e) => setSeverityFilter(e.target.value || null)}
            >
              <option value="">All Severities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          {/* Status */}
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase mb-2">Status</p>
            <select
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
              value={statusFilter || ''}
              onChange={(e) => setStatusFilter(e.target.value || null)}
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
        <div className="divide-y divide-zinc-800">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-zinc-500">
              No audit entries match your filters
            </div>
          ) : (
            filtered.map((entry) => (
              <div key={entry.id}>
                <button
                  onClick={() =>
                    setExpandedId(expandedId === entry.id ? null : entry.id)
                  }
                  className="w-full text-left p-4 hover:bg-zinc-800/50 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-1 text-zinc-500">{getActionIcon(entry.actionType)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-zinc-100">
                            {entry.action}
                          </p>
                          <p className="text-xs text-zinc-500 mt-1">
                            {entry.user} • {entry.service}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span
                            className={`text-xs px-2 py-1 rounded border font-mono ${getSeverityColor(
                              entry.severity
                            )}`}
                          >
                            {entry.severity.toUpperCase()}
                          </span>
                          <span
                            className={`text-xs px-2 py-1 rounded font-mono flex items-center gap-1 ${getStatusColor(
                              entry.status
                            )}`}
                          >
                            {entry.status === 'success' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <AlertCircle className="w-3 h-3" />
                            )}
                            {entry.status.toUpperCase()}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-zinc-500 mt-2 font-mono">
                        {new Date(entry.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                </button>

                {/* Expanded Details */}
                {expandedId === entry.id && (
                  <div className="bg-zinc-800/50 p-4 border-t border-zinc-800">
                    <div className="space-y-3">
                      <div>
                        <p className="text-xs text-zinc-400 font-semibold uppercase">Details</p>
                        <p className="text-sm text-zinc-300 mt-1">{entry.details}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-zinc-400">Resource ID</p>
                          <p className="text-sm font-mono text-cyan-400 mt-1">{entry.resourceId}</p>
                        </div>
                        <div>
                          <p className="text-xs text-zinc-400">Audit ID</p>
                          <p className="text-sm font-mono text-zinc-300 mt-1">{entry.id}</p>
                        </div>
                      </div>
                      <button className="text-xs text-zinc-500 hover:text-zinc-400 flex items-center gap-1 mt-2">
                        <Trash2 className="w-3 h-3" />
                        View related entries
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Pagination */}
      {filtered.length > 0 && (
        <div className="flex items-center justify-between text-xs text-zinc-500 p-4 bg-zinc-900 border border-zinc-800 rounded-lg">
          <span>Showing {filtered.length} of {mockAuditLogs.length} entries</span>
          <div className="flex gap-2">
            <button className="px-3 py-1.5 rounded border border-zinc-700 hover:border-zinc-600 text-zinc-400 hover:text-zinc-300">
              ← Prev
            </button>
            <button className="px-3 py-1.5 rounded border border-zinc-700 hover:border-zinc-600 text-zinc-400 hover:text-zinc-300">
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
