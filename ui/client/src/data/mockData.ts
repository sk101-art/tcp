import { ChatMessage, TopologyNode, AlertItem, MetricDataPoint } from '../types';

export const initialChatHistory = [
  { id: 'h1', title: 'Kubernetes Memory Leak in us-east-1', date: 'Recent' },
  { id: 'h2', title: 'PostgreSQL Connection Pool Exhaustion', date: 'Recent' },
  { id: 'h3', title: 'Redis Cache Eviction Spike Analysis', date: 'Previous 7 Days' },
  { id: 'h4', title: 'API Gateway 504 Gateway Timeout RCA', date: 'Previous 7 Days' },
];

export const initialMessages: ChatMessage[] = [
  {
    id: 'm1',
    sender: 'user',
    content: 'We are seeing intermittent 504 Gateway Timeout errors on api-gateway-prod in us-east-1. Can you analyze the recent error logs and check node health?',
    timestamp: '10:42 AM',
    attachments: [{ name: 'gateway_error_stack_trace.log', type: 'log', size: '245 KB' }]
  },
  {
    id: 'm2',
    sender: 'ai',
    content: 'I have analyzed the `api-gateway-prod` telemetry stream and ingested your stack trace attachment. The 504 errors correlate directly with a downstream connection pool saturation in `auth-service-v2` and an upstream memory spike on `k8s-node-worker-04` (94% RAM utilization). \n\nI recommend executing an immediate auto-scale trigger for `auth-service` and draining connection pools on the primary ingress proxy.',
    timestamp: '10:43 AM',
    phases: [
      {
        id: 'p1',
        title: 'Telemetry & Log Ingestion',
        description: 'Parsed 142k log lines from Datadog & Prometheus metrics stream.',
        duration: '180ms',
        status: 'completed',
        details: ['Matched timestamp range 10:35 - 10:42 UTC', 'Extracted 34 distinct 504 gateway timeout signatures']
      },
      {
        id: 'p2',
        title: 'Topology Dependency Graph Traversal',
        description: 'Traversed inbound ingress -> api-gateway -> auth-service -> redis cache.',
        duration: '240ms',
        status: 'completed',
        details: ['Identified bottleneck at auth-service connection pool (max 500/500)', 'Detected Redis latency surge to 42ms']
      },
      {
        id: 'p3',
        title: 'Root Cause Synthesis',
        description: 'Correlated k8s node memory pressure with connection thread starvation.',
        duration: '310ms',
        status: 'completed',
        details: ['Confidence score: 98.4%', 'Recommended remediation generated']
      }
    ]
  }
];

export const initialTopologyNodes: TopologyNode[] = [
  {
    id: 'node-1',
    name: 'Cloudflare Edge Gateway',
    type: 'gateway',
    status: 'healthy',
    cpu: 28,
    memory: 42,
    latency: '12ms',
    requestsPerSec: 14200,
    errorRate: '0.01%',
    region: 'global',
    uptime: '99.99%',
    x: 100,
    y: 200
  },
  {
    id: 'node-2',
    name: 'API Gateway Prod',
    type: 'gateway',
    status: 'warning',
    cpu: 78,
    memory: 84,
    latency: '85ms',
    requestsPerSec: 8900,
    errorRate: '1.4%',
    region: 'us-east-1',
    uptime: '99.85%',
    x: 350,
    y: 200
  },
  {
    id: 'node-3',
    name: 'Auth Service v2',
    type: 'service',
    status: 'critical',
    cpu: 96,
    memory: 94,
    latency: '340ms',
    requestsPerSec: 3200,
    errorRate: '8.2%',
    region: 'us-east-1',
    uptime: '97.20%',
    x: 600,
    y: 100
  },
  {
    id: 'node-4',
    name: 'Payment Service',
    type: 'service',
    status: 'healthy',
    cpu: 45,
    memory: 58,
    latency: '45ms',
    requestsPerSec: 1800,
    errorRate: '0.02%',
    region: 'us-east-1',
    uptime: '99.99%',
    x: 600,
    y: 300
  },
  {
    id: 'node-5',
    name: 'PostgreSQL Primary DB',
    type: 'database',
    status: 'warning',
    cpu: 82,
    memory: 89,
    latency: '24ms',
    requestsPerSec: 4500,
    errorRate: '0.4%',
    region: 'us-east-1',
    uptime: '99.91%',
    x: 880,
    y: 100
  },
  {
    id: 'node-6',
    name: 'Redis Cache Cluster',
    type: 'cache',
    status: 'healthy',
    cpu: 32,
    memory: 64,
    latency: '2ms',
    requestsPerSec: 22000,
    errorRate: '0.00%',
    region: 'us-east-1',
    uptime: '99.99%',
    x: 880,
    y: 300
  }
];

export const initialAlerts: AlertItem[] = [
  {
    id: 'alt-1',
    severity: 'critical',
    title: 'High Error Rate & Latency Spike on Auth Service',
    service: 'auth-service-v2',
    timestamp: '2 mins ago',
    status: 'active',
    description: 'HTTP 504 gateway timeouts exceeding 8% threshold due to connection pool exhaustion.'
  },
  {
    id: 'alt-2',
    severity: 'critical',
    title: 'Node Memory Exhaustion k8s-worker-04',
    service: 'api-gateway-prod',
    timestamp: '7 mins ago',
    status: 'active',
    description: 'RAM utilization reached 96%. Pod eviction imminent if unhandled.'
  },
  {
    id: 'alt-3',
    severity: 'warning',
    title: 'PostgreSQL Connection Pool 90% Capacity',
    service: 'postgresql-primary',
    timestamp: '18 mins ago',
    status: 'active',
    description: 'Active connections at 450/500 limit. Risk of thread starvation.'
  },
  {
    id: 'alt-4',
    severity: 'info',
    title: 'Auto-scaler triggered scale-out (replicas: 4 -> 8)',
    service: 'payment-service',
    timestamp: '42 mins ago',
    status: 'resolved',
    description: 'Traffic surge successfully absorbed by horizontal pod autoscaling.'
  }
];

export const initialMetrics: MetricDataPoint[] = [
  { time: '10:00', cpu: 42, memory: 55, latency: 25, network: 1.2 },
  { time: '10:05', cpu: 48, memory: 58, latency: 28, network: 1.5 },
  { time: '10:10', cpu: 52, memory: 62, latency: 32, network: 1.8 },
  { time: '10:15', cpu: 65, memory: 74, latency: 65, network: 2.6 },
  { time: '10:20', cpu: 82, memory: 86, latency: 140, network: 3.4 },
  { time: '10:25', cpu: 89, memory: 91, latency: 220, network: 4.1 },
  { time: '10:30', cpu: 94, memory: 95, latency: 340, network: 5.2 },
  { time: '10:35', cpu: 78, memory: 84, latency: 180, network: 3.8 },
  { time: '10:40', cpu: 72, memory: 80, latency: 95, network: 2.9 },
];

export const clusterMetrics = {
  cpu: 42,
  memory: 78,
  disk: 61,
  network: '2.4 MB/s'
};

export const containersList = [
  { name: 'container-A', status: 'Healthy', cpu: '32%', memory: '45%' },
  { name: 'container-B', status: 'Healthy', cpu: '18%', memory: '31%' },
  { name: 'container-C', status: 'Failed', cpu: '76%', memory: '91%' },
  { name: 'container-D', status: 'Healthy', cpu: '24%', memory: '40%' },
];

export const appPerformanceMetrics = {
  requestsPerSec: '1,240 req/s',
  errorRate: '0.84%',
  avgLatency: '34 ms',
  p99Latency: '297 ms'
};
