import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import type { LocalServiceAuthHandshake } from './bridge/LocalAgentBridge';
import { LocalAgentBridgeImpl, type SecretVaultBackend } from './bridge/LocalAgentBridgeImpl';
import { IPC_CHANNELS } from './ipc/channels';

interface ElectronSafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface ElectronIpcMainInvokeEventLike {
  senderFrame?: { url?: string } | null;
}

interface ElectronIpcMainLike {
  handle(
    channel: string,
    listener: (event: ElectronIpcMainInvokeEventLike, ...args: unknown[]) => unknown | Promise<unknown>
  ): void;
}

interface ElectronWebContentsLike {
  send(channel: string, payload: unknown): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  setWindowOpenHandler(handler: () => { action: 'deny' }): void;
}

interface ElectronBrowserWindowLike {
  loadURL(url: string): Promise<void>;
  isDestroyed(): boolean;
  webContents: ElectronWebContentsLike;
}

interface ElectronAppLike {
  getPath(name: 'userData' | 'home'): string;
  whenReady(): Promise<void>;
  on(event: string, listener: (...args: unknown[]) => void): void;
  quit(): void;
}

interface ElectronModuleLike {
  app: ElectronAppLike;
  BrowserWindow: new (options: Record<string, unknown>) => ElectronBrowserWindowLike;
  ipcMain: ElectronIpcMainLike;
  safeStorage: ElectronSafeStorageLike;
}

/**
 * Windows 11 DPAPI-backed secret vault built on Electron's native `safeStorage`.
 * Encrypts secret values with OS-level DPAPI and stores only ciphertext blobs under `%APPDATA%\CypresteAINexus\vault`.
 */
function createElectronSafeStorageVault(vaultDir: string, safeStorage: ElectronSafeStorageLike): SecretVaultBackend {
  return {
    backendName: 'electron_safeStorage_dpapi',
    async storeSecret(serviceKey: string, secretValue: string): Promise<void> {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('Electron safeStorage/DPAPI indisponível neste ambiente.');
      }
      await fs.promises.mkdir(vaultDir, { recursive: true });
      const encrypted = safeStorage.encryptString(secretValue);
      const target = path.join(vaultDir, `${serviceKey}.dpapi`);
      await fs.promises.writeFile(target, encrypted, { mode: 0o600 });
    },
    async hasSecret(serviceKey: string): Promise<boolean> {
      const target = path.join(vaultDir, `${serviceKey}.dpapi`);
      return fs.existsSync(target);
    },
  };
}

/**
 * Verifies that IPC callers originate strictly from our local loopback renderer origin.
 */
export function isTrustedRendererFrame(frameUrl: string | undefined, expectedPort: number): boolean {
  if (!frameUrl) return false;
  try {
    const parsed = new URL(frameUrl);
    const isLoopbackHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    return parsed.protocol === 'http:' && isLoopbackHost && Number(parsed.port || 80) === expectedPort;
  } catch {
    return false;
  }
}

/**
 * Registers all allowlisted Electron IPC handlers with strict senderFrame origin checks.
 */
export function registerValidatedIpcHandlers(
  ipcMain: ElectronIpcMainLike,
  bridge: LocalAgentBridgeImpl,
  expectedPort: number
): void {
  const guarded = <TArgs extends unknown[], TResult>(
    handler: (...args: TArgs) => Promise<TResult>
  ) => {
    return async (event: ElectronIpcMainInvokeEventLike, ...args: unknown[]): Promise<TResult> => {
      if (!isTrustedRendererFrame(event.senderFrame?.url, expectedPort)) {
        throw new Error('IPC bloqueado: origem do renderer não confiável.');
      }
      return handler(...(args as TArgs));
    };
  };

  ipcMain.handle(IPC_CHANNELS.AUTH_HANDSHAKE, guarded(() => bridge.getLocalServiceAuth()));
  ipcMain.handle(IPC_CHANNELS.CLI_DISCOVER, guarded((candidates: string[]) => bridge.discoverInstalledClis(candidates)));
  ipcMain.handle(
    IPC_CHANNELS.SUBPROCESS_LAUNCH,
    guarded((req: Parameters<LocalAgentBridgeImpl['launchValidatedSubprocess']>[0]) =>
      bridge.launchValidatedSubprocess(req)
    )
  );
  ipcMain.handle(IPC_CHANNELS.SUBPROCESS_CANCEL, guarded((requestId: string) => bridge.cancelSubprocess(requestId)));
  ipcMain.handle(
    IPC_CHANNELS.SUBPROCESS_CANCEL_SESSION,
    guarded((sessionId: string) => bridge.cancelSession(sessionId))
  );
  ipcMain.handle(IPC_CHANNELS.SUBPROCESS_LIST_SESSIONS, guarded(() => bridge.listActiveSessions()));
  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_CREATE,
    guarded((spec: Parameters<LocalAgentBridgeImpl['createIsolatedWorktree']>[0]) =>
      bridge.createIsolatedWorktree(spec)
    )
  );
  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_REMOVE,
    guarded((worktreePath: string) => bridge.removeIsolatedWorktree(worktreePath))
  );
  ipcMain.handle(
    IPC_CHANNELS.VAULT_STORE_SECRET,
    guarded((key: string, value: string) => bridge.storeSecretInWindowsVault(key, value))
  );
  ipcMain.handle(IPC_CHANNELS.VAULT_HAS_SECRET, guarded((key: string) => bridge.hasSecretInWindowsVault(key)));
}

