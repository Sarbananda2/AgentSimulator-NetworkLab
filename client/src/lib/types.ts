export interface ApiConfig {
  serverUrl: string;
  apiToken: string;
}

export interface AgentIdentity {
  hostname: string;
  macAddress: string;
  ipAddress: string;
}

export type AgentStatus = 'idle' | 'pending' | 'approved' | 'ok' | 'error';

export interface HeartbeatResponse {
  status: 'pending' | 'approved' | 'ok';
  message?: string;
}

export interface Device {
  id: string;
  name: string;
  type: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
}

export interface ApiLogEntry {
  id: string;
  timestamp: Date;
  method: string;
  endpoint: string;
  status: 'success' | 'error' | 'pending';
  statusCode?: number;
  message?: string;
  duration?: number;
  responseBody?: unknown;
}
