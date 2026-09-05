import React, { useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Plus,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
  Copy,
} from 'lucide-react';

interface Policy {
  id: string;
  name: string;
  description: string;
  service: string;
  rules: string[];
  enabled: boolean;
  requiresApproval: boolean;
  confidenceThreshold: number;
  maxConcurrentActions: number;
  createdAt: string;
  testsAgainstHistorical: number;
  successRate: number;
}

const mockPolicies: Policy[] = [
  {
    id: 'POL-001',
    name: 'Auto-Scale on CPU Spike',
    description: 'Automatically scale services when CPU exceeds 80%',
    service: 'auth-service-v2',
    rules: ['cpu > 80%', 'sustained > 2 minutes', 'replicas < max'],
    enabled: true,
    requiresApproval: false,
    confidenceThreshold: 0.85,
    maxConcurrentActions: 1,
    createdAt: '2026-08-15T10:30:00Z',
    testsAgainstHistorical: 127,
    successRate: 0.96,
  },
  {
    id: 'POL-002',
    name: 'Circuit Breaker on Error Rate',
    description: 'Enable circuit breaker if error rate > 5%',
    service: 'api-gateway',
    rules: ['error_rate > 5%', 'sustained > 30 seconds'],
    enabled: true,
    requiresApproval: true,
    confidenceThreshold: 0.90,
    maxConcurrentActions: 1,
    createdAt: '2026-08-20T14:15:00Z',
    testsAgainstHistorical: 89,
    successRate: 0.92,
  },
  {
    id: 'POL-003',
    name: 'Graceful Degradation',
    description: 'Reduce feature set during database latency spike',
    service: 'payment-service',
    rules: ['db_latency > 500ms', 'error_rate increasing'],
    enabled: false,
    requiresApproval: true,
    confidenceThreshold: 0.88,
    maxConcurrentActions: 1,
    createdAt: '2026-08-10T09:00:00Z',
    testsAgainstHistorical: 45,
    successRate: 0.87,
  },
  {
    id: 'POL-004',
    name: 'Cache Flush on Memory Pressure',
    description: 'Clear Redis cache when memory > 90%',
    service: 'redis-cache',
    rules: ['memory > 90%', 'eviction_rate > 1000/sec'],
    enabled: true,
    requiresApproval: false,
    confidenceThreshold: 0.80,
    maxConcurrentActions: 1,
    createdAt: '2026-09-01T13:30:00Z',
    testsAgainstHistorical: 156,
    successRate: 0.94,
  },
];

