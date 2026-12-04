import type { ProtocolMessage, MessageAttachment } from '../protocols/agentProtocol';

export type Language = 'pt-BR' | 'en-US';
export type ThemeMode = 'dark' | 'light';

export type NavSection =
  | 'dashboard'
  | 'chat'
  | 'projects'
  | 'agents'
  | 'connections'
  | 'tasks'
  | 'memory'
  | 'files'
  | 'terminals'
  | 'reports'
  | 'settings';

export type IntegrationType = 'CLI' | 'API' | 'SDK' | 'MCP' | 'Extension' | 'Custom';

export type AuthMethod =
  | 'existing_subscription'
  | 'cli_oauth'
  | 'api_key_env'
  | 'ide_extension_bridge'
  | 'local_socket'
  | 'simulation_demo';

export type ConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'working'
  | 'awaiting_response'
  | 'error'
  | 'auth_required'
  | 'not_installed'
  | 'simulation';

export type PermissionKey =
  | 'chat_only'
  | 'read_files'
  | 'write_files'
  | 'run_commands'
  | 'network_access'
  | 'git'
  | 'install_deps'
  | 'publish';

export type CollaborationMode =
  | 'conversation'
  | 'team'
  | 'debate'
  | 'review'
  | 'battle'
  | 'consensus'
  | 'autonomous'
  | 'meeting';

export type TaskColumn =
  | 'pending'
  | 'planning'
  | 'in_progress'
  | 'in_review'
  | 'testing'
  | 'awaiting_approval'
  | 'done'
  | 'blocked';

export type MemoryCategory =
  | 'technical_decision'
  | 'constraint'
  | 'architecture'
  | 'test_result'
  | 'approved_solution'
  | 'identified_issue'
  | 'pending_task'
  | 'change_history'
  | 'document'
  | 'report'
  | 'preference';

export interface AgentConnection {
  id: string;
  slug: string;
  name: string;
  logoCode: string;
  accentColor: string;
  provider: string;
  model: string;
  integrationType: IntegrationType;
  executablePath: string;
  customArgs: string;
  workingDirectory: string;
  authMethod: AuthMethod;
  permissions: PermissionKey[];
  specialty: string;
  description: string;
  status: ConnectionStatus;
  enabled: boolean;
  isSimulated: boolean;
  adapterType: 'mock' | 'cli' | 'api' | 'sdk' | 'custom';
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  usage: {
    requestsCount: number;
    estimatedTokens: number;
    isDemoMetric: boolean;
  };
  capabilities: {
    streaming: boolean;
    mentions: boolean;
    codeDiff: boolean;
    fileRead: boolean;
    fileWrite: boolean;
    mcpReady: boolean;
  };
}

export interface ProjectRule {
  id: string;
  title: string;
  content: string;
  locked: boolean;
  updatedAt: string;
}

