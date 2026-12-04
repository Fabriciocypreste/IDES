import type {
  AuthMethod,
  CollaborationMode,
  IntegrationType,
  MemoryCategory,
  PermissionKey,
  TaskColumn,
} from '../../src/types/nexus';

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  errors?: string[];
}

const VALID_INTEGRATION_TYPES = new Set<IntegrationType>(['CLI', 'API', 'SDK', 'MCP', 'Extension', 'Custom']);
const VALID_AUTH_METHODS = new Set<AuthMethod>([
  'existing_subscription',
  'cli_oauth',
  'api_key_env',
  'ide_extension_bridge',
  'local_socket',
  'simulation_demo',
]);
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
const VALID_MODES = new Set<CollaborationMode>([
  'conversation',
  'team',
  'debate',
  'review',
  'battle',
  'consensus',
  'autonomous',
  'meeting',
]);
const VALID_COLUMNS = new Set<TaskColumn>([
  'pending',
  'planning',
  'in_progress',
  'in_review',
  'testing',
  'awaiting_approval',
  'done',
  'blocked',
]);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'critical']);
const VALID_MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'technical_decision',
  'constraint',
  'architecture',
  'test_result',
  'approved_solution',
  'identified_issue',
  'pending_task',
  'change_history',
  'document',
  'report',
  'preference',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown, maxLen: number): string | null {
  if (typeof v !== 'string') return null;
  return v.trim().slice(0, maxLen);
}

function asStringArray(v: unknown, maxItems = 50, maxLen = 120): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const item of v.slice(0, maxItems)) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim().slice(0, maxLen);
    if (trimmed) out.push(trimmed);
  }
  return out;
}

export function validatePermissionsArray(v: unknown): PermissionKey[] | null {
  if (!Array.isArray(v)) return null;
  const out: PermissionKey[] = [];
  for (const item of v) {
    if (typeof item !== 'string' || !VALID_PERMISSIONS.has(item as PermissionKey)) {
      return null;
    }
    if (!out.includes(item as PermissionKey)) out.push(item as PermissionKey);
  }
  return out;
}