export function PolicyManagement() {
  const [policies, setPolicies] = useState<Policy[]>(mockPolicies);
  const [selectedPolicy, setSelectedPolicy] = useState<Policy | null>(mockPolicies[0]);
  const [isCreating, setIsCreating] = useState(false);

  const togglePolicy = (id: string) => {
    setPolicies(
      policies.map((p) =>
        p.id === id ? { ...p, enabled: !p.enabled } : p
      )
    );
  };

  const deletePolicy = (id: string) => {
    setPolicies(policies.filter((p) => p.id !== id));
    if (selectedPolicy?.id === id) {
      setSelectedPolicy(policies[0]);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-6 h-6 text-cyan-500" />
            <div>
              <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
                Policy Management
              </h1>
              <p className="text-sm text-zinc-500 mt-1">
                Auto-remediation rules and safety gates
              </p>
            </div>
          </div>
          <button className="flex items-center gap-2 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium transition-colors">
            <Plus className="w-4 h-4" />
            New Policy
          </button>
        </div>
      </div>

      {/* Policy Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Policy List */}
        <div className="lg:col-span-1 space-y-2 max-h-[600px] overflow-y-auto">
          {policies.map((policy) => (
            <button
              key={policy.id}
              onClick={() => setSelectedPolicy(policy)}
              className={`w-full text-left p-4 rounded-lg border transition-colors ${
                selectedPolicy?.id === policy.id
                  ? 'bg-zinc-800 border-cyan-500/50'
                  : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <p className="text-sm font-medium text-zinc-100 flex-1">
                  {policy.name}
                </p>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePolicy(policy.id);
                  }}
                  className={`w-5 h-5 rounded border transition-colors ${
                    policy.enabled
                      ? 'bg-emerald-500 border-emerald-500'
                      : 'bg-zinc-800 border-zinc-700'
                  }`}
                >
                  {policy.enabled && (
                    <CheckCircle2 className="w-4 h-4 text-white" />
                  )}
                </button>
              </div>
              <p className="text-xs text-zinc-500 mb-2">{policy.service}</p>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${policy.successRate * 100}%` }}
                  />
                </div>
                <span className="text-xs text-zinc-400 font-mono">
                  {Math.round(policy.successRate * 100)}%
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Policy Details */}
        <div className="lg:col-span-2">
          {selectedPolicy ? (
            <div className="space-y-4">
              {/* Header */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h2 className="text-2xl font-bold text-zinc-100">
                      {selectedPolicy.name}
                    </h2>
                    <p className="text-sm text-zinc-500 mt-1">
                      {selectedPolicy.description}
                    </p>
                  </div>
                  <button
                    onClick={() => deletePolicy(selectedPolicy.id)}
                    className="p-2 hover:bg-red-500/10 rounded text-red-500 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-zinc-500">Service</p>
                    <p className="font-mono text-zinc-100">
                      {selectedPolicy.service}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Status</p>
                    <div className="flex items-center gap-2 mt-1">
                      <div
                        className={`w-2 h-2 rounded-full ${
                          selectedPolicy.enabled
                            ? 'bg-emerald-500'
                            : 'bg-zinc-500'
                        }`}
                      />
                      <span className="text-zinc-100">
                        {selectedPolicy.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Rules */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-3">
                  Trigger Rules
                </h3>
                <div className="space-y-2">
                  {selectedPolicy.rules.map((rule, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-zinc-800/50 rounded border border-zinc-700 font-mono text-sm text-zinc-300"
                    >
                      {rule}
                    </div>
                  ))}
                </div>
              </div>

              {/* Safety Settings */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                  Safety Settings
                </h3>
                <div className="space-y-4">
                  {/* Confidence Threshold */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm font-medium text-zinc-300">
                        Confidence Threshold
                      </p>
                      <span className="text-sm font-bold text-cyan-400">
                        {Math.round(selectedPolicy.confidenceThreshold * 100)}%
                      </span>
                    </div>
                    <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-cyan-500 h-full"
                        style={{
                          width: `${selectedPolicy.confidenceThreshold * 100}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Approval Required */}
                  <div className="flex items-center justify-between p-3 bg-zinc-800/50 rounded border border-zinc-700">
                    <div>
                      <p className="text-sm font-medium text-zinc-300">
                        Requires Approval
                      </p>
                      <p className="text-xs text-zinc-500 mt-1">
                        Manual review before execution
                      </p>
                    </div>
                    <div
                      className={`w-5 h-5 rounded border ${
                        selectedPolicy.requiresApproval
                          ? 'bg-orange-500/20 border-orange-500/50'
                          : 'bg-emerald-500/20 border-emerald-500/50'
                      }`}
                    >
                      {selectedPolicy.requiresApproval && (
                        <Shield className="w-4 h-4 text-orange-500" />
                      )}
                    </div>
                  </div>

                  {/* Max Concurrent Actions */}
                  <div>
                    <p className="text-sm font-medium text-zinc-300 mb-2">
                      Max Concurrent Actions: {selectedPolicy.maxConcurrentActions}
                    </p>
                    <div className="flex gap-1">
                      {[1, 2, 3, 5, 10].map((num) => (
                        <button
                          key={num}
                          className={`px-3 py-1 rounded text-xs font-medium border transition-colors ${
                            selectedPolicy.maxConcurrentActions === num
                              ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Performance */}
              <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                  Performance
                </h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-zinc-400">Tests Against History</p>
                    <p className="text-3xl font-bold text-cyan-400 mt-1">
                      {selectedPolicy.testsAgainstHistorical}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-zinc-400">Success Rate</p>
                    <p className="text-3xl font-bold text-emerald-400 mt-1">
                      {Math.round(selectedPolicy.successRate * 100)}%
                    </p>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-3">
                <button className="flex-1 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium transition-colors">
                  Save Changes
                </button>
                <button className="flex-1 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg font-medium border border-zinc-700 transition-colors flex items-center justify-center gap-2">
                  <Copy className="w-4 h-4" />
                  Clone Policy
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
