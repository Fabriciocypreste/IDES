import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { validateSafePath } from '../../server/security/guard';
import {
  validateDiscoverCandidates,
  validateIdArg,
  validateLaunchSubprocessRequest,
  validateVaultKey,
  validateWorktreeSpec,
} from '../ipc/channels';
import { ExecutableDiscovery } from './ExecutableDiscovery';
import type {
  DiscoveredCliBinary,
  GitWorktreeSpec,
  LocalAgentBridgeContract,
  LocalServiceAuthHandshake,
  SubprocessLaunchRequest,
  SubprocessStreamEvent,
} from './LocalAgentBridge';
import { SubprocessManager } from './SubprocessManager';

export interface SecretVaultBackend {
  readonly backendName: string;
  storeSecret(serviceKey: string, secretValue: string): Promise<void>;
  hasSecret(serviceKey: string): Promise<boolean>;
}

/**
 * Default non-Electron fallback vault backend. Never writes plaintext secrets to disk
 * and explicitly reports that Windows Credential Manager / Electron safeStorage is required.
 */
class UnavailableDesktopVault implements SecretVaultBackend {
  readonly backendName = 'electron_safeStorage_required';

  async storeSecret(): Promise<void> {
    throw new Error(
      'Armazenamento seguro de segredos requer Electron safeStorage / Windows Credential Manager no Desktop Windows 11.'
    );
  }

  async hasSecret(): Promise<boolean> {
    return false;
  }
}

function runGitNoShell(cwd: string, args: string[], timeoutMs = 8000): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: timeoutMs, windowsHide: true }, (err, _stdout, stderr) => {
      if (err) {
        resolve({ ok: false, stderr: String(stderr || err.message) });
        return;
      }
      resolve({ ok: true, stderr: '' });
    });
  });
}

export interface LocalAgentBridgeImplOptions {
  authProvider: () => LocalServiceAuthHandshake;
  authorizedDirectories: string[];
  discovery?: ExecutableDiscovery;
  subprocessManager?: SubprocessManager;
  vaultBackend?: SecretVaultBackend;
  onStream?: (event: SubprocessStreamEvent) => void;
}

/**
 * Modular implementation of LocalAgentBridgeContract used by Electron Main Process.
 * Strictly validates all inputs, uses shell-free process invocation, confines paths,
 * and never simulates fake IDE connections or insecure secret storage.
 */
export class LocalAgentBridgeImpl implements LocalAgentBridgeContract {
  private readonly authProvider: () => LocalServiceAuthHandshake;
  private readonly authorizedDirectories: string[];
  private readonly discovery: ExecutableDiscovery;
  private readonly subprocesses: SubprocessManager;
  private readonly vault: SecretVaultBackend;
  private readonly streamListeners = new Set<(event: SubprocessStreamEvent) => void>();

  constructor(options: LocalAgentBridgeImplOptions) {
    this.authProvider = options.authProvider;
    this.authorizedDirectories = options.authorizedDirectories.map((d) => path.resolve(d));
    this.discovery = options.discovery ?? new ExecutableDiscovery();
    this.vault = options.vaultBackend ?? new UnavailableDesktopVault();

    if (options.onStream) {
      this.streamListeners.add(options.onStream);
    }

    this.subprocesses =
      options.subprocessManager ??
      new SubprocessManager({
        authorizedDirectories: this.authorizedDirectories,
        onStream: (evt) => {
          for (const listener of this.streamListeners) {
            try {
              listener(evt);
            } catch {
              // Isolate subscriber errors
            }
          }
        },
      });
  }

  async getLocalServiceAuth(): Promise<LocalServiceAuthHandshake> {
    return this.authProvider();
  }

