import type {
  AgentConnection,
  ApprovalItem,
  ConversationRoom,
  KanbanTask,
  MemoryEntry,
  OrchestratorSettings,
  PersistenceHealth,
  ProjectFileEntry,
  ProjectWorkspace,
  SendMessagePayload,
  TerminalSession,
  WorkspaceSnapshot,
} from '../types/nexus';
import { bootstrapAuthSession, getApiUrl, getAuthHeaders } from './authSession';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly isPausedForApproval?: boolean;

  constructor(message: string, status: number, code?: string, isPausedForApproval?: boolean) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.isPausedForApproval = isPausedForApproval;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  await bootstrapAuthSession();
  const res = await fetch(getApiUrl(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      typeof data?.code === 'string' ? data.code : undefined,
      typeof data?.isPausedForApproval === 'boolean' ? data.isPausedForApproval : undefined
    );
  }
  return data as T;
}

export interface SendMessageResponse {
  userMessage: import('../protocols/agentProtocol').ProtocolMessage;
  plannedCount: number;
  disposition: 'started' | 'queued' | 'interrupted_and_started' | 'no_participants';
  queuePosition?: number;
}

export const apiClient = {
  getState: () => request<WorkspaceSnapshot>('/api/state'),
  resetState: () => request<WorkspaceSnapshot>('/api/state/reset', { method: 'POST' }),
  getPersistenceHealth: () => request<PersistenceHealth>('/api/persistence/health'),
  retryPersistence: () => request<PersistenceHealth>('/api/persistence/retry', { method: 'POST' }),

  createAgent: (payload: Partial<AgentConnection>) =>
    request<AgentConnection>('/api/agents', { method: 'POST', body: JSON.stringify(payload) }),
  updateAgent: (id: string, payload: Partial<AgentConnection>) =>
    request<AgentConnection>(`/api/agents/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAgent: (id: string) =>
    request<{ deleted: boolean }>(`/api/agents/${id}`, { method: 'DELETE' }),
  testAgent: (id: string) =>
    request<{ agent: AgentConnection; result: { status: string; latencyMs: number; message: string; isSimulated: boolean } }>(
      `/api/agents/${id}/test`,
      { method: 'POST' }
    ),

  createProject: (payload: Partial<ProjectWorkspace>) =>
    request<ProjectWorkspace>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  addProjectRule: (projectId: string, title: string, content: string) =>
    request<ProjectWorkspace>(`/api/projects/${projectId}/rules`, {
      method: 'POST',
      body: JSON.stringify({ title, content }),
    }),
  importProjectDocument: (projectId: string, filename: string, content: string) =>
    request<ProjectWorkspace>(`/api/projects/${projectId}/documents`, {
      method: 'POST',
      body: JSON.stringify({ filename, content }),
    }),

  createConversation: (payload: Partial<ConversationRoom>) =>
    request<ConversationRoom>('/api/conversations', { method: 'POST', body: JSON.stringify(payload) }),
  updateConversation: (id: string, payload: Partial<ConversationRoom>) =>
    request<ConversationRoom>(`/api/conversations/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteConversation: (id: string) =>
    request<{ deleted: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' }),
  sendMessage: (payload: SendMessagePayload) =>
    request<SendMessageResponse>(`/api/conversations/${payload.conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelConversation: (id: string) =>
    request<{ cancelled: boolean }>(`/api/conversations/${id}/cancel`, { method: 'POST' }),

  createTask: (payload: Partial<KanbanTask>) =>
    request<KanbanTask>('/api/tasks', { method: 'POST', body: JSON.stringify(payload) }),
  updateTask: (id: string, payload: Partial<KanbanTask>) =>
    request<KanbanTask>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteTask: (id: string) =>
    request<{ deleted: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),

  createMemory: (payload: Partial<MemoryEntry>) =>
    request<MemoryEntry>('/api/memory', { method: 'POST', body: JSON.stringify(payload) }),
  deleteMemory: (id: string, force = false) =>
    request<{ deleted: boolean }>(`/api/memory/${id}${force ? '?force=true' : ''}`, { method: 'DELETE' }),

  decideApproval: (id: string, decision: 'approved' | 'rejected') =>
    request<ApprovalItem>(`/api/approvals/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  revertFile: (id: string) =>
    request<ProjectFileEntry>(`/api/files/${id}/revert`, { method: 'POST' }),
  setFileLock: (id: string, writeLockAgentId: string | null) =>
    request<ProjectFileEntry>(`/api/files/${id}/lock`, {
      method: 'PATCH',
      body: JSON.stringify({ writeLockAgentId }),
    }),
  saveFile: (id: string, content: string) =>
    request<ProjectFileEntry>(`/api/files/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  createFile: (projectId: string, path: string, content: string) =>
    request<ProjectFileEntry>('/api/files', {
      method: 'POST',
      body: JSON.stringify({ projectId, path, content }),
    }),

  runTerminalCommand: (id: string, command: string) =>
    request<TerminalSession>(`/api/terminals/${id}/command`, {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),

  updateSettings: (patch: Partial<OrchestratorSettings>) =>
    request<OrchestratorSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
};