export interface ProjectDocument {
  id: string;
  filename: string;
  kind: 'README' | 'AGENTS' | 'TECH_SPEC' | 'OTHER';
  content: string;
  importedAt: string;
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  description: string;
  localDirectory: string;
  gitRepository: string;
  activeBranch: string;
  availableAgentIds: string[];
  permanentRules: ProjectRule[];
  documents: ProjectDocument[];
  permissions: PermissionKey[];
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRoom {
  id: string;
  projectId: string;
  title: string;
  mode: CollaborationMode;
  participantIds: string[];
  leaderAgentId: string | null;
  useDeterministicOrchestrator: boolean;
  maxRounds: number;
  currentRound: number;
  isRunning: boolean;
  pausedForApprovalId?: string | null;
  pendingMessageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanTask {
  id: string;
  projectId: string;
  conversationId: string | null;
  title: string;
  description: string;
  column: TaskColumn;
  assigneeAgentId: string | null;
  participantAgentIds: string[];
  dependencies: string[];
  evidence: string[];
  modifiedFiles: string[];
  progress: number;
  resultSummary: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  createdAt: string;
  updatedAt: string;
}

export interface MemoryEntry {
  id: string;
  projectId: string;
  category: MemoryCategory;
  title: string;
  summary: string;
  content: string;
  sourceRef: string;
  authorId: string;
  authorName: string;
  protectedRule: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalItem {
  id: string;
  projectId: string;
  conversationId: string;
  messageId: string;
  requestedByAgentId: string;
  requestedByAgentName: string;
  actionType: 'write_files' | 'git_merge' | 'run_commands' | 'publish' | 'modify_rule';
  title: string;
  description: string;
  targetPath?: string;
  proposedDiff?: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
}

export interface ProjectFileEntry {
  id: string;
  projectId: string;
  path: string;
  language: string;
  content: string;
  previousContent: string;
  branch: string;
  worktreePath: string;
  writeLockAgentId: string | null;
  reviewingAgentIds: string[];
  lastModifiedBy: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  projectId: string | null;
  timestamp: string;
  actor: string;
  action: string;
  severity: 'info' | 'warning' | 'error';
  details: string;
}

export interface TerminalSession {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  mode: 'web_sandbox_preview' | 'desktop_bridge_required';
  lines: Array<{
    id: string;
    timestamp: string;
    stream: 'stdout' | 'stderr' | 'system';
    text: string;
  }>;
}

export interface QueueItem {
  id: string;
  conversationId: string;
  agentId: string;
  agentName: string;
  taskLabel: string;
  round: number;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'cancelled' | 'error';
}

export interface PersistenceHealth {
  status: 'healthy' | 'retrying' | 'degraded';
  consecutiveFailures: number;
  maxRetries: number;
  pendingMutations: boolean;
  lastSavedAt: string | null;
  lastError: string | null;
  recoveredFromBackup: boolean;
  nextRetryAt: string | null;
}

export interface OrchestratorSettings {
  language: Language;
  theme: ThemeMode;
  coordinatorAgentId: string | null;
  useDeterministicByDefault: boolean;
  defaultModel: string;
  maxRounds: number;
  timeoutMs: number;
  maxConcurrency: number;
  tokenBudgetPerSession: number;
  authorizedDirectories: string[];
  defaultPermissions: PermissionKey[];
  requireApprovalForWrite: boolean;
  requireApprovalForMergeDeploy: boolean;
  requireApprovalForCommands: boolean;
  historyRetentionDays: number;
}

export interface WorkspaceSnapshot {
  environment: 'web_cloud_demo' | 'desktop_electron';
  projects: ProjectWorkspace[];
  agents: AgentConnection[];
  conversations: ConversationRoom[];
  messages: ProtocolMessage[];
  tasks: KanbanTask[];
  memory: MemoryEntry[];
  approvals: ApprovalItem[];
  files: ProjectFileEntry[];
  terminals: TerminalSession[];
  auditLogs: AuditLogEntry[];
  queue: QueueItem[];
  queuesByConversation?: Record<string, QueueItem[]>;
  persistenceHealth?: PersistenceHealth;
  settings: OrchestratorSettings;
}

export type MessageConflictStrategy = 'queue' | 'interrupt' | 'reject';

export interface SendMessagePayload {
  conversationId: string;
  content: string;
  attachments?: MessageAttachment[];
  targetAgentIds?: string[];
  conflictStrategy?: MessageConflictStrategy;
}

export type WsEvent =
  | { type: 'auth:ok'; payload: { authenticated: boolean } }
  | { type: 'state:init'; payload: WorkspaceSnapshot }
  | { type: 'state:sync'; payload: Partial<WorkspaceSnapshot> }
  | { type: 'message:created'; payload: ProtocolMessage }
  | { type: 'message:stream'; payload: { messageId: string; conversationId: string; delta: string; content: string } }
  | { type: 'message:updated'; payload: ProtocolMessage }
  | { type: 'agent:status'; payload: { agentId: string; status: ConnectionStatus; lastLatencyMs?: number | null } }
  | { type: 'conversation:updated'; payload: ConversationRoom }
  | { type: 'queue:updated'; payload: QueueItem[]; conversationId?: string }
  | { type: 'approval:updated'; payload: ApprovalItem }
  | { type: 'task:updated'; payload: KanbanTask }
  | { type: 'audit:created'; payload: AuditLogEntry }
  | { type: 'persistence:status'; payload: PersistenceHealth }
  | { type: 'ws:error'; payload: { message: string; details?: string[] } };
