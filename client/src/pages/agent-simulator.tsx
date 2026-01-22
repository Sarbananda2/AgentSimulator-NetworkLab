import { useState, useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { 
  Server, 
  Settings, 
  Heart, 
  Monitor, 
  Plus, 
  Trash2, 
  RefreshCw, 
  Send, 
  Activity,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  Network,
  Cpu,
  HardDrive,
  Wifi,
  Plug,
  AlertTriangle,
  ShieldAlert,
  WifiOff
} from "lucide-react";
import type { AgentStatus, Device, ApiLogEntry } from "@/lib/types";

type ConnectionStatus = 'untested' | 'testing' | 'connected' | 'error';

interface ApiError {
  type: 'network' | 'timeout' | 'auth' | 'server' | 'parse' | 'unknown';
  message: string;
  statusCode?: number;
  details?: string;
}

interface DiagnosticResult {
  browserTest: {
    success: boolean;
    error?: string;
    errorType?: string;
    duration?: number;
  };
  serverTest: {
    success: boolean;
    statusCode?: number;
    statusText?: string;
    error?: string;
    errorType?: string;
    duration?: number;
    responseBody?: any;
  };
  diagnosis: {
    issue: 'cors' | 'auth' | 'network' | 'not_found' | 'server_error' | 'timeout' | 'ssl' | 'dns' | 'success' | 'unknown';
    title: string;
    description: string;
    recommendation: string;
  };
}

function parseApiError(error: unknown, response?: Response): ApiError {
  if (error instanceof TypeError) {
    return {
      type: 'network',
      message: 'Cannot connect to server',
      details: 'Possible causes: server offline, incorrect URL, CORS not configured on the server, or network issue. If connecting to an external API, ensure it has CORS headers enabled.',
    };
  }
  
  if (error instanceof DOMException && error.name === 'AbortError') {
    return {
      type: 'timeout',
      message: 'Request timed out',
      details: 'The server took too long to respond. Try again or check if the server is responding.',
    };
  }
  
  if (response) {
    const statusCode = response.status;
    
    if (statusCode === 401 || statusCode === 403) {
      return {
        type: 'auth',
        message: 'Authentication failed',
        statusCode,
        details: statusCode === 401 
          ? 'The API token is invalid or expired.' 
          : 'Access denied. The token may not have permission for this operation.',
      };
    }
    
    if (statusCode >= 500) {
      return {
        type: 'server',
        message: `Server error (${statusCode})`,
        statusCode,
        details: 'The server encountered an error. This is not a problem with your configuration.',
      };
    }
    
    if (statusCode === 404) {
      return {
        type: 'network',
        message: 'Endpoint not found (404)',
        statusCode,
        details: 'The API endpoint does not exist. Check if the server URL is correct.',
      };
    }
    
    return {
      type: 'unknown',
      message: `Request failed (${statusCode})`,
      statusCode,
      details: error instanceof Error ? error.message : 'Unknown error occurred.',
    };
  }
  
  if (error instanceof SyntaxError) {
    return {
      type: 'parse',
      message: 'Invalid response format',
      details: 'The server returned a response that could not be parsed. It may not be a valid API endpoint.',
    };
  }
  
  return {
    type: 'unknown',
    message: error instanceof Error ? error.message : 'Unknown error',
    details: 'An unexpected error occurred.',
  };
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number = 10000): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function safeParseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { rawResponse: text.substring(0, 500) };
  }
}

const apiConfigSchema = z.object({
  serverUrl: z.string().min(1, "Server URL is required").url("Must be a valid URL"),
  apiToken: z.string().min(1, "API token is required"),
});

const agentIdentitySchema = z.object({
  hostname: z.string().min(1, "Hostname is required"),
  macAddress: z.string().min(1, "MAC address is required"),
  ipAddress: z.string().min(1, "IP address is required"),
});

const deviceSchema = z.object({
  name: z.string().min(1, "Device name is required"),
  type: z.string().min(1, "Device type is required"),
  manufacturer: z.string(),
  model: z.string(),
  serialNumber: z.string(),
});

type ApiConfigFormData = z.infer<typeof apiConfigSchema>;
type AgentIdentityFormData = z.infer<typeof agentIdentitySchema>;
type DeviceFormData = z.infer<typeof deviceSchema>;

function generateId(): string {
  return Math.random().toString(36).substring(2, 15);
}

function generateMacAddress(): string {
  const hex = () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  return `${hex()}:${hex()}:${hex()}:${hex()}:${hex()}:${hex()}`.toUpperCase();
}

