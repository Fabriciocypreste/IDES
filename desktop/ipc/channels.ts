import type { PermissionKey } from '../../src/types/nexus';
import type { GitWorktreeSpec, SubprocessLaunchRequest } from '../bridge/LocalAgentBridge';

export const IPC_CHANNELS = {
  AUTH_HANDSHAKE: 'nexus:auth:handshake',
  CLI_DISCOVER: 'nexus:cli:discover',
  SUBPROCESS_LAUNCH: 'nexus:subprocess:launch',
  SUBPROCESS_CANCEL: 'nexus:subprocess:cancel',
  SUBPROCESS_CANCEL_SESSION: 'nexus:subprocess:cancel-session',
  SUBPROCESS_LIST_SESSIONS: 'nexus:subprocess:list-sessions',
  SUBPROCESS_STREAM_EVENT: 'nexus:subprocess:stream-event',
  WORKTREE_CREATE: 'nexus:worktree:create',
  WORKTREE_REMOVE: 'nexus:worktree:remove',
  VAULT_STORE_SECRET: 'nexus:vault:store-secret',
  VAULT_HAS_SECRET: 'nexus:vault:has-secret',
} as const;

export type IpcChannelName = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

const ALLOWED_CHANNELS = new Set<string>(Object.values(IPC_CHANNELS));
const SAFE_BINARY_NAME_RE = /^[a-zA-Z0-9._-]{1,40}$/;
const SAFE_ID_RE = /^[a-zA-Z0-9._:-]{1,96}$/;
const SAFE_BRANCH_RE = /^[a-zA-Z0-9._/-]{1,120}$/;
const SAFE_VAULT_KEY_RE = /^[a-zA-Z0-9._:-]{1,80}$/;
const SHELL_METACHAR_RE = /[;&|`$<>!]/;

const VALID_PERMISSIONS = new Set<PermissionKey>([
  'chat_only',
  'read_files',
  'write_files',
  'run_commands',
  'network_access',
  'git',
  'install_deps',
  'publish',
]);

export interface IpcValidationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function isAllowedIpcChannel(channel: string): channel is IpcChannelName {
  return ALLOWED_CHANNELS.has(channel);
}

export function validateDiscoverCandidates(raw: unknown): IpcValidationResult<string[]> {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 32) {
    return { ok: false, error: 'Lista de candidatos CLI deve conter entre 1 e 32 nomes.' };
  }
  const clean: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !SAFE_BINARY_NAME_RE.test(item.trim())) {
      return { ok: false, error: `Nome de executável inválido ou inseguro: "${String(item)}".` };
    }
    clean.push(item.trim());
  }
  return { ok: true, data: clean };
}

export function validateLaunchSubprocessRequest(raw: unknown): IpcValidationResult<SubprocessLaunchRequest> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Payload de subprocesso inválido.' };
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.requestId !== 'string' || !SAFE_ID_RE.test(r.requestId)) {
    return { ok: false, error: 'requestId inválido.' };
  }
  if (typeof r.sessionId !== 'string' || !SAFE_ID_RE.test(r.sessionId)) {
    return { ok: false, error: 'sessionId inválido.' };
  }
  if (typeof r.workingDirectory !== 'string' || !r.workingDirectory.trim() || r.workingDirectory.includes('\0')) {
    return { ok: false, error: 'workingDirectory obrigatório e sem caracteres nulos.' };
  }
  if (!Array.isArray(r.args) || r.args.length > 64) {
    return { ok: false, error: 'args deve ser um array com no máximo 64 argumentos.' };
  }
  const args: string[] = [];
  for (const arg of r.args) {
    if (typeof arg !== 'string' || arg.includes('\0') || arg.length > 2048) {
      return { ok: false, error: 'Argumento de subprocesso inválido.' };
    }
    args.push(arg);
  }
  if (!Array.isArray(r.grantedPermissions)) {
    return { ok: false, error: 'grantedPermissions deve ser um array.' };
  }
  const perms: PermissionKey[] = [];
  for (const p of r.grantedPermissions) {
    if (typeof p !== 'string' || !VALID_PERMISSIONS.has(p as PermissionKey)) {
      return { ok: false, error: `Permissão desconhecida: ${String(p)}` };
    }
    perms.push(p as PermissionKey);
  }

  const timeoutMs = Number(r.timeoutMs);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 500 || timeoutMs > 600_000) {
    return { ok: false, error: 'timeoutMs deve estar entre 500 e 600000 ms.' };
  }

  if (typeof r.agent !== 'object' || r.agent === null || Array.isArray(r.agent)) {
    return { ok: false, error: 'Metadados do agente ausentes.' };
  }
  const agent = r.agent as Record<string, unknown>;
  const execCandidate = typeof r.executablePath === 'string' && r.executablePath.trim()
    ? r.executablePath.trim()
    : typeof agent.executablePath === 'string'
      ? agent.executablePath.trim()
      : '';

  if (!execCandidate || execCandidate.includes('\0') || SHELL_METACHAR_RE.test(execCandidate)) {
    return { ok: false, error: 'executablePath inválido ou contendo metacaracteres de shell.' };
  }

  return {
    ok: true,
    data: {
      requestId: r.requestId,
      sessionId: r.sessionId,
      executablePath: execCandidate,
      agent: {
        id: typeof agent.id === 'string' ? agent.id : 'unknown',
        slug: typeof agent.slug === 'string' ? agent.slug : 'agent',
        name: typeof agent.name === 'string' ? agent.name : 'Agent',
        executablePath: execCandidate,
        integrationType: (typeof agent.integrationType === 'string' ? agent.integrationType : 'CLI') as SubprocessLaunchRequest['agent']['integrationType'],
        isSimulated: Boolean(agent.isSimulated),
      },
      args,
      workingDirectory: r.workingDirectory.trim(),
      grantedPermissions: perms,
      timeoutMs,
    },
  };
}

export function validateIdArg(raw: unknown, label: string): IpcValidationResult<string> {
  if (typeof raw !== 'string' || !SAFE_ID_RE.test(raw.trim())) {
    return { ok: false, error: `${label} inválido.` };
  }
  return { ok: true, data: raw.trim() };
}

export function validateWorktreeSpec(raw: unknown): IpcValidationResult<GitWorktreeSpec> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Especificação de worktree inválida.' };
  }
  const s = raw as Record<string, unknown>;
  if (
    typeof s.projectDirectory !== 'string' ||
    !s.projectDirectory.trim() ||
    s.projectDirectory.includes('\0') ||
    typeof s.worktreePath !== 'string' ||
    !s.worktreePath.trim() ||
    s.worktreePath.includes('\0') ||
    s.worktreePath.includes('..')
  ) {
    return { ok: false, error: 'Caminhos de worktree inválidos ou tentativa de traversal.' };
  }
  if (typeof s.agentSlug !== 'string' || !SAFE_BINARY_NAME_RE.test(s.agentSlug)) {
    return { ok: false, error: 'agentSlug inválido para worktree.' };
  }
  if (typeof s.branchName !== 'string' || !SAFE_BRANCH_RE.test(s.branchName) || s.branchName.includes('..')) {
    return { ok: false, error: 'branchName inválido para worktree.' };
  }
  return {
    ok: true,
    data: {
      projectDirectory: s.projectDirectory.trim(),
      agentSlug: s.agentSlug.trim(),
      branchName: s.branchName.trim(),
      worktreePath: s.worktreePath.trim(),
      readOnly: Boolean(s.readOnly),
    },
  };
}

export function validateVaultKey(raw: unknown): IpcValidationResult<string> {
  if (typeof raw !== 'string' || !SAFE_VAULT_KEY_RE.test(raw.trim())) {
    return { ok: false, error: 'Chave de cofre inválida.' };
  }
  return { ok: true, data: raw.trim() };
}
