import { execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { redactSecrets, validateSafePath } from '../../server/security/guard';
import { validateLaunchSubprocessRequest } from '../ipc/channels';
import type {
  SubprocessExitSummary,
  SubprocessLaunchRequest,
  SubprocessStreamEvent,
} from './LocalAgentBridge';

export interface SubprocessManagerOptions {
  authorizedDirectories: string[];
  killGracePeriodMs?: number;
  platform?: NodeJS.Platform;
  onStream?: (event: SubprocessStreamEvent) => void;
  onExit?: (summary: SubprocessExitSummary) => void;
}

interface ManagedProcess {
  requestId: string;
  sessionId: string;
  agentSlug: string;
  pid: number | null;
  startedAt: string;
  startedAtMs: number;
  child: ChildProcess;
  cancelled: boolean;
  timedOut: boolean;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
  forceKillTimer: ReturnType<typeof setTimeout> | null;
  exitPromise: Promise<SubprocessExitSummary>;
}

const SAFE_ENV_KEYS = [
  'PATH',
  'Path',
  'SYSTEMROOT',
  'SystemRoot',
  'COMSPEC',
  'TEMP',
  'TMP',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'LANG',
  'NODE_ENV',
];

function buildMinimalEnv(extraEnv?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of SAFE_ENV_KEYS) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key];
    }
  }
  if (extraEnv) {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (/^[A-Z0-9_]{1,64}$/i.test(k) && typeof v === 'string' && !v.includes('\0')) {
        env[k] = v;
      }
    }
  }
  return env;
}

/**
 * Secure subprocess lifecycle manager for Windows 11 Electron Local Agent Bridge.
 * - Always spawns with `shell: false` and `windowsHide: true` (zero shell injection surface).
 * - Confines working directories strictly within authorized workspace roots.
 * - Isolates independent sessions across conversations/agents.
 * - Guarantees real process cancellation (SIGTERM + escalated taskkill/SIGKILL) and timeouts.
 * - Redacts secrets from stdout/stderr before forwarding stream events.
 */
export class SubprocessManager {
  private readonly authorizedDirectories: string[];
  private readonly killGracePeriodMs: number;
  private readonly platform: NodeJS.Platform;
  private readonly onStream?: (event: SubprocessStreamEvent) => void;
  private readonly onExit?: (summary: SubprocessExitSummary) => void;

  private readonly activeByRequest = new Map<string, ManagedProcess>();
  private readonly requestsBySession = new Map<string, Set<string>>();

  constructor(options: SubprocessManagerOptions) {
    this.authorizedDirectories = options.authorizedDirectories.map((d) => path.resolve(d));
    this.killGracePeriodMs = Math.max(50, options.killGracePeriodMs ?? 1200);
    this.platform = options.platform ?? process.platform;
    this.onStream = options.onStream;
    this.onExit = options.onExit;
  }

  private assertAuthorizedDirectory(workingDirectory: string): string {
    const resolvedCwd = path.resolve(workingDirectory);
    for (const root of this.authorizedDirectories) {
      const rel = path.relative(root, resolvedCwd);
      const check = validateSafePath(root, rel || '.');
      if (check.valid && check.resolved === resolvedCwd) {
        if (!fs.existsSync(resolvedCwd)) {
          throw new Error(`Diretório de trabalho não encontrado: ${resolvedCwd}`);
        }
        return resolvedCwd;
      }
    }
    throw new Error(`Diretório fora dos workspaces autorizados: ${resolvedCwd}`);
  }

  private emitStream(requestId: string, sessionId: string, stream: SubprocessStreamEvent['stream'], data: string): void {
    if (!this.onStream) return;
    this.onStream({
      requestId,
      sessionId,
      stream,
      data: redactSecrets(data),
      timestamp: new Date().toISOString(),
    });
  }