function generateIpAddress(): string {
  return `192.168.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 254) + 1}`;
}

const deviceTypes = [
  { value: 'router', label: 'Router', icon: Wifi },
  { value: 'switch', label: 'Switch', icon: Network },
  { value: 'server', label: 'Server', icon: Server },
  { value: 'workstation', label: 'Workstation', icon: Monitor },
  { value: 'storage', label: 'Storage', icon: HardDrive },
  { value: 'other', label: 'Other', icon: Cpu },
];

export default function AgentSimulator() {
  const { toast } = useToast();
  
  const apiConfigForm = useForm<ApiConfigFormData>({
    resolver: zodResolver(apiConfigSchema),
    defaultValues: {
      serverUrl: '',
      apiToken: '',
    },
  });
  
  const agentIdentityForm = useForm<AgentIdentityFormData>({
    resolver: zodResolver(agentIdentitySchema),
    defaultValues: {
      hostname: 'agent-simulator-01',
      macAddress: generateMacAddress(),
      ipAddress: generateIpAddress(),
    },
  });
  
  const deviceForm = useForm<DeviceFormData>({
    resolver: zodResolver(deviceSchema),
    defaultValues: {
      name: '',
      type: 'router',
      manufacturer: '',
      model: '',
      serialNumber: '',
    },
  });
  
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('idle');
  const [devices, setDevices] = useState<Device[]>([]);
  const [apiLogs, setApiLogs] = useState<ApiLogEntry[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('untested');
  const [lastConnectionError, setLastConnectionError] = useState<ApiError | null>(null);
  const [diagnosticResult, setDiagnosticResult] = useState<DiagnosticResult | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  
  const addLog = useCallback((entry: Omit<ApiLogEntry, 'id' | 'timestamp'>) => {
    setApiLogs(prev => [{
      ...entry,
      id: generateId(),
      timestamp: new Date(),
    }, ...prev].slice(0, 50));
  }, []);
  
  const apiConfig = apiConfigForm.watch();
  const agentIdentity = agentIdentityForm.watch();
  const isConfigured = apiConfig.serverUrl && apiConfig.apiToken;
  
  const testConnectionMutation = useMutation({
    mutationFn: async () => {
      const startTime = Date.now();
      setConnectionStatus('testing');
      setLastConnectionError(null);
      
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'pending',
        message: 'Testing connection...',
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout(`${apiConfig.serverUrl}/api/agent/heartbeat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiConfig.apiToken}`,
          },
          body: JSON.stringify({
            hostname: 'connection-test',
            mac_address: '00:00:00:00:00:00',
            ip_address: '0.0.0.0',
            timestamp: new Date().toISOString(),
            test_mode: true,
          }),
        });
      } catch (error) {
        const apiError = parseApiError(error);
        throw apiError;
      }
      
      const duration = Date.now() - startTime;
      
      if (!response.ok) {
        const data = await safeParseJson(response);
        const apiError = parseApiError(new Error((data as any)?.message || `HTTP ${response.status}`), response);
        throw { ...apiError, duration, statusCode: response.status };
      }
      
      return { response, duration };
    },
    onSuccess: ({ response, duration }) => {
      setConnectionStatus('connected');
      setLastConnectionError(null);
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'success',
        statusCode: response.status,
        message: 'Connection successful - server reachable and token valid',
        duration,
      });
      toast({
        title: "Connection Successful",
        description: "The server is reachable and your token is valid.",
      });
    },
    onError: (error: ApiError & { duration?: number; statusCode?: number }) => {
      setConnectionStatus('error');
      setLastConnectionError(error);
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'error',
        statusCode: error.statusCode,
        message: `${error.message}${error.details ? ` - ${error.details}` : ''}`,
        duration: error.duration,
      });
      toast({
        title: error.message,
        description: error.details || "Connection test failed.",
        variant: "destructive",
      });
    },
  });
  
  const heartbeatMutation = useMutation({
    mutationFn: async () => {
      const startTime = Date.now();
      
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'pending',
        message: 'Sending heartbeat...',
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout(`${apiConfig.serverUrl}/api/agent/heartbeat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiConfig.apiToken}`,
          },
          body: JSON.stringify({
            hostname: agentIdentity.hostname,
            mac_address: agentIdentity.macAddress,
            ip_address: agentIdentity.ipAddress,
            timestamp: new Date().toISOString(),
          }),
        });
      } catch (error) {
        const apiError = parseApiError(error);
        throw apiError;
      }
      
      const duration = Date.now() - startTime;
      const data = await safeParseJson(response);
      
      if (!response.ok) {
        const apiError = parseApiError(new Error((data as any)?.message || `HTTP ${response.status}`), response);
        throw { ...apiError, duration, statusCode: response.status };
      }
      
      return { response, data, duration };
    },
    onSuccess: ({ response, data, duration }) => {
      const newStatus = (data as any)?.status || 'ok';
      setAgentStatus(newStatus);
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'success',
        statusCode: response.status,
        message: `Status: ${newStatus}`,
        duration,
      });
      toast({
        title: "Heartbeat Sent",
        description: `Agent status: ${newStatus}`,
      });
    },
    onError: (error: ApiError & { duration?: number; statusCode?: number }) => {
      setAgentStatus('error');
      addLog({
        method: 'POST',
        endpoint: '/api/agent/heartbeat',
        status: 'error',
        statusCode: error.statusCode,
        message: `${error.message}${error.details ? ` - ${error.details}` : ''}`,
        duration: error.duration,
      });
      toast({
        title: error.message,
        description: error.details || "Heartbeat failed.",
        variant: "destructive",
      });
    },
  });
  
  const syncDevicesMutation = useMutation({
    mutationFn: async () => {
      const startTime = Date.now();
      
      addLog({
        method: 'POST',
        endpoint: '/api/agent/devices',
        status: 'pending',
        message: `Syncing ${devices.length} device(s)...`,
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout(`${apiConfig.serverUrl}/api/agent/devices`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiConfig.apiToken}`,
          },
          body: JSON.stringify({
            hostname: agentIdentity.hostname,
            mac_address: agentIdentity.macAddress,
            devices: devices.map(d => ({
              name: d.name,
              type: d.type,
              manufacturer: d.manufacturer,
              model: d.model,
              serial_number: d.serialNumber,
            })),
          }),
        });
      } catch (error) {
        const apiError = parseApiError(error);
        throw apiError;
      }
      
      const duration = Date.now() - startTime;
      const data = await safeParseJson(response);
      
      if (!response.ok) {
        const apiError = parseApiError(new Error((data as any)?.message || `HTTP ${response.status}`), response);
        throw { ...apiError, duration, statusCode: response.status };
      }
      
      return { response, data, duration };
    },
    onSuccess: ({ response, duration }) => {
      addLog({
        method: 'POST',
        endpoint: '/api/agent/devices',
        status: 'success',
        statusCode: response.status,
        message: `Synced ${devices.length} device(s)`,
        duration,
      });
      toast({
        title: "Devices Synced",
        description: `Successfully synced ${devices.length} device(s).`,
      });
    },
    onError: (error: ApiError & { duration?: number; statusCode?: number }) => {
      addLog({
        method: 'POST',
        endpoint: '/api/agent/devices',
        status: 'error',
        statusCode: error.statusCode,
        message: `${error.message}${error.details ? ` - ${error.details}` : ''}`,
        duration: error.duration,
      });
      toast({
        title: error.message,
        description: error.details || "Sync failed.",
        variant: "destructive",
      });
    },
  });
  
  const testConnection = async () => {
    const isValid = await apiConfigForm.trigger();
    
    if (!isValid) {
      toast({
        title: "Validation Error",
        description: "Please fix the form errors before testing connection.",
        variant: "destructive",
      });
      return;
    }
    
    if (!apiConfig.serverUrl || !apiConfig.apiToken) {
      toast({
        title: "Configuration Required",
        description: "Please enter both server URL and API token first.",
        variant: "destructive",
      });
      return;
    }
    
    testConnectionMutation.mutate();
  };

  const runDiagnostics = async () => {
    const isValid = await apiConfigForm.trigger();
    
    if (!isValid || !apiConfig.serverUrl || !apiConfig.apiToken) {
      toast({
        title: "Configuration Required",
        description: "Please enter valid server URL and API token first.",
        variant: "destructive",
      });
      return;
    }

    setIsDiagnosing(true);
    setDiagnosticResult(null);

    addLog({
      method: 'POST',
      endpoint: '/api/agent/heartbeat',
      status: 'pending',
      message: 'Running diagnostics (browser test)...',
    });

    let browserResult: DiagnosticResult['browserTest'] = { success: false };
    const browserStartTime = Date.now();
    
    try {
      const response = await fetchWithTimeout(`${apiConfig.serverUrl}/api/agent/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiConfig.apiToken}`,
        },
        body: JSON.stringify({
          hostname: 'diagnostic-test',
          mac_address: '00:00:00:00:00:00',
          ip_address: '0.0.0.0',
          test_mode: true,
        }),
      });
      
      browserResult = {
        success: response.ok,
        errorType: response.ok ? undefined : (response.status === 401 || response.status === 403 ? 'auth' : 'http'),
        duration: Date.now() - browserStartTime,
      };
      
      if (!response.ok) {
        browserResult.error = `HTTP ${response.status}`;
      }
    } catch (error: any) {
      browserResult = {
        success: false,
        error: error.message || 'Network error',
        errorType: error.name === 'AbortError' ? 'timeout' : 'network',
        duration: Date.now() - browserStartTime,
      };
    }

    addLog({
      method: 'POST',
      endpoint: '/api/agent/heartbeat',
      status: browserResult.success ? 'success' : 'error',
      message: `Browser test: ${browserResult.success ? 'Success' : browserResult.error || 'Failed'}`,
      duration: browserResult.duration,
    });

    addLog({
      method: 'POST',
      endpoint: '/api/proxy/test-connection',
      status: 'pending',
      message: 'Running diagnostics (server proxy test)...',
    });

    let serverResult: DiagnosticResult['serverTest'] = { success: false };
    
    try {
      const response = await fetch('/api/proxy/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: apiConfig.serverUrl,
          apiToken: apiConfig.apiToken,
        }),
      });
      
      const contentType = response.headers.get('content-type');
      if (contentType?.includes('application/json')) {
        const data = await response.json();
        serverResult = data;
      } else {
        const text = await response.text();
        serverResult = {
          success: false,
          error: `Unexpected response: ${text.substring(0, 100)}`,
          errorType: 'internal',
        };
      }
    } catch (error: any) {
      serverResult = {
        success: false,
        error: error.message || 'Proxy request failed',
        errorType: 'internal',
      };
    }

    addLog({
      method: 'POST',
      endpoint: '/api/proxy/test-connection',
      status: serverResult.success ? 'success' : 'error',
      statusCode: serverResult.statusCode,
      message: serverResult.success 
        ? `Server proxy test: Success (${serverResult.statusCode})` 
        : `Server proxy test: ${serverResult.error || `HTTP ${serverResult.statusCode}`}`,
      duration: serverResult.duration,
    });

    const diagnosis = analyzeDiagnosis(browserResult, serverResult);

    setDiagnosticResult({ browserTest: browserResult, serverTest: serverResult, diagnosis });
    setIsDiagnosing(false);

    addLog({
      method: 'INFO',
      endpoint: 'diagnostics',
      status: diagnosis.issue === 'success' ? 'success' : 'error',
      message: `Diagnosis: ${diagnosis.title}`,
    });
  };

  function analyzeDiagnosis(
    browser: DiagnosticResult['browserTest'], 
    server: DiagnosticResult['serverTest']
  ): DiagnosticResult['diagnosis'] {
    if (browser.success && server.success) {
      return {
        issue: 'success',
        title: 'Connection Successful',
        description: 'Both browser and server tests passed. Your configuration is correct.',
        recommendation: 'You can now use all features of the Agent Simulator.',
      };
    }

    if (!browser.success && server.success) {
      return {
        issue: 'cors',
        title: 'CORS Issue Detected',
        description: 'The server is reachable and responded successfully, but the browser blocked the request due to CORS (Cross-Origin Resource Sharing) policy.',
        recommendation: 'Configure your API server to include CORS headers: Access-Control-Allow-Origin, Access-Control-Allow-Headers, and Access-Control-Allow-Methods.',
      };
    }

    if (server.errorType === 'auth') {
      return {
        issue: 'auth',
        title: 'Authentication Failed',
        description: `The server returned ${server.statusCode} - your API token is invalid or expired.`,
        recommendation: 'Check that your API token is correct and has not expired. Generate a new token if needed.',
      };
    }

    if (server.errorType === 'not_found') {
      return {
        issue: 'not_found',
        title: 'Endpoint Not Found',
        description: 'The server returned 404 - the API endpoint does not exist at this URL.',
        recommendation: 'Verify the server URL is correct. The API should have a /api/agent/heartbeat endpoint.',
      };
    }

    if (server.errorType === 'dns') {
      return {
        issue: 'dns',
        title: 'DNS Resolution Failed',
        description: 'Could not resolve the server hostname. The domain name may be incorrect or not exist.',
        recommendation: 'Check that the server URL domain is spelled correctly and the server exists.',
      };
    }

    if (server.errorType === 'connection_refused') {
      return {
        issue: 'network',
        title: 'Connection Refused',
        description: 'The server actively refused the connection. It may be offline or not listening on the expected port.',
        recommendation: 'Verify the server is running and accepting connections on the specified port.',
      };
    }

    if (server.errorType === 'ssl') {
      return {
        issue: 'ssl',
        title: 'SSL/TLS Error',
        description: 'There was a certificate or SSL handshake error connecting to the server.',
        recommendation: 'Ensure the server has a valid SSL certificate, or try using http:// instead of https://.',
      };
    }

    if (server.errorType === 'timeout') {
      return {
        issue: 'timeout',
        title: 'Request Timeout',
        description: 'The server took too long to respond (over 10 seconds).',
        recommendation: 'The server may be overloaded or unreachable. Try again later or check the server status.',
      };
    }

    if (server.errorType === 'server_error') {
      return {
        issue: 'server_error',
        title: 'Server Error',
        description: `The server returned an error (${server.statusCode}). This is a problem on the server side.`,
        recommendation: 'Check the server logs for more details. This is not a configuration issue on your side.',
      };
    }

    if (server.errorType === 'client_error') {
      return {
        issue: 'unknown',
        title: `Client Error (${server.statusCode})`,
        description: `The server returned a ${server.statusCode} error. This may indicate a problem with the request format.`,
        recommendation: 'Check that the API endpoint accepts the expected request format.',
      };
    }

    if (server.errorType === 'network') {
      return {
        issue: 'network',
        title: 'Network Error',
        description: server.error || 'Could not establish a connection to the server.',
        recommendation: 'Check the server URL is correct and the server is running and accessible.',
      };
    }

    return {
      issue: 'unknown',
      title: 'Connection Failed',
      description: server.error || browser.error || 'An unknown error occurred.',
      recommendation: 'Check the server URL and ensure the server is running.',
    };
  }
  
  const sendHeartbeat = () => {
    if (!isConfigured) {
      toast({
        title: "Configuration Required",
        description: "Please configure the API token and server URL first.",
        variant: "destructive",
      });
      return;
    }
    heartbeatMutation.mutate();
  };
  
  const syncDevices = () => {
    if (!isConfigured) {
      toast({
        title: "Configuration Required",
        description: "Please configure the API token and server URL first.",
        variant: "destructive",
      });
      return;
    }
    
    if (devices.length === 0) {
      toast({
        title: "No Devices",
        description: "Add at least one device to sync.",
        variant: "destructive",
      });
      return;
    }
    
    syncDevicesMutation.mutate();
  };
  
  const addDevice = (data: DeviceFormData) => {
    setDevices(prev => [...prev, { ...data, id: generateId() }]);
    deviceForm.reset({
      name: '',
      type: 'router',
      manufacturer: '',
      model: '',
      serialNumber: '',
    });
    toast({
      title: "Device Added",
      description: `Added ${data.name} to the device list.`,
    });
  };
  
  const removeDevice = (id: string) => {
    setDevices(prev => prev.filter(d => d.id !== id));
  };
  
  const regenerateIdentity = () => {
    agentIdentityForm.reset({
      hostname: `agent-simulator-${Math.floor(Math.random() * 100).toString().padStart(2, '0')}`,
      macAddress: generateMacAddress(),
      ipAddress: generateIpAddress(),
    });
    setAgentStatus('idle');
    toast({
      title: "Identity Regenerated",
      description: "New agent identity has been generated.",
    });
  };
  
  const getStatusBadge = (status: AgentStatus, prefix: string = 'status') => {
    switch (status) {
      case 'idle':
        return <Badge variant="secondary" className="gap-1" data-testid={`${prefix}-badge-idle`}><Clock className="h-3 w-3" /> Idle</Badge>;
      case 'pending':
        return <Badge className="gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25" data-testid={`${prefix}-badge-pending`}><Loader2 className="h-3 w-3 animate-spin" /> Pending</Badge>;
      case 'approved':
        return <Badge className="gap-1 bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25" data-testid={`${prefix}-badge-approved`}><CheckCircle2 className="h-3 w-3" /> Approved</Badge>;
      case 'ok':
        return <Badge className="gap-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25" data-testid={`${prefix}-badge-ok`}><CheckCircle2 className="h-3 w-3" /> OK</Badge>;
      case 'error':
        return <Badge variant="destructive" className="gap-1" data-testid={`${prefix}-badge-error`}><XCircle className="h-3 w-3" /> Error</Badge>;
    }
  };
  
  const getLogStatusIcon = (status: ApiLogEntry['status']) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
      case 'error':
        return <XCircle className="h-4 w-4 text-red-500" />;
      case 'pending':
        return <Loader2 className="h-4 w-4 text-amber-500 animate-spin" />;
    }
  };
  
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-md bg-primary/10">
                <Activity className="h-6 w-6 text-primary" />
              </div>
              <div>
                <h1 className="text-xl font-semibold" data-testid="text-app-title">Agent Simulator</h1>
                <p className="text-sm text-muted-foreground" data-testid="text-app-subtitle">NetworkCloud API Testing Tool</p>
              </div>
            </div>
            <div className="flex items-center gap-3" data-testid="status-container">
              {getStatusBadge(agentStatus, 'header-status')}
            </div>
          </div>
        </div>
      </div>
      
      <div className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Settings className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-lg">API Configuration</CardTitle>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={testConnection}
                    disabled={testConnectionMutation.isPending || !apiConfig.serverUrl || !apiConfig.apiToken}
                    data-testid="button-test-connection"
                  >
                    {testConnectionMutation.isPending ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Plug className="h-4 w-4 mr-2" />
                    )}
                    Test Connection
                  </Button>
                </div>
                <CardDescription>Configure the NetworkCloud API connection. Note: The target server must have CORS enabled for cross-origin requests to work.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Form {...apiConfigForm}>
                  <form className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField
                      control={apiConfigForm.control}
                      name="serverUrl"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Server URL</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              data-testid="input-server-url"
                              placeholder="https://api.networkcloud.example.com"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={apiConfigForm.control}
                      name="apiToken"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>API Token</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              data-testid="input-api-token"
                              type="password"
                              placeholder="Enter your API token"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </form>
                </Form>
                
                {connectionStatus !== 'untested' && (
                  <div 
                    className={`p-3 rounded-md border ${
                      connectionStatus === 'connected' 
                        ? 'bg-emerald-500/10 border-emerald-500/30' 
                        : connectionStatus === 'error'
                        ? 'bg-red-500/10 border-red-500/30'
                        : 'bg-muted border-border'
                    }`}
                    data-testid="connection-status-panel"
                  >
                    <div className="flex items-start gap-3">
                      {connectionStatus === 'testing' && (
                        <>
                          <Loader2 className="h-5 w-5 text-muted-foreground animate-spin shrink-0 mt-0.5" />
                          <div>
                            <p className="font-medium text-sm">Testing connection...</p>
                            <p className="text-xs text-muted-foreground">Checking server availability and token validity</p>
                          </div>
                        </>
                      )}
                      {connectionStatus === 'connected' && (
                        <>
                          <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-medium text-sm text-emerald-700 dark:text-emerald-400" data-testid="text-connection-success">Connection Successful</p>
                            <p className="text-xs text-emerald-600/80 dark:text-emerald-400/80">Server is reachable and API token is valid</p>
                          </div>
                        </>
                      )}
                      {connectionStatus === 'error' && lastConnectionError && (
                        <>
                          {lastConnectionError.type === 'auth' ? (
                            <ShieldAlert className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                          ) : lastConnectionError.type === 'network' ? (
                            <WifiOff className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                          ) : lastConnectionError.type === 'timeout' ? (
                            <Clock className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                          )}
                          <div className="flex-1">
                            <p className="font-medium text-sm text-red-700 dark:text-red-400" data-testid="text-connection-error">
                              {lastConnectionError.message}
                              {lastConnectionError.statusCode && ` (${lastConnectionError.statusCode})`}
                            </p>
                            {lastConnectionError.details && (
                              <p className="text-xs text-red-600/80 dark:text-red-400/80 mt-0.5" data-testid="text-connection-error-details">
                                {lastConnectionError.details}
                              </p>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={runDiagnostics}
                              disabled={isDiagnosing}
                              className="mt-2"
                              data-testid="button-run-diagnostics"
                            >
                              {isDiagnosing ? (
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              ) : (
                                <Activity className="h-4 w-4 mr-2" />
                              )}
                              Run Diagnostics
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
                
                {isDiagnosing && (
                  <div className="p-4 rounded-md border bg-muted" data-testid="diagnostics-running-panel">
                    <div className="flex items-center gap-3">
                      <Loader2 className="h-5 w-5 animate-spin text-primary" />
                      <div>
                        <p className="font-medium text-sm">Running Diagnostics...</p>
                        <p className="text-xs text-muted-foreground">Testing both browser and server connections to identify the issue</p>
                      </div>
                    </div>
                  </div>
                )}
                
                {diagnosticResult && !isDiagnosing && (
                  <div className="space-y-3" data-testid="diagnostics-result-panel">
                    <div className={`p-4 rounded-md border ${
                      diagnosticResult.diagnosis.issue === 'success' 
                        ? 'bg-emerald-500/10 border-emerald-500/30' 
                        : 'bg-amber-500/10 border-amber-500/30'
                    }`}>
                      <div className="flex items-start gap-3">
                        {diagnosticResult.diagnosis.issue === 'success' ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                        ) : diagnosticResult.diagnosis.issue === 'cors' ? (
                          <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                        ) : diagnosticResult.diagnosis.issue === 'auth' ? (
                          <ShieldAlert className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1">
                          <p className={`font-medium text-sm ${
                            diagnosticResult.diagnosis.issue === 'success' 
                              ? 'text-emerald-700 dark:text-emerald-400' 
                              : 'text-amber-700 dark:text-amber-400'
                          }`} data-testid="text-diagnosis-title">
                            {diagnosticResult.diagnosis.title}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1" data-testid="text-diagnosis-description">
                            {diagnosticResult.diagnosis.description}
                          </p>
                          <p className={`text-xs mt-2 font-medium ${
                            diagnosticResult.diagnosis.issue === 'success' 
                              ? 'text-emerald-600 dark:text-emerald-400' 
                              : 'text-amber-600 dark:text-amber-400'
                          }`} data-testid="text-diagnosis-recommendation">
                            {diagnosticResult.diagnosis.recommendation}
                          </p>
                        </div>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className={`p-3 rounded-md border ${
                        diagnosticResult.browserTest.success 
                          ? 'bg-emerald-500/5 border-emerald-500/20' 
                          : 'bg-red-500/5 border-red-500/20'
                      }`}>
                        <div className="flex items-center gap-2 mb-1">
                          {diagnosticResult.browserTest.success ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <XCircle className="h-4 w-4 text-red-500" />
                          )}
                          <span className="text-xs font-medium">Browser Test</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {diagnosticResult.browserTest.success 
                            ? `Success (${diagnosticResult.browserTest.duration}ms)` 
                            : diagnosticResult.browserTest.error || 'Failed'}
                        </p>
                      </div>
                      
                      <div className={`p-3 rounded-md border ${
                        diagnosticResult.serverTest.success 
                          ? 'bg-emerald-500/5 border-emerald-500/20' 
                          : 'bg-red-500/5 border-red-500/20'
                      }`}>
                        <div className="flex items-center gap-2 mb-1">
                          {diagnosticResult.serverTest.success ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <XCircle className="h-4 w-4 text-red-500" />
                          )}
                          <span className="text-xs font-medium">Server Proxy Test</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {diagnosticResult.serverTest.success 
                            ? `Success - ${diagnosticResult.serverTest.statusCode} (${diagnosticResult.serverTest.duration}ms)` 
                            : diagnosticResult.serverTest.error || `HTTP ${diagnosticResult.serverTest.statusCode}`}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Server className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-lg">Agent Identity</CardTitle>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={regenerateIdentity}
                    data-testid="button-regenerate-identity"
                  >
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Regenerate
                  </Button>
                </div>
                <CardDescription>Configure the fake agent identity for testing</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Form {...agentIdentityForm}>
                  <form className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <FormField
                      control={agentIdentityForm.control}
                      name="hostname"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Hostname</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              data-testid="input-hostname"
                              placeholder="agent-001"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={agentIdentityForm.control}
                      name="macAddress"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>MAC Address</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              data-testid="input-mac-address"
                              placeholder="00:00:00:00:00:00"
                              className="font-mono text-sm"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={agentIdentityForm.control}
                      name="ipAddress"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>IP Address</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              data-testid="input-ip-address"
                              placeholder="192.168.1.100"
                              className="font-mono text-sm"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </form>
                </Form>
                
                <Separator />
                
                <div className="flex items-center gap-3 flex-wrap">
                  <Button
                    onClick={sendHeartbeat}
                    disabled={heartbeatMutation.isPending}
                    data-testid="button-send-heartbeat"
                  >
                    {heartbeatMutation.isPending ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Heart className="h-4 w-4 mr-2" />
                    )}
                    Send Heartbeat
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Agent Status: {getStatusBadge(agentStatus, 'agent-status')}
                  </span>
                </div>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Monitor className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-lg">Device Management</CardTitle>
                  </div>
                  <Button
                    onClick={syncDevices}
                    disabled={syncDevicesMutation.isPending || devices.length === 0}
                    data-testid="button-sync-devices"
                  >
                    {syncDevicesMutation.isPending ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4 mr-2" />
                    )}
                    Sync Devices
                  </Button>
                </div>
                <CardDescription>Add fake devices and sync them to the server</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-muted/50 rounded-md">
                  <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground mb-4">
                    <Plus className="h-4 w-4" />
                    Add New Device
                  </div>
                  <Form {...deviceForm}>
                    <form onSubmit={deviceForm.handleSubmit(addDevice)} className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        <FormField
                          control={deviceForm.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Name</FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  data-testid="input-device-name"
                                  placeholder="Core Router 01"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={deviceForm.control}
                          name="type"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Type</FormLabel>
                              <Select value={field.value} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger data-testid="select-device-type">
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  {deviceTypes.map(type => (
                                    <SelectItem key={type.value} value={type.value}>
                                      <div className="flex items-center gap-2">
                                        <type.icon className="h-4 w-4" />
                                        {type.label}
                                      </div>
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={deviceForm.control}
                          name="manufacturer"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Manufacturer</FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  data-testid="input-device-manufacturer"
                                  placeholder="Cisco"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={deviceForm.control}
                          name="model"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Model</FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  data-testid="input-device-model"
                                  placeholder="ISR4431"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={deviceForm.control}
                          name="serialNumber"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Serial Number</FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  data-testid="input-device-serial"
                                  placeholder="FCW1234AB56"
                                  className="font-mono text-sm"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="flex items-end">
                          <Button
                            type="submit"
                            className="w-full"
                            data-testid="button-add-device"
                          >
                            <Plus className="h-4 w-4 mr-2" />
                            Add Device
                          </Button>
                        </div>
                      </div>
                    </form>
                  </Form>
                </div>
                
                {devices.length > 0 ? (
                  <div className="space-y-2">
                    {devices.map(device => {
                      const TypeIcon = deviceTypes.find(t => t.value === device.type)?.icon || Cpu;
                      return (
                        <div
                          key={device.id}
                          className="flex items-center justify-between gap-4 p-3 bg-card border rounded-md"
                          data-testid={`device-item-${device.id}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2 rounded-md bg-muted">
                              <TypeIcon className="h-4 w-4 text-muted-foreground" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-medium truncate" data-testid={`text-device-name-${device.id}`}>{device.name}</div>
                              <div className="text-xs text-muted-foreground truncate" data-testid={`text-device-details-${device.id}`}>
                                {device.manufacturer} {device.model} {device.serialNumber && `• ${device.serialNumber}`}
                              </div>
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => removeDevice(device.id)}
                            data-testid={`button-remove-device-${device.id}`}
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground" data-testid="empty-devices-state">
                    <Monitor className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">No devices added yet</p>
                    <p className="text-xs">Add a device using the form above</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
          
          <div className="space-y-6">
            <Card className="h-fit">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-muted-foreground" />
                  <CardTitle className="text-lg">API Activity Log</CardTitle>
                </div>
                <CardDescription>Recent API requests</CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[500px]">
                  {apiLogs.length > 0 ? (
                    <div className="space-y-3">
                      {apiLogs.map(log => (
                        <div
                          key={log.id}
                          className="p-3 bg-muted/50 rounded-md space-y-2"
                          data-testid={`log-entry-${log.id}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {getLogStatusIcon(log.status)}
                              <Badge variant="outline" className="font-mono text-xs" data-testid={`log-method-${log.id}`}>
                                {log.method}
                              </Badge>
                            </div>
                            {log.statusCode && (
                              <Badge
                                variant="outline"
                                className={log.statusCode >= 400 ? 'text-red-500 border-red-500/30' : 'text-emerald-500 border-emerald-500/30'}
                                data-testid={`log-status-code-${log.id}`}
                              >
                                {log.statusCode}
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground truncate" data-testid={`log-endpoint-${log.id}`}>
                            {log.endpoint}
                          </div>
                          {log.message && (
                            <div className="text-xs text-muted-foreground" data-testid={`log-message-${log.id}`}>
                              {log.message}
                            </div>
                          )}
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span data-testid={`log-timestamp-${log.id}`}>{log.timestamp.toLocaleTimeString()}</span>
                            {log.duration && <span data-testid={`log-duration-${log.id}`}>{log.duration}ms</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-12 text-muted-foreground" data-testid="empty-logs-state">
                      <Activity className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      <p className="text-sm">No activity yet</p>
                      <p className="text-xs">Send a request to see the log</p>
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
