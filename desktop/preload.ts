import { createRequire } from 'module';
import type {
  GitWorktreeSpec,
  LocalAgentBridgeContract,
  SubprocessLaunchRequest,
  SubprocessStreamEvent,
} from './bridge/LocalAgentBridge';
import { IPC_CHANNELS } from './ipc/channels';

interface ElectronContextBridgeLike {
  exposeInMainWorld(apiKey: string, api: unknown): void;
}

interface ElectronIpcRendererLike {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  on(channel: string, listener: (_event: unknown, payload: unknown) => void): void;
  removeListener(channel: string, listener: (_event: unknown, payload: unknown) => void): void;
}

/**
 * Electron Preload Script (runs in isolated preload context with contextIsolation: true, sandbox: true).
 * Exposes ONLY the strongly typed LocalAgentBridgeContract on `window.nexusDesktop` over allowlisted IPC channels.
 * Never exposes `ipcRenderer`, `process`, `fs`, or raw Node.js primitives to the renderer.
 */
export function registerNexusPreloadBridge(
  contextBridge: ElectronContextBridgeLike,
  ipcRenderer: ElectronIpcRendererLike
): LocalAgentBridgeContract {
  const api: LocalAgentBridgeContract = {
    getLocalServiceAuth: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_HANDSHAKE),
    discoverInstalledClis: (candidates: string[]) => ipcRenderer.invoke(IPC_CHANNELS.CLI_DISCOVER, candidates),
    launchValidatedSubprocess: (req: SubprocessLaunchRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUBPROCESS_LAUNCH, req),
    cancelSubprocess: (requestId: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBPROCESS_CANCEL, requestId),
    cancelSession: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBPROCESS_CANCEL_SESSION, sessionId),
    listActiveSessions: () => ipcRenderer.invoke(IPC_CHANNELS.SUBPROCESS_LIST_SESSIONS),
    createIsolatedWorktree: (spec: GitWorktreeSpec) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_CREATE, spec),
    removeIsolatedWorktree: (worktreePath: string) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_REMOVE, worktreePath),
    storeSecretInWindowsVault: (serviceKey: string, secretValue: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.VAULT_STORE_SECRET, serviceKey, secretValue),
    hasSecretInWindowsVault: (serviceKey: string) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_HAS_SECRET, serviceKey),
    onSubprocessStream: (listener: (event: SubprocessStreamEvent) => void) => {
      const wrapped = (_event: unknown, payload: unknown) => {
        if (payload && typeof payload === 'object') {
          listener(payload as SubprocessStreamEvent);
        }
      };
      ipcRenderer.on(IPC_CHANNELS.SUBPROCESS_STREAM_EVENT, wrapped);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.SUBPROCESS_STREAM_EVENT, wrapped);
      };
    },
  };

  contextBridge.exposeInMainWorld('nexusDesktop', Object.freeze(api));
  return api;
}

// Auto-register when executed directly by Electron's preload loader
if (typeof process !== 'undefined' && process.versions && 'electron' in process.versions) {
  const req = createRequire(import.meta.url);
  const electron = req('electron') as {
    contextBridge: ElectronContextBridgeLike;
    ipcRenderer: ElectronIpcRendererLike;
  };
  registerNexusPreloadBridge(electron.contextBridge, electron.ipcRenderer);
}
