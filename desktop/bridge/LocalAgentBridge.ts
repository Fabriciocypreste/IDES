import type { AgentConnection, PermissionKey } from '../../src/types/nexus';

export interface DiscoveredCliBinary {
  agentSlug: string;
  executableName: string;
  resolvedPath: string;
  detectedVersion: string | null;
  verifiedAt: string;
}

export interface SubprocessLaunchRequest {
  requestId: string;
  agent: AgentConnection;
  args: string[];
  workingDirectory: string;
  grantedPermissions: PermissionKey[];
  timeoutMs: number;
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
 * strictly via contextBridge IPC to the Cypreste AI Nexus orchestrator.
 */
export interface LocalAgentBridgeContract {
  getLocalServiceAuth(): Promise<LocalServiceAuthHandshake>;
  discoverInstalledClis(candidates: string[]): Promise<DiscoveredCliBinary[]>;
  launchValidatedSubprocess(req: SubprocessLaunchRequest): Promise<{ pid: number; streamChannel: string }>;
  cancelSubprocess(requestId: string): Promise<boolean>;
  createIsolatedWorktree(spec: GitWorktreeSpec): Promise<{ created: boolean; path: string }>;
  removeIsolatedWorktree(worktreePath: string): Promise<boolean>;
  storeSecretInWindowsVault(serviceKey: string, secretValue: string): Promise<void>;
  hasSecretInWindowsVault(serviceKey: string): Promise<boolean>;
}
