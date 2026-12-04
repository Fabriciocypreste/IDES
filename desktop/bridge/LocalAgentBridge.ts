import type { AgentConnection, PermissionKey } from '../../src/types/nexus';

export interface DiscoveredCliBinary {
  agentSlug: string;
  executableName: string;
  installed: boolean;
  resolvedPath: string | null;
  detectedVersion: string | null;
  verifiedAt: string;
  note?: string;
}

export interface SubprocessLaunchRequest {
  requestId: string;
  sessionId: string;
  agent: Pick<AgentConnection, 'id' | 'slug' | 'name' | 'executablePath' | 'integrationType' | 'isSimulated'>;
  executablePath?: string;
  args: string[];
  workingDirectory: string;
  grantedPermissions: PermissionKey[];
  timeoutMs: number;
  extraEnv?: Record<string, string>;
}

export interface SubprocessStreamEvent {
  requestId: string;
  sessionId: string;
  stream: 'stdout' | 'stderr' | 'lifecycle';
  data: string;
  timestamp: string;
}

export interface SubprocessExitSummary {
  requestId: string;
  sessionId: string;
  pid: number | null;
  exitCode: number | null;
  signal: string | null;
  cancelled: boolean;
  timedOut: boolean;
  durationMs: number;
}

export interface GitWorktreeSpec {
  projectDirectory: string;
  agentSlug: string;
  branchName: string;
  worktreePath: string;
  readOnly: boolean;
}

export interface LocalServiceAuthHandshake {
  host: '127.0.0.1';
  port: number;
  bearerToken: string;
  wsUrl: string;
  apiBaseUrl: string;
}

/**
 * Contract implemented by the Electron Main Process (Windows 11) and exposed
 * strictly via contextBridge IPC to the Cypreste AI Nexus renderer/orchestrator.
 */
export interface LocalAgentBridgeContract {
  getLocalServiceAuth(): Promise<LocalServiceAuthHandshake>;
  discoverInstalledClis(candidates: string[]): Promise<DiscoveredCliBinary[]>;
  launchValidatedSubprocess(req: SubprocessLaunchRequest): Promise<{ pid: number; sessionId: string; streamChannel: string }>;
  cancelSubprocess(requestId: string): Promise<boolean>;
  cancelSession(sessionId: string): Promise<number>;
  listActiveSessions(): Promise<Array<{ requestId: string; sessionId: string; pid: number | null; agentSlug: string; startedAt: string }>>;
  createIsolatedWorktree(spec: GitWorktreeSpec): Promise<{ created: boolean; path: string; note?: string }>;
  removeIsolatedWorktree(worktreePath: string): Promise<boolean>;
  storeSecretInWindowsVault(serviceKey: string, secretValue: string): Promise<{ stored: boolean; backend: string }>;
  hasSecretInWindowsVault(serviceKey: string): Promise<boolean>;
  onSubprocessStream?(listener: (event: SubprocessStreamEvent) => void): () => void;
}