async function waitForBackendReady(url: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Backend still booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Tempo limite aguardando inicialização do backend local do Cypreste AI Nexus.');
}

/**
 * Electron Main Process bootstrap for Windows 11 Desktop builds.
 * Launches the embedded local backend strictly on 127.0.0.1 with an ephemeral 256-bit token
 * passed exclusively via environment variable (never CLI args or URLs) and delivered to the
 * sandboxed renderer exclusively through contextBridge IPC.
 */
export async function startElectronMain(): Promise<void> {
  const req = createRequire(import.meta.url);
  const electron = req('electron') as ElectronModuleLike;
  const { app, BrowserWindow, ipcMain, safeStorage } = electron;

  const port = Number(process.env.NEXUS_DESKTOP_PORT || 3471);
  // Ephemeral per-launch 256-bit bearer token kept exclusively in memory
  const ephemeralToken = crypto.randomBytes(32).toString('hex');
  const handshake: LocalServiceAuthHandshake = {
    host: '127.0.0.1',
    port,
    bearerToken: ephemeralToken,
    apiBaseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
  };

  let mainWindow: ElectronBrowserWindowLike | null = null;
  let backendProcess: ChildProcess | null = null;

  await app.whenReady();

  const userDataDir = app.getPath('userData');
  const homeDir = app.getPath('home');
  const vaultDir = path.join(userDataDir, 'vault');

  const bridge = new LocalAgentBridgeImpl({
    authProvider: () => handshake,
    authorizedDirectories: [process.cwd(), path.join(homeDir, 'Workspaces'), 'C:\\Workspaces'],
    vaultBackend: createElectronSafeStorageVault(vaultDir, safeStorage),
    onStream: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.SUBPROCESS_STREAM_EVENT, event);
      }
    },
  });

  registerValidatedIpcHandlers(ipcMain, bridge, port);

  // Start embedded Nexus backend bound strictly to 127.0.0.1 with ephemeral token in env
  const serverEntry = path.resolve(process.cwd(), 'server.ts');
  backendProcess = spawn(process.execPath, ['--import', 'tsx', serverEntry], {
    cwd: process.cwd(),
    shell: false,
    windowsHide: true,
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || 'production',
      NEXUS_RUNTIME: 'desktop',
      NEXUS_HOST: '127.0.0.1',
      PORT: String(port),
      NEXUS_LOCAL_AUTH_TOKEN: ephemeralToken,
    },
    stdio: 'inherit',
  });

  await waitForBackendReady(`${handshake.apiBaseUrl}/api/health`);

  const preloadPath = path.resolve(process.cwd(), 'desktop', 'preload.js');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: 'Cypreste AI Nexus',
    backgroundColor: '#0A0F17',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Lock navigation strictly to our local loopback app origin
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event: unknown, targetUrl: unknown) => {
    if (typeof targetUrl !== 'string' || !isTrustedRendererFrame(targetUrl, port)) {
      const ev = event as { preventDefault?: () => void };
      ev.preventDefault?.();
    }
  });

  await mainWindow.loadURL(handshake.apiBaseUrl);

  app.on('before-quit', () => {
    void bridge.shutdown();
    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

if (typeof process !== 'undefined' && process.versions && 'electron' in process.versions) {
  void startElectronMain().catch((err) => {
    console.error('[Cypreste AI Nexus Desktop] Fatal startup error:', err);
    process.exit(1);
  });
}
