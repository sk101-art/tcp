export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  timestamp: string;
  phases?: AIPhase[];
  attachments?: { name: string; type: string; size?: string }[];
}

export interface AIPhase {
  id: string;
  title: string;
  description: string;
  duration: string;
  status: 'completed' | 'running' | 'pending';
  details?: string[];
}

export interface TopologyNode {
  id: string;
  name: string;
  type: 'gateway' | 'service' | 'database' | 'cache' | 'queue';
  status: 'healthy' | 'warning' | 'critical';
  cpu: number;
  memory: number;
  latency: string;
  requestsPerSec: number;
  errorRate: string;
  region: string;
  uptime: string;
  x: number;
  y: number;
}

export interface AlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  service: string;
  timestamp: string;
  status: 'active' | 'acknowledged' | 'resolved';
  description: string;
}

export interface MetricDataPoint {
  time: string;
  cpu: number;
  memory: number;
  latency: number;
  network: number;
}