  private forceTerminatePid(pid: number | undefined, child: ChildProcess): void {
    if (!pid) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already exited
      }
      return;
    }

    if (this.platform === 'win32') {
      execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already terminated
        }
      });
    } else {
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already terminated
      }
    }
  }

  launch(rawRequest: SubprocessLaunchRequest): {
    pid: number;
    sessionId: string;
    streamChannel: string;
    exitPromise: Promise<SubprocessExitSummary>;
  } {
    const validated = validateLaunchSubprocessRequest(rawRequest);
    if (!validated.ok || !validated.data) {
      throw new Error(validated.error ?? 'Requisição de subprocesso inválida.');
    }
    const req = validated.data;

    if (this.activeByRequest.has(req.requestId)) {
      throw new Error(`Subprocesso com requestId "${req.requestId}" já está em execução.`);
    }

    const safeCwd = this.assertAuthorizedDirectory(req.workingDirectory);
    const execPath = req.executablePath || req.agent.executablePath;
    if (!execPath) {
      throw new Error('Caminho do executável é obrigatório.');
    }

    const startedAtMs = Date.now();
    const startedAt = new Date(startedAtMs).toISOString();

    const child = spawn(execPath, req.args, {
      cwd: safeCwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildMinimalEnv(rawRequest.extraEnv),
    });

    const pid = child.pid ?? 0;

    let resolveExit!: (summary: SubprocessExitSummary) => void;
    const exitPromise = new Promise<SubprocessExitSummary>((resolve) => {
      resolveExit = resolve;
    });

    const managed: ManagedProcess = {
      requestId: req.requestId,
      sessionId: req.sessionId,
      agentSlug: req.agent.slug,
      pid: child.pid ?? null,
      startedAt,
      startedAtMs,
      child,
      cancelled: false,
      timedOut: false,
      timeoutTimer: null,
      forceKillTimer: null,
      exitPromise,
    };

    this.activeByRequest.set(req.requestId, managed);
    const sessionSet = this.requestsBySession.get(req.sessionId) ?? new Set<string>();
    sessionSet.add(req.requestId);
    this.requestsBySession.set(req.sessionId, sessionSet);

    this.emitStream(req.requestId, req.sessionId, 'lifecycle', `Subprocess started (pid=${pid})`);

    child.stdout?.on('data', (chunk: Buffer) => {
      this.emitStream(req.requestId, req.sessionId, 'stdout', chunk.toString('utf-8'));
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      this.emitStream(req.requestId, req.sessionId, 'stderr', chunk.toString('utf-8'));
    });

    const finalize = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (managed.timeoutTimer) {
        clearTimeout(managed.timeoutTimer);
        managed.timeoutTimer = null;
      }
      if (managed.forceKillTimer) {
        clearTimeout(managed.forceKillTimer);
        managed.forceKillTimer = null;
      }

      if (this.activeByRequest.get(req.requestId) === managed) {
        this.activeByRequest.delete(req.requestId);
      }
      const set = this.requestsBySession.get(req.sessionId);
      if (set) {
        set.delete(req.requestId);
        if (set.size === 0) {
          this.requestsBySession.delete(req.sessionId);
        }
      }

      const summary: SubprocessExitSummary = {
        requestId: req.requestId,
        sessionId: req.sessionId,
        pid: managed.pid,
        exitCode,
        signal: signal ?? null,
        cancelled: managed.cancelled,
        timedOut: managed.timedOut,
        durationMs: Date.now() - managed.startedAtMs,
      };
      this.emitStream(
        req.requestId,
        req.sessionId,
        'lifecycle',
        `Subprocess exited (code=${exitCode}, signal=${signal ?? 'none'}, cancelled=${managed.cancelled}, timedOut=${managed.timedOut})`
      );
      this.onExit?.(summary);
      resolveExit(summary);
    };

    let finalized = false;
    const finalizeOnce = (code: number | null, signal: NodeJS.Signals | null) => {
      if (finalized) return;
      finalized = true;
      finalize(code, signal);
    };

    child.once('error', (err) => {
      this.emitStream(req.requestId, req.sessionId, 'stderr', `Spawn error: ${err.message}`);
      finalizeOnce(1, null);
    });

    child.once('close', (code, signal) => {
      finalizeOnce(code, signal);
    });

    managed.timeoutTimer = setTimeout(() => {
      managed.timedOut = true;
      void this.terminateManaged(managed);
    }, req.timeoutMs);

    return {
      pid,
      sessionId: req.sessionId,
      streamChannel: `nexus:subprocess:stream:${req.requestId}`,
      exitPromise,
    };
  }

  private async terminateManaged(managed: ManagedProcess): Promise<boolean> {
    if (!this.activeByRequest.has(managed.requestId)) {
      return false;
    }
    try {
      managed.child.kill('SIGTERM');
    } catch {
      // May already have exited
    }

    managed.forceKillTimer = setTimeout(() => {
      if (this.activeByRequest.has(managed.requestId)) {
        this.forceTerminatePid(managed.child.pid, managed.child);
      }
    }, this.killGracePeriodMs);

    await managed.exitPromise;
    return true;
  }

  async cancel(requestId: string): Promise<boolean> {
    const managed = this.activeByRequest.get(requestId);
    if (!managed) return false;
    managed.cancelled = true;
    return this.terminateManaged(managed);
  }

  async cancelSession(sessionId: string): Promise<number> {
    const reqIds = Array.from(this.requestsBySession.get(sessionId) ?? []);
    const results = await Promise.all(reqIds.map((id) => this.cancel(id)));
    return results.filter(Boolean).length;
  }

  async cancelAll(): Promise<number> {
    const reqIds = Array.from(this.activeByRequest.keys());
    const results = await Promise.all(reqIds.map((id) => this.cancel(id)));
    return results.filter(Boolean).length;
  }

  listActiveSessions(): Array<{
    requestId: string;
    sessionId: string;
    pid: number | null;
    agentSlug: string;
    startedAt: string;
  }> {
    return Array.from(this.activeByRequest.values()).map((m) => ({
      requestId: m.requestId,
      sessionId: m.sessionId,
      pid: m.pid,
      agentSlug: m.agentSlug,
      startedAt: m.startedAt,
    }));
  }
}
