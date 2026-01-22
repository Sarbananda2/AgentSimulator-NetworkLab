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
  WifiOff,
  ChevronRight,
  ChevronLeft,
  User,
  Zap,
  Check,
  Copy,
  Shuffle
} from "lucide-react";
import type { AgentStatus, Device, ApiLogEntry } from "@/lib/types";

type ConnectionStatus = 'untested' | 'testing' | 'connected' | 'error';
type WizardStep = 1 | 2 | 3;

interface ApiError {
  type: 'network' | 'timeout' | 'auth' | 'server' | 'parse' | 'unknown';
  message: string;
  statusCode?: number;
  details?: string;
  responseBody?: unknown;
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

const steps = [
  { number: 1 as WizardStep, title: 'Connect', description: 'API Configuration', icon: Plug },
  { number: 2 as WizardStep, title: 'Identity', description: 'Agent Setup', icon: User },
  { number: 3 as WizardStep, title: 'Operate', description: 'Send Requests', icon: Zap },
];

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

const randomDeviceData: Record<string, { names: string[]; manufacturers: string[]; models: string[] }> = {
  router: {
    names: ['Core Router', 'Edge Router', 'Branch Router', 'WAN Router', 'Gateway Router', 'Distribution Router'],
    manufacturers: ['Cisco', 'Juniper', 'Arista', 'MikroTik', 'Ubiquiti'],
    models: ['ISR4431', 'ISR4351', 'ASR1001-X', 'MX204', 'CCR1036', 'EdgeRouter 12'],
  },
  switch: {
    names: ['Access Switch', 'Core Switch', 'Distribution Switch', 'ToR Switch', 'Aggregation Switch'],
    manufacturers: ['Cisco', 'Arista', 'HPE', 'Juniper', 'Dell'],
    models: ['Catalyst 9300', 'Nexus 9336C', '7050X3', 'EX4650', 'S5248F-ON'],
  },
  server: {
    names: ['Web Server', 'Database Server', 'App Server', 'File Server', 'Mail Server', 'API Server'],
    manufacturers: ['Dell', 'HPE', 'Lenovo', 'Supermicro', 'Cisco'],
    models: ['PowerEdge R750', 'ProLiant DL380', 'ThinkSystem SR650', 'UCS C220 M6', 'SYS-620P'],
  },
  workstation: {
    names: ['Dev Workstation', 'Design Station', 'Engineering PC', 'CAD Station', 'Analyst PC'],
    manufacturers: ['Dell', 'HP', 'Lenovo', 'Apple', 'ASUS'],
    models: ['Precision 7920', 'Z8 G5', 'ThinkStation P620', 'Mac Studio', 'ProArt Station'],
  },
  storage: {
    names: ['Primary NAS', 'Backup Storage', 'Archive Storage', 'SAN Array', 'Object Store'],
    manufacturers: ['NetApp', 'Dell EMC', 'Pure Storage', 'Synology', 'QNAP'],
    models: ['AFF A400', 'PowerStore 500', 'FlashArray//X', 'RS4021xs+', 'TS-h2490FU'],
  },
  other: {
    names: ['Network Device', 'IoT Gateway', 'Security Appliance', 'Load Balancer', 'Firewall'],
    manufacturers: ['Palo Alto', 'Fortinet', 'F5', 'Checkpoint', 'SonicWall'],
    models: ['PA-3260', 'FortiGate 200F', 'BIG-IP i5800', 'Quantum 6200', 'NSa 4700'],
  },
};

function generateRandomSerial(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const prefixes = ['FCW', 'SN', 'PN', 'HW', 'DEV'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  let serial = prefix;
  for (let i = 0; i < 8; i++) {
    serial += chars[Math.floor(Math.random() * chars.length)];
  }
  return serial;
}

function generateRandomDevice() {
  const types = Object.keys(randomDeviceData);
  const type = types[Math.floor(Math.random() * types.length)];
  const data = randomDeviceData[type];
  const name = data.names[Math.floor(Math.random() * data.names.length)];
  const manufacturer = data.manufacturers[Math.floor(Math.random() * data.manufacturers.length)];
  const model = data.models[Math.floor(Math.random() * data.models.length)];
  const number = String(Math.floor(Math.random() * 99) + 1).padStart(2, '0');
  
  return {
    name: `${name} ${number}`,
    type,
    manufacturer,
    model,
    serialNumber: generateRandomSerial(),
  };
}

function Stepper({ currentStep, onStepClick, connectionVerified }: { 
  currentStep: WizardStep; 
  onStepClick: (step: WizardStep) => void;
  connectionVerified: boolean;
}) {
  return (
    <div className="flex items-center justify-center gap-2 py-4" data-testid="wizard-stepper">
      {steps.map((step, index) => {
        const isActive = currentStep === step.number;
        const isCompleted = currentStep > step.number || (step.number === 1 && connectionVerified && currentStep > 1);
        const isClickable = step.number === 1 || (step.number === 2 && connectionVerified) || (step.number === 3 && connectionVerified);
        const StepIcon = step.icon;
        
        return (
          <div key={step.number} className="flex items-center">
            <button
              onClick={() => isClickable && onStepClick(step.number)}
              disabled={!isClickable}
              className={`flex items-center gap-3 px-4 py-2 rounded-lg transition-all ${
                isActive 
                  ? 'bg-primary text-primary-foreground' 
                  : isCompleted
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover-elevate cursor-pointer'
                  : isClickable
                  ? 'bg-muted text-muted-foreground hover-elevate cursor-pointer'
                  : 'bg-muted/50 text-muted-foreground/50 cursor-not-allowed'
              }`}
              data-testid={`step-${step.number}`}
            >
              <div className={`flex items-center justify-center w-8 h-8 rounded-full ${
                isActive 
                  ? 'bg-primary-foreground/20' 
                  : isCompleted 
                  ? 'bg-emerald-500/20' 
                  : 'bg-muted-foreground/10'
              }`}>
                {isCompleted ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <StepIcon className="w-4 h-4" />
                )}
              </div>
              <div className="text-left hidden sm:block">
                <div className="text-sm font-medium">{step.title}</div>
                <div className="text-xs opacity-70">{step.description}</div>
              </div>
            </button>
            {index < steps.length - 1 && (
              <ChevronRight className="w-5 h-5 mx-2 text-muted-foreground/50" />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function AgentSimulator() {
  const { toast } = useToast();
  
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  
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
  const [validationChecks, setValidationChecks] = useState<{
    serverReachable: 'pending' | 'success' | 'error' | null;
    authValid: 'pending' | 'success' | 'error' | null;
    apiResponding: 'pending' | 'success' | 'error' | null;
  }>({
    serverReachable: null,
    authValid: null,
    apiResponding: null,
  });
  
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
  const connectionVerified = connectionStatus === 'connected';
  
  const testConnectionMutation = useMutation({
    mutationFn: async () => {
      setConnectionStatus('testing');
      setLastConnectionError(null);
      setDiagnosticResult(null);
      setValidationChecks({
        serverReachable: 'pending',
        authValid: 'pending',
        apiResponding: 'pending',
      });
      
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/test-connection',
        status: 'pending',
        message: 'Testing connection via server proxy...',
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout('/api/proxy/test-connection', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            serverUrl: apiConfig.serverUrl,
            apiToken: apiConfig.apiToken,
          }),
        });
      } catch (error) {
        const apiError = parseApiError(error);
        setValidationChecks({
          serverReachable: 'error',
          authValid: null,
          apiResponding: null,
        });
        throw apiError;
      }
      
      const result = await response.json();
      
      if (!result.success) {
        setValidationChecks(prev => ({ ...prev, serverReachable: 'success' }));
        
        if (result.errorType === 'dns' || result.errorType === 'connection_refused' || result.errorType === 'network') {
          setValidationChecks({
            serverReachable: 'error',
            authValid: null,
            apiResponding: null,
          });
          throw {
            type: 'network',
            message: result.error || 'Cannot connect to server',
            details: 'Server is not reachable. Check the URL and ensure the server is running.',
            responseBody: result,
          } as ApiError;
        }
        
        if (result.errorType === 'auth') {
          setValidationChecks({
            serverReachable: 'success',
            authValid: 'error',
            apiResponding: null,
          });
          throw {
            type: 'auth',
            message: 'Authentication failed',
            statusCode: result.statusCode,
            details: 'The API token is invalid or expired.',
            responseBody: result,
          } as ApiError;
        }
        
        setValidationChecks({
          serverReachable: 'success',
          authValid: 'success',
          apiResponding: 'error',
        });
        throw {
          type: 'server',
          message: result.error || 'API not responding correctly',
          statusCode: result.statusCode,
          details: 'The server responded but the API returned an error.',
          responseBody: result,
        } as ApiError;
      }
      
      setValidationChecks({
        serverReachable: 'success',
        authValid: 'success',
        apiResponding: 'success',
      });
      
      return { duration: result.duration, statusCode: result.statusCode, responseBody: result };
    },
    onSuccess: (data) => {
      setConnectionStatus('connected');
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/test-connection',
        status: 'success',
        statusCode: data.statusCode,
        message: 'Connection successful',
        duration: data.duration,
        responseBody: data.responseBody,
      });
      toast({
        title: "Connection Verified",
        description: "All checks passed! You can proceed to configure your agent.",
      });
    },
    onError: (error: ApiError) => {
      setConnectionStatus('error');
      setLastConnectionError(error);
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/test-connection',
        status: 'error',
        statusCode: error.statusCode,
        message: error.message,
        responseBody: error.responseBody || { error: error.message, type: error.type, details: error.details },
      });
      toast({
        title: "Connection Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const heartbeatMutation = useMutation({
    mutationFn: async () => {
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/heartbeat',
        status: 'pending',
        message: 'Sending heartbeat via server proxy...',
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout('/api/proxy/heartbeat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            serverUrl: apiConfig.serverUrl,
            apiToken: apiConfig.apiToken,
            hostname: agentIdentity.hostname,
            macAddress: agentIdentity.macAddress,
            ipAddress: agentIdentity.ipAddress,
          }),
        });
      } catch (error) {
        const apiError = parseApiError(error);
        throw apiError;
      }
      
      const result = await response.json();
      
      if (!response.ok || !result.success) {
        throw {
          type: result.errorType === 'auth' ? 'auth' : 'server',
          message: result.error || 'Heartbeat failed',
          statusCode: result.statusCode,
          details: result.error,
          responseBody: result,
        } as ApiError;
      }
      
      return { data: result.data, duration: result.duration, statusCode: result.statusCode, responseBody: result };
    },
    onSuccess: (result) => {
      const data = result.data as { status?: string };
      const newStatus = data?.status as AgentStatus || 'ok';
      setAgentStatus(newStatus);
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/heartbeat',
        status: 'success',
        statusCode: result.statusCode,
        message: `Heartbeat sent successfully. Status: ${newStatus}`,
        duration: result.duration,
        responseBody: result.responseBody,
      });
      toast({
        title: "Heartbeat Sent",
        description: `Agent status: ${newStatus}`,
      });
    },
    onError: (error: ApiError) => {
      setAgentStatus('error');
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/heartbeat',
        status: 'error',
        statusCode: error.statusCode,
        message: error.message,
        responseBody: error.responseBody || { error: error.message, type: error.type, details: error.details },
      });
      toast({
        title: "Heartbeat Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const syncDevicesMutation = useMutation({
    mutationFn: async () => {
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/devices',
        status: 'pending',
        message: `Syncing ${devices.length} device(s) via server proxy...`,
      });
      
      let response: Response;
      try {
        response = await fetchWithTimeout('/api/proxy/devices', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            serverUrl: apiConfig.serverUrl,
            apiToken: apiConfig.apiToken,
            hostname: agentIdentity.hostname,
            macAddress: agentIdentity.macAddress,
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
      
      const result = await response.json();
      
      if (!response.ok || !result.success) {
        throw {
          type: result.errorType === 'auth' ? 'auth' : 'server',
          message: result.error || 'Device sync failed',
          statusCode: result.statusCode,
          details: result.error,
          responseBody: result,
        } as ApiError;
      }
      
      return { duration: result.duration, statusCode: result.statusCode, deviceCount: devices.length, responseBody: result };
    },
    onSuccess: (result) => {
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/devices',
        status: 'success',
        statusCode: result.statusCode,
        message: `Successfully synced ${result.deviceCount} device(s)`,
        duration: result.duration,
        responseBody: result.responseBody,
      });
      toast({
        title: "Devices Synced",
        description: `${result.deviceCount} device(s) synced successfully.`,
      });
    },
    onError: (error: ApiError) => {
      addLog({
        method: 'POST',
        endpoint: '/api/proxy/devices',
        status: 'error',
        statusCode: error.statusCode,
        message: error.message,
        responseBody: error.responseBody || { error: error.message, type: error.type, details: error.details },
      });
      toast({
        title: "Device Sync Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const runDiagnostics = async () => {
    setIsDiagnosing(true);
    setDiagnosticResult(null);
    
    addLog({
      method: 'POST',
      endpoint: '/api/proxy/test-connection',
      status: 'pending',
      message: 'Running diagnostics...',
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
      message: `Diagnostics: ${serverResult.success ? 'Success' : serverResult.error || `HTTP ${serverResult.statusCode}`}`,
      duration: serverResult.duration,
      responseBody: serverResult,
    });
    
    const browserResult: DiagnosticResult['browserTest'] = {
      success: serverResult.success,
      duration: serverResult.duration,
      error: serverResult.error,
      errorType: serverResult.errorType,
    };
    
    const diagnosis = diagnoseProblem(browserResult, serverResult);
    
    setDiagnosticResult({
      browserTest: browserResult,
      serverTest: serverResult,
      diagnosis,
    });
    
    setIsDiagnosing(false);
  };
  
  function diagnoseProblem(
    browser: DiagnosticResult['browserTest'],
    server: DiagnosticResult['serverTest']
  ): DiagnosticResult['diagnosis'] {
    if (server.success) {
      return {
        issue: 'success',
        title: 'Connection Working',
        description: 'The connection to the API server is working properly.',
        recommendation: 'You can proceed to use the API.',
      };
    }
    
    if (server.errorType === 'dns') {
      return {
        issue: 'dns',
        title: 'DNS Resolution Failed',
        description: `Could not resolve the hostname. The domain "${new URL(apiConfig.serverUrl).hostname}" does not exist or is unreachable.`,
        recommendation: 'Check the server URL for typos. Make sure the domain is correct and publicly accessible.',
      };
    }
    
    if (server.errorType === 'ssl') {
      return {
        issue: 'ssl',
        title: 'SSL/TLS Error',
        description: 'The server has an invalid or expired SSL certificate.',
        recommendation: 'Check that the server has a valid HTTPS certificate. Try using http:// instead if the server supports it.',
      };
    }
    
    if (server.errorType === 'auth') {
      return {
        issue: 'auth',
        title: 'Authentication Failed',
        description: `The server returned ${server.statusCode} - the API token is invalid, expired, or lacks permissions.`,
        recommendation: 'Check your API token. Make sure it has not expired and has the correct permissions.',
      };
    }
    
    if (server.errorType === 'not_found') {
      return {
        issue: 'not_found',
        title: 'Endpoint Not Found',
        description: `The server returned 404 - the API endpoint "/api/agent/heartbeat" does not exist at this server.`,
        recommendation: 'Verify the server URL is correct. The server may use a different API path.',
      };
    }
    
    if (server.errorType === 'connection_refused') {
      return {
        issue: 'network',
        title: 'Connection Refused',
        description: 'The server is not accepting connections. It may be offline or blocking requests.',
        recommendation: 'Check if the server is running and accessible from the internet.',
      };
    }
    
    if (server.errorType === 'timeout') {
      return {
        issue: 'timeout',
        title: 'Connection Timed Out',
        description: 'The server did not respond within the timeout period.',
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
  
  const testConnection = async (autoAdvance: boolean = false) => {
    const isValid = await apiConfigForm.trigger();
    if (!isValid) {
      return;
    }
    if (!isConfigured) {
      toast({
        title: "Configuration Required",
        description: "Please enter both the server URL and API token.",
        variant: "destructive",
      });
      return;
    }
    testConnectionMutation.mutate(undefined, {
      onSuccess: () => {
        if (autoAdvance) {
          setCurrentStep(2);
        }
      }
    });
  };
  
  const verifyAndContinue = async () => {
    await testConnection(true);
  };
  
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
  
  const goToNextStep = async () => {
    if (currentStep === 1 && !connectionVerified) {
      toast({
        title: "Connection Required",
        description: "Please test and verify the connection before proceeding.",
        variant: "destructive",
      });
      return;
    }
    if (currentStep === 2) {
      const isValid = await agentIdentityForm.trigger();
      if (!isValid) {
        toast({
          title: "Validation Error",
          description: "Please fill in all required identity fields.",
          variant: "destructive",
        });
        return;
      }
    }
    if (currentStep < 3) {
      setCurrentStep((currentStep + 1) as WizardStep);
    }
  };
  
  const goToPreviousStep = () => {
    if (currentStep > 1) {
      setCurrentStep((currentStep - 1) as WizardStep);
    }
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
              {connectionVerified && (
                <Badge className="gap-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25">
                  <CheckCircle2 className="h-3 w-3" /> Connected
                </Badge>
              )}
              {currentStep === 3 && getStatusBadge(agentStatus, 'header-status')}
            </div>
          </div>
        </div>
      </div>
      
      <div className="container mx-auto px-4 py-4">
        <Stepper 
          currentStep={currentStep} 
          onStepClick={setCurrentStep}
          connectionVerified={connectionVerified}
        />
      </div>
      
      <div className="container mx-auto px-4 pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {currentStep === 1 && (
              <Card>
                <CardHeader className="pb-4">
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Settings className="h-5 w-5 text-muted-foreground" />
                      <CardTitle className="text-lg">Step 1: Connect to API</CardTitle>
                    </div>
                    {connectionVerified && (
                      <Badge className="gap-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25">
                        <CheckCircle2 className="h-3 w-3" /> Verified
                      </Badge>
                    )}
                  </div>
                  <CardDescription>Enter your NetworkCloud API credentials and test the connection. Note: The target server must have CORS enabled for cross-origin requests to work.</CardDescription>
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
                  
                  {(connectionStatus === 'testing' || connectionStatus === 'connected' || connectionStatus === 'error') && (
                    <div className="p-4 rounded-md border bg-muted/50" data-testid="validation-checklist">
                      <p className="text-sm font-medium mb-3">Validation Checks</p>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          {validationChecks.serverReachable === 'pending' ? (
                            <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
                          ) : validationChecks.serverReachable === 'success' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : validationChecks.serverReachable === 'error' ? (
                            <XCircle className="h-4 w-4 text-red-500" />
                          ) : (
                            <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30" />
                          )}
                          <span className={`text-sm ${validationChecks.serverReachable === 'success' ? 'text-emerald-600 dark:text-emerald-400' : validationChecks.serverReachable === 'error' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                            Server Reachable
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {validationChecks.authValid === 'pending' ? (
                            <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
                          ) : validationChecks.authValid === 'success' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : validationChecks.authValid === 'error' ? (
                            <XCircle className="h-4 w-4 text-red-500" />
                          ) : (
                            <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30" />
                          )}
                          <span className={`text-sm ${validationChecks.authValid === 'success' ? 'text-emerald-600 dark:text-emerald-400' : validationChecks.authValid === 'error' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                            Token Authorized
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {validationChecks.apiResponding === 'pending' ? (
                            <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
                          ) : validationChecks.apiResponding === 'success' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : validationChecks.apiResponding === 'error' ? (
                            <XCircle className="h-4 w-4 text-red-500" />
                          ) : (
                            <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30" />
                          )}
                          <span className={`text-sm ${validationChecks.apiResponding === 'success' ? 'text-emerald-600 dark:text-emerald-400' : validationChecks.apiResponding === 'error' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                            API Responding Correctly
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                  
                  <div className="flex items-center gap-3 flex-wrap">
                    <Button
                      onClick={() => testConnection(false)}
                      disabled={testConnectionMutation.isPending || !apiConfig.serverUrl || !apiConfig.apiToken}
                      variant="outline"
                      data-testid="button-test-connection"
                    >
                      {testConnectionMutation.isPending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Plug className="h-4 w-4 mr-2" />
                      )}
                      Test Connection
                    </Button>
                    <Button
                      onClick={verifyAndContinue}
                      disabled={testConnectionMutation.isPending || !apiConfig.serverUrl || !apiConfig.apiToken}
                      data-testid="button-verify-continue"
                    >
                      {testConnectionMutation.isPending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : connectionVerified ? (
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                      ) : (
                        <ChevronRight className="h-4 w-4 mr-2" />
                      )}
                      Verify & Continue
                    </Button>
                  </div>
                  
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
                              <p className="font-medium text-sm text-emerald-700 dark:text-emerald-400" data-testid="text-connection-success">Connection Verified!</p>
                              <p className="text-xs text-emerald-600/80 dark:text-emerald-400/80">Server is reachable and API token is valid. You can now proceed to configure your agent identity.</p>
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
            )}
            
            {currentStep === 2 && (
              <Card>
                <CardHeader className="pb-4">
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Server className="h-5 w-5 text-muted-foreground" />
                      <CardTitle className="text-lg">Step 2: Agent Identity</CardTitle>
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
                  <CardDescription>Configure the fake agent identity for testing. These values will be sent with heartbeat requests.</CardDescription>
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
                  
                  <div className="flex justify-between">
                    <Button
                      variant="outline"
                      onClick={goToPreviousStep}
                      data-testid="button-prev-step-2"
                    >
                      <ChevronLeft className="h-4 w-4 mr-2" />
                      Back
                    </Button>
                    <Button
                      onClick={goToNextStep}
                      data-testid="button-next-step-2"
                    >
                      Next: Start Testing
                      <ChevronRight className="h-4 w-4 ml-2" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
            
            {currentStep === 3 && (
              <>
                <Card>
                  <CardHeader className="pb-4">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Heart className="h-5 w-5 text-muted-foreground" />
                        <CardTitle className="text-lg">Step 3: Send Requests</CardTitle>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">Agent Status:</span>
                        {getStatusBadge(agentStatus, 'agent-status')}
                      </div>
                    </div>
                    <CardDescription>Send heartbeat requests and manage devices</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="p-4 bg-muted/50 rounded-md">
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div>
                          <p className="font-medium text-sm">Agent: {agentIdentity.hostname}</p>
                          <p className="text-xs text-muted-foreground font-mono">{agentIdentity.macAddress} | {agentIdentity.ipAddress}</p>
                        </div>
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
                      </div>
                    </div>
                    
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={goToPreviousStep}
                      data-testid="button-prev-step-3"
                    >
                      <ChevronLeft className="h-4 w-4 mr-2" />
                      Edit Identity
                    </Button>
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
                            <div className="flex items-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                data-testid="button-randomize-device"
                                onClick={() => {
                                  const randomDevice = generateRandomDevice();
                                  deviceForm.setValue('name', randomDevice.name);
                                  deviceForm.setValue('type', randomDevice.type);
                                  deviceForm.setValue('manufacturer', randomDevice.manufacturer);
                                  deviceForm.setValue('model', randomDevice.model);
                                  deviceForm.setValue('serialNumber', randomDevice.serialNumber);
                                }}
                              >
                                <Shuffle className="h-4 w-4" />
                              </Button>
                              <Button
                                type="submit"
                                className="flex-1"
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
                                    {device.manufacturer} {device.model} {device.serialNumber && `| ${device.serialNumber}`}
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
              </>
            )}
          </div>
          
          <div className="space-y-6">
            <Card className="h-fit">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-lg">API Activity Log</CardTitle>
                  </div>
                  {apiLogs.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="button-copy-all-logs"
                      onClick={async () => {
                        const allLogs = apiLogs.map(log => ({
                          method: log.method,
                          endpoint: log.endpoint,
                          status: log.status,
                          statusCode: log.statusCode,
                          message: log.message,
                          timestamp: log.timestamp.toISOString(),
                          duration: log.duration,
                          responseBody: log.responseBody,
                        }));
                        try {
                          await navigator.clipboard.writeText(JSON.stringify(allLogs, null, 2));
                          toast({
                            title: "Copied to Clipboard",
                            description: `${apiLogs.length} log entries copied as JSON`,
                          });
                        } catch {
                          toast({
                            title: "Copy Failed",
                            description: "Unable to copy to clipboard",
                            variant: "destructive",
                          });
                        }
                      }}
                    >
                      <Copy className="h-4 w-4 mr-1" />
                      Copy All
                    </Button>
                  )}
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
                          className="p-3 bg-muted/50 rounded-md space-y-2 cursor-pointer hover-elevate"
                          data-testid={`log-entry-${log.id}`}
                          onClick={async () => {
                            const logData = {
                              method: log.method,
                              endpoint: log.endpoint,
                              status: log.status,
                              statusCode: log.statusCode,
                              message: log.message,
                              timestamp: log.timestamp.toISOString(),
                              duration: log.duration,
                              responseBody: log.responseBody,
                            };
                            try {
                              await navigator.clipboard.writeText(JSON.stringify(logData, null, 2));
                              toast({
                                title: "Copied to Clipboard",
                                description: "Log entry copied as JSON",
                              });
                            } catch {
                              toast({
                                title: "Copy Failed",
                                description: "Unable to copy to clipboard",
                                variant: "destructive",
                              });
                            }
                          }}
                          title="Click to copy as JSON"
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
                            <div className="flex items-center gap-2">
                              {log.duration && <span data-testid={`log-duration-${log.id}`}>{log.duration}ms</span>}
                              <Copy className="h-3 w-3 opacity-50" />
                            </div>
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