  async discoverInstalledClis(candidates: string[]): Promise<DiscoveredCliBinary[]> {
    const check = validateDiscoverCandidates(candidates);
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'Lista de executáveis inválida.');
    }
    return this.discovery.discover(check.data);
  }

  async launchValidatedSubprocess(
    req: SubprocessLaunchRequest
  ): Promise<{ pid: number; sessionId: string; streamChannel: string }> {
    const check = validateLaunchSubprocessRequest(req);
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'Requisição de subprocesso inválida.');
    }
    const launched = this.subprocesses.launch({
      ...check.data,
      extraEnv: req.extraEnv,
    });
    return {
      pid: launched.pid,
      sessionId: launched.sessionId,
      streamChannel: launched.streamChannel,
    };
  }

  async cancelSubprocess(requestId: string): Promise<boolean> {
    const check = validateIdArg(requestId, 'requestId');
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'requestId inválido.');
    }
    return this.subprocesses.cancel(check.data);
  }

  async cancelSession(sessionId: string): Promise<number> {
    const check = validateIdArg(sessionId, 'sessionId');
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'sessionId inválido.');
    }
    return this.subprocesses.cancelSession(check.data);
  }

  async listActiveSessions(): Promise<
    Array<{ requestId: string; sessionId: string; pid: number | null; agentSlug: string; startedAt: string }>
  > {
    return this.subprocesses.listActiveSessions();
  }

  async createIsolatedWorktree(spec: GitWorktreeSpec): Promise<{ created: boolean; path: string; note?: string }> {
    const check = validateWorktreeSpec(spec);
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'Especificação de worktree inválida.');
    }
    const valid = check.data;
    const confined = validateSafePath(valid.projectDirectory, valid.worktreePath);
    if (!confined.valid || !confined.resolved) {
      throw new Error(confined.reason ?? 'Caminho de worktree fora do projeto.');
    }
    if (!fs.existsSync(path.join(valid.projectDirectory, '.git'))) {
      return {
        created: false,
        path: confined.resolved,
        note: 'Diretório não é um repositório Git inicializado; worktree não criada.',
      };
    }

    const args = valid.readOnly
      ? ['worktree', 'add', '--detach', confined.resolved]
      : ['worktree', 'add', '-b', valid.branchName, confined.resolved];
    const gitRes = await runGitNoShell(valid.projectDirectory, args);
    return {
      created: gitRes.ok,
      path: confined.resolved,
      note: gitRes.ok ? undefined : gitRes.stderr.trim() || 'Falha ao criar Git worktree.',
    };
  }

  async removeIsolatedWorktree(worktreePath: string): Promise<boolean> {
    if (typeof worktreePath !== 'string' || !worktreePath.trim() || worktreePath.includes('..') || worktreePath.includes('\0')) {
      throw new Error('Caminho de worktree inválido.');
    }
    const resolved = path.resolve(worktreePath);
    const parent = path.dirname(resolved);
    const gitRes = await runGitNoShell(parent, ['worktree', 'remove', '--force', resolved]);
    return gitRes.ok;
  }

  async storeSecretInWindowsVault(serviceKey: string, secretValue: string): Promise<{ stored: boolean; backend: string }> {
    const check = validateVaultKey(serviceKey);
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'Chave de cofre inválida.');
    }
    if (typeof secretValue !== 'string' || secretValue.length === 0 || secretValue.length > 4096) {
      throw new Error('Valor de segredo inválido.');
    }
    await this.vault.storeSecret(check.data, secretValue);
    return { stored: true, backend: this.vault.backendName };
  }

  async hasSecretInWindowsVault(serviceKey: string): Promise<boolean> {
    const check = validateVaultKey(serviceKey);
    if (!check.ok || !check.data) {
      throw new Error(check.error ?? 'Chave de cofre inválida.');
    }
    return this.vault.hasSecret(check.data);
  }

  onSubprocessStream(listener: (event: SubprocessStreamEvent) => void): () => void {
    this.streamListeners.add(listener);
    return () => {
      this.streamListeners.delete(listener);
    };
  }

  async shutdown(): Promise<void> {
    await this.subprocesses.cancelAll();
  }
}
