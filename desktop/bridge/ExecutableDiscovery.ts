import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { DiscoveredCliBinary } from './LocalAgentBridge';
import { validateDiscoverCandidates } from '../ipc/channels';

export const DEFAULT_WINDOWS_CLI_CANDIDATES = [
  'codex',
  'claude',
  'gemini',
  'qwen',
  'gh',
  'cline',
  'roo',
  'amp',
  'opencode',
];

function execFilePromise(
  command: string,
  args: string[],
  timeoutMs = 2500
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 256 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const code = typeof (error as NodeJS.ErrnoException).code === 'number'
            ? Number((error as NodeJS.ErrnoException).code)
            : 1;
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: code });
          return;
        }
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: 0 });
      }
    );
  });
}

export interface ExecutableDiscoveryOptions {
  platform?: NodeJS.Platform;
  timeoutMs?: number;
  knownInstallDirs?: string[];
}

/**
 * Discovers real locally installed CLI executables using `where.exe` (Windows) or `which` (POSIX)
 * with `execFile` (`shell: false`). Never fabricates installed binaries when absent.
 */
export class ExecutableDiscovery {
  private readonly platform: NodeJS.Platform;
  private readonly timeoutMs: number;
  private readonly knownInstallDirs: string[];

  constructor(options: ExecutableDiscoveryOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.timeoutMs = options.timeoutMs ?? 2500;
    this.knownInstallDirs = options.knownInstallDirs ?? [];
  }

  private async resolveBinaryPath(candidate: string): Promise<string | null> {
    const locator = this.platform === 'win32' ? 'where.exe' : 'which';
    const lookup = await execFilePromise(locator, [candidate], this.timeoutMs);
    if (lookup.exitCode === 0 && lookup.stdout.trim()) {
      const firstMatch = lookup.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0 && fs.existsSync(line));
      if (firstMatch) return firstMatch;
    }

    // Fallback check strictly within configured local install directories
    const extensions = this.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
    for (const dir of this.knownInstallDirs) {
      for (const ext of extensions) {
        const candidatePath = path.resolve(dir, `${candidate}${ext}`);
        if (fs.existsSync(candidatePath)) {
          return candidatePath;
        }
      }
    }

    return null;
  }

  private async probeVersion(resolvedPath: string): Promise<string | null> {
    const res = await execFilePromise(resolvedPath, ['--version'], this.timeoutMs);
    const output = (res.stdout || res.stderr).trim();
    if (!output) return null;
    const firstLine = output.split(/\r?\n/)[0]?.trim() ?? '';
    return firstLine.slice(0, 120) || null;
  }

  async discover(candidates: string[] = DEFAULT_WINDOWS_CLI_CANDIDATES): Promise<DiscoveredCliBinary[]> {
    const validated = validateDiscoverCandidates(candidates);
    if (!validated.ok || !validated.data) {
      throw new Error(validated.error ?? 'Candidatos CLI inválidos.');
    }

    const now = new Date().toISOString();
    const results = await Promise.all(
      validated.data.map(async (name): Promise<DiscoveredCliBinary> => {
        const resolvedPath = await this.resolveBinaryPath(name);
        if (!resolvedPath) {
          return {
            agentSlug: name,
            executableName: name,
            installed: false,
            resolvedPath: null,
            detectedVersion: null,
            verifiedAt: now,
            note: 'Executável não localizado no PATH ou diretórios autorizados.',
          };
        }

        const detectedVersion = await this.probeVersion(resolvedPath);
        return {
          agentSlug: name,
          executableName: name,
          installed: true,
          resolvedPath,
          detectedVersion,
          verifiedAt: now,
        };
      })
    );

    return results;
  }
}