export function validateCreateAgentBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  const name = asString(body.name, 80);
  if (!name) errors.push('Campo "name" é obrigatório (1-80 caracteres).');
  if (body.integrationType !== undefined && !VALID_INTEGRATION_TYPES.has(body.integrationType as IntegrationType)) {
    errors.push('Campo "integrationType" inválido.');
  }
  if (body.authMethod !== undefined && !VALID_AUTH_METHODS.has(body.authMethod as AuthMethod)) {
    errors.push('Campo "authMethod" inválido.');
  }
  if (body.permissions !== undefined && validatePermissionsArray(body.permissions) === null) {
    errors.push('Campo "permissions" contém permissão inválida.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export function validateUpdateAgentBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (body.name !== undefined && !asString(body.name, 80)) {
    errors.push('Campo "name" não pode ser vazio.');
  }
  if (body.integrationType !== undefined && !VALID_INTEGRATION_TYPES.has(body.integrationType as IntegrationType)) {
    errors.push('Campo "integrationType" inválido.');
  }
  if (body.authMethod !== undefined && !VALID_AUTH_METHODS.has(body.authMethod as AuthMethod)) {
    errors.push('Campo "authMethod" inválido.');
  }
  if (body.permissions !== undefined && validatePermissionsArray(body.permissions) === null) {
    errors.push('Campo "permissions" inválido.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export function validateCreateProjectBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (!asString(body.name, 80)) errors.push('Campo "name" do projeto é obrigatório.');
  if (body.permissions !== undefined && validatePermissionsArray(body.permissions) === null) {
    errors.push('Permissões do projeto inválidas.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export function validateCreateConversationBody(body: unknown): ValidationResult<{
  projectId: string;
  title: string;
  mode: CollaborationMode;
  participantIds: string[];
  leaderAgentId: string | null;
  useDeterministicOrchestrator: boolean;
  maxRounds?: number;
}> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  const projectId = asString(body.projectId, 80);
  if (!projectId) errors.push('Campo "projectId" é obrigatório.');
  const title = asString(body.title ?? 'Nova sala colaborativa', 120) || 'Nova sala colaborativa';
  const mode = (body.mode ?? 'conversation') as CollaborationMode;
  if (!VALID_MODES.has(mode)) errors.push('Modo de colaboração inválido.');
  const participantIds = body.participantIds === undefined ? [] : asStringArray(body.participantIds, 30, 80);
  if (participantIds === null) errors.push('Campo "participantIds" deve ser uma lista de IDs.');
  if (body.maxRounds !== undefined) {
    const n = Number(body.maxRounds);
    if (!Number.isFinite(n) || n < 1 || n > 12) errors.push('Campo "maxRounds" deve estar entre 1 e 12.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      projectId: projectId!,
      title,
      mode,
      participantIds: participantIds ?? [],
      leaderAgentId: typeof body.leaderAgentId === 'string' && body.leaderAgentId.trim() ? body.leaderAgentId.trim() : null,
      useDeterministicOrchestrator: body.useDeterministicOrchestrator !== false,
      maxRounds: body.maxRounds !== undefined ? Number(body.maxRounds) : undefined,
    },
  };
}

export function validateUpdateConversationBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (body.mode !== undefined && !VALID_MODES.has(body.mode as CollaborationMode)) {
    errors.push('Modo de colaboração inválido.');
  }
  if (body.participantIds !== undefined && asStringArray(body.participantIds, 30, 80) === null) {
    errors.push('Campo "participantIds" inválido.');
  }
  if (body.maxRounds !== undefined) {
    const n = Number(body.maxRounds);
    if (!Number.isFinite(n) || n < 1 || n > 12) errors.push('Campo "maxRounds" deve estar entre 1 e 12.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

const VALID_CONFLICT_STRATEGIES = new Set(['queue', 'interrupt', 'reject']);

export function validateSendMessageBody(body: unknown): ValidationResult<{
  content: string;
  attachments: unknown[];
  targetAgentIds?: string[];
  conflictStrategy?: 'queue' | 'interrupt' | 'reject';
}> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const content = asString(body.content, 12000);
  if (!content) return { ok: false, errors: ['A mensagem não pode estar vazia.'] };
  if (body.attachments !== undefined && !Array.isArray(body.attachments)) {
    return { ok: false, errors: ['Campo "attachments" deve ser um array.'] };
  }
  let targetAgentIds: string[] | undefined;
  if (body.targetAgentIds !== undefined) {
    const parsed = asStringArray(body.targetAgentIds, 30, 80);
    if (parsed === null) return { ok: false, errors: ['Campo "targetAgentIds" inválido.'] };
    targetAgentIds = parsed;
  }
  let conflictStrategy: 'queue' | 'interrupt' | 'reject' | undefined;
  if (body.conflictStrategy !== undefined) {
    if (typeof body.conflictStrategy !== 'string' || !VALID_CONFLICT_STRATEGIES.has(body.conflictStrategy)) {
      return { ok: false, errors: ['Campo "conflictStrategy" deve ser queue, interrupt ou reject.'] };
    }
    conflictStrategy = body.conflictStrategy as 'queue' | 'interrupt' | 'reject';
  }
  return {
    ok: true,
    data: {
      content,
      attachments: Array.isArray(body.attachments) ? body.attachments.slice(0, 10) : [],
      targetAgentIds,
      conflictStrategy,
    },
  };
}

export function validateTaskBody(body: unknown, requireCore = true): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (requireCore) {
    if (!asString(body.title, 140)) errors.push('Campo "title" é obrigatório.');
    if (!asString(body.projectId, 80)) errors.push('Campo "projectId" é obrigatório.');
  }
  if (body.column !== undefined && !VALID_COLUMNS.has(body.column as TaskColumn)) {
    errors.push('Coluna Kanban inválida.');
  }
  if (body.priority !== undefined && !VALID_PRIORITIES.has(String(body.priority))) {
    errors.push('Prioridade inválida.');
  }
  if (body.progress !== undefined) {
    const p = Number(body.progress);
    if (!Number.isFinite(p) || p < 0 || p > 100) errors.push('Progresso deve estar entre 0 e 100.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export function validateMemoryBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (!asString(body.title, 140)) errors.push('Campo "title" é obrigatório.');
  if (!asString(body.projectId, 80)) errors.push('Campo "projectId" é obrigatório.');
  if (body.category !== undefined && !VALID_MEMORY_CATEGORIES.has(body.category as MemoryCategory)) {
    errors.push('Categoria de memória inválida.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export function validateSettingsPatchBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!isRecord(body)) return { ok: false, errors: ['Corpo JSON inválido.'] };
  const errors: string[] = [];
  if (body.language !== undefined && body.language !== 'pt-BR' && body.language !== 'en-US') {
    errors.push('Idioma inválido.');
  }
  if (body.theme !== undefined && body.theme !== 'dark' && body.theme !== 'light') {
    errors.push('Tema inválido.');
  }
  if (body.maxRounds !== undefined) {
    const n = Number(body.maxRounds);
    if (!Number.isFinite(n) || n < 1 || n > 12) errors.push('maxRounds deve estar entre 1 e 12.');
  }
  if (body.timeoutMs !== undefined) {
    const n = Number(body.timeoutMs);
    if (!Number.isFinite(n) || n < 1000 || n > 300000) errors.push('timeoutMs deve estar entre 1000 e 300000.');
  }
  if (body.maxConcurrency !== undefined) {
    const n = Number(body.maxConcurrency);
    if (!Number.isFinite(n) || n < 1 || n > 16) errors.push('maxConcurrency deve estar entre 1 e 16.');
  }
  if (body.defaultPermissions !== undefined && validatePermissionsArray(body.defaultPermissions) === null) {
    errors.push('defaultPermissions inválido.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: body };
}

export type ValidatedWsClientFrame =
  | { type: 'auth:hello'; token: string }
  | {
      type: 'chat:send';
      payload: {
        conversationId: string;
        content: string;
        attachments?: unknown[];
        targetAgentIds?: string[];
        conflictStrategy?: 'queue' | 'interrupt' | 'reject';
      };
    }
  | { type: 'chat:cancel'; conversationId: string }
  | { type: 'approval:decision'; approvalId: string; decision: 'approved' | 'rejected' }
  | { type: 'state:request' };

export function validateWsClientFrame(raw: unknown): ValidationResult<ValidatedWsClientFrame> {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return { ok: false, errors: ['Frame WebSocket inválido: campo "type" ausente.'] };
  }
  switch (raw.type) {
    case 'auth:hello': {
      const token = asString(raw.token, 512);
      if (!token) return { ok: false, errors: ['auth:hello requer campo "token" não vazio.'] };
      return { ok: true, data: { type: 'auth:hello', token } };
    }
    case 'state:request':
      return { ok: true, data: { type: 'state:request' } };
    case 'chat:cancel': {
      const cid = asString(raw.conversationId, 80);
      if (!cid) return { ok: false, errors: ['chat:cancel requer conversationId válido.'] };
      return { ok: true, data: { type: 'chat:cancel', conversationId: cid } };
    }
    case 'approval:decision': {
      const aid = asString(raw.approvalId, 80);
      const decision = raw.decision;
      if (!aid || (decision !== 'approved' && decision !== 'rejected')) {
        return { ok: false, errors: ['approval:decision requer approvalId e decision (approved|rejected).'] };
      }
      return { ok: true, data: { type: 'approval:decision', approvalId: aid, decision } };
    }
    case 'chat:send': {
      if (!isRecord(raw.payload)) return { ok: false, errors: ['chat:send requer payload.'] };
      const cid = asString(raw.payload.conversationId, 80);
      const msgCheck = validateSendMessageBody(raw.payload);
      if (!cid || !msgCheck.ok || !msgCheck.data) {
        return { ok: false, errors: ['chat:send inválido.', ...(msgCheck.errors ?? [])] };
      }
      return {
        ok: true,
        data: {
          type: 'chat:send',
          payload: {
            conversationId: cid,
            content: msgCheck.data.content,
            attachments: msgCheck.data.attachments,
            targetAgentIds: msgCheck.data.targetAgentIds,
            conflictStrategy: msgCheck.data.conflictStrategy,
          },
        },
      };
    }
    default:
      return { ok: false, errors: [`Tipo de mensagem WebSocket não suportado: ${raw.type}`] };
  }
}
