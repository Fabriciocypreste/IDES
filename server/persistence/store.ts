import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import type {
  AgentConnection,
  ApprovalItem,
  AuditLogEntry,
  ConversationRoom,
  KanbanTask,
  MemoryEntry,
  OrchestratorSettings,
  PersistenceHealth,
  ProjectFileEntry,
  ProjectWorkspace,
  QueueItem,
  WorkspaceSnapshot,
} from '../../src/types/nexus';
import type { ProtocolMessage } from '../../src/protocols/agentProtocol';
import { createSeedState } from './seed';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const DEFAULT_STATE_FILE = path.join(DEFAULT_DATA_DIR, 'nexus-state.json');

export interface PersistenceFsAdapter {
  mkdir: typeof fsPromises.mkdir;
  writeFile: typeof fsPromises.writeFile;
  copyFile: typeof fsPromises.copyFile;
  rename: typeof fsPromises.rename;
  unlink: typeof fsPromises.unlink;
}

export type PersistenceEventType =
  | 'persistence:saved'
  | 'persistence:retrying'
  | 'persistence:error'
  | 'persistence:recovered'
  | 'persistence:backup_restored';

export interface PersistenceEvent {
  type: PersistenceEventType;
  health: PersistenceHealth;
  message: string;
}

export interface NexusStoreOptions {
  stateFilePath?: string;
  debounceMs?: number;
  inMemoryOnly?: boolean;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fsAdapter?: Partial<PersistenceFsAdapter>;
}

/**
 * Modular asynchronous atomic persistence store with explicit failure tracking,
 * controlled exponential-backoff retries, orphan tmp cleanup, and backup recovery.
 * - Tracks mutationVersion vs persistedVersion so write failures never silently lose dirty state.
 * - Repository contract maps 1:1 to SQLite (better-sqlite3) for Desktop Electron builds.
 */
export class NexusStore {
  private state: WorkspaceSnapshot;
  private readonly stateFilePath: string;
  private readonly backupFilePath: string;
  private readonly debounceMs: number;
  private readonly inMemoryOnly: boolean;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly fsAdapter: PersistenceFsAdapter;

  private mutationVersion = 0;
  private persistedVersion = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private queuesByConversation = new Map<string, QueueItem[]>();
  private persistenceListeners = new Set<(event: PersistenceEvent) => void>();

  private health: PersistenceHealth;

  constructor(options: NexusStoreOptions = {}) {
    this.stateFilePath = options.stateFilePath ?? DEFAULT_STATE_FILE;
    this.backupFilePath = `${this.stateFilePath}.bak`;
    this.debounceMs = options.debounceMs ?? 120;
    this.inMemoryOnly = Boolean(options.inMemoryOnly);
    this.maxRetries = Math.max(0, options.maxRetries ?? 3);
    this.retryBaseDelayMs = Math.max(10, options.retryBaseDelayMs ?? 300);
    this.fsAdapter = {
      mkdir: options.fsAdapter?.mkdir ?? fsPromises.mkdir,
      writeFile: options.fsAdapter?.writeFile ?? fsPromises.writeFile,
      copyFile: options.fsAdapter?.copyFile ?? fsPromises.copyFile,
      rename: options.fsAdapter?.rename ?? fsPromises.rename,
      unlink: options.fsAdapter?.unlink ?? fsPromises.unlink,
    };

    this.health = {
      status: 'healthy',
      consecutiveFailures: 0,
      maxRetries: this.maxRetries,
      pendingMutations: false,
      lastSavedAt: null,
      lastError: null,
      recoveredFromBackup: false,
      nextRetryAt: null,
    };

    this.state = this.loadInitialState();
  }

  onPersistenceEvent(listener: (event: PersistenceEvent) => void): () => void {
    this.persistenceListeners.add(listener);
    return () => {
      this.persistenceListeners.delete(listener);
    };
  }

  getPersistenceHealth(): PersistenceHealth {
    return {
      ...this.health,
      pendingMutations: !this.inMemoryOnly && this.mutationVersion > this.persistedVersion,
    };
  }

  private emitPersistenceEvent(type: PersistenceEventType, message: string): void {
    const snapshotHealth = this.getPersistenceHealth();
    const payload: PersistenceEvent = { type, health: snapshotHealth, message };
    for (const listener of this.persistenceListeners) {
      try {
        listener(payload);
      } catch {
        // Isolate listener failures
      }
    }
  }

  private tryReadJson(filePath: string): { snapshot: WorkspaceSnapshot | null; error?: string } {
    try {
      if (!fs.existsSync(filePath)) return { snapshot: null };
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as WorkspaceSnapshot;
      if (parsed && Array.isArray(parsed.projects) && Array.isArray(parsed.agents)) {
        parsed.queue = [];
        parsed.queuesByConversation = {};
        parsed.conversations = parsed.conversations.map((c) => ({
          ...c,
          isRunning: false,
          pausedForApprovalId: c.pausedForApprovalId ?? null,
          pendingMessageCount: 0,
        }));
        parsed.agents = parsed.agents.map((a) => ({
          ...a,
          status:
            a.status === 'working' || a.status === 'awaiting_response'
              ? a.isSimulated
                ? 'simulation'
                : 'disconnected'
              : a.status,
        }));
        return { snapshot: parsed };
      }
      return { snapshot: null, error: 'Snapshot JSON estruturalmente inválido.' };
    } catch (err) {
      return {
        snapshot: null,
        error: err instanceof Error ? err.message : 'Erro ao ler snapshot JSON.',
      };
    }
  }

  private loadInitialState(): WorkspaceSnapshot {
    if (!this.inMemoryOnly) {
      const primary = this.tryReadJson(this.stateFilePath);
      if (primary.snapshot) {
        this.health.lastSavedAt = new Date().toISOString();
        return primary.snapshot;
      }

      const backup = this.tryReadJson(this.backupFilePath);
      if (backup.snapshot) {
        this.health.recoveredFromBackup = true;
        this.health.lastError = primary.error
          ? `Arquivo principal corrompido (${primary.error}); estado recuperado automaticamente do backup .bak.`
          : 'Arquivo principal ausente; estado recuperado automaticamente do backup .bak.';
        // Re-persist recovered state back to primary file
        this.mutationVersion += 1;
        this.schedulePersist();
        return backup.snapshot;
      }

      if (primary.error) {
        this.health.status = 'degraded';
        this.health.lastError = `Falha ao ler arquivo de estado (${primary.error}); inicializado com dados base.`;
      }
    }
    const seed = createSeedState();
    seed.queuesByConversation = {};
    this.mutationVersion += 1;
    this.schedulePersist();
    return seed;
  }

  private schedulePersist(): void {
    if (this.inMemoryOnly) return;
    this.health.pendingMutations = this.mutationVersion > this.persistedVersion;
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flush();
    }, this.debounceMs);
  }

  private scheduleRetry(): void {
    if (this.inMemoryOnly) return;
    if (this.retryTimer) return;
    if (this.health.consecutiveFailures > this.maxRetries) {
      this.health.status = 'degraded';
      this.health.nextRetryAt = null;
      this.emitPersistenceEvent(
        'persistence:error',
        `Persistência degradada após ${this.health.consecutiveFailures} falhas consecutivas: ${this.health.lastError ?? 'erro desconhecido'}`
      );
      return;
    }

    const delayMs = this.retryBaseDelayMs * Math.pow(2, Math.max(0, this.health.consecutiveFailures - 1));
    this.health.status = 'retrying';
    this.health.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
    this.emitPersistenceEvent(
      'persistence:retrying',
      `Falha ao salvar estado (${this.health.lastError ?? 'erro de E/S'}). Nova tentativa ${this.health.consecutiveFailures}/${this.maxRetries} em ${delayMs}ms.`
    );

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.health.nextRetryAt = null;
      void this.flush();
    }, delayMs);
  }

  /**
   * Manual recovery trigger (resets failure counter and forces an immediate atomic flush).
   */
  async retryPersistence(): Promise<PersistenceHealth> {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.health.nextRetryAt = null;
    if (this.mutationVersion <= this.persistedVersion) {
      this.mutationVersion += 1;
    }
    this.health.consecutiveFailures = 0;
    await this.flush();
    return this.getPersistenceHealth();
  }

  /**
   * Atomically flushes dirty state to disk using write-to-temp + backup + rename,
   * tracking failures cleanly and never losing dirty state if a write fails.
   */
  flush(): Promise<void> {
    if (this.inMemoryOnly) return Promise.resolve();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.mutationVersion <= this.persistedVersion) {
      return this.writeChain;
    }

    const targetVersion = this.mutationVersion;
    const payload = JSON.stringify(
      {
        ...this.state,
        queue: [],
        queuesByConversation: {},
        persistenceHealth: undefined,
      },
      null,
      2
    );

    this.writeChain = this.writeChain.then(async () => {
      let tmpFile: string | null = null;
      try {
        const dir = path.dirname(this.stateFilePath);
        await this.fsAdapter.mkdir(dir, { recursive: true });
        tmpFile = `${this.stateFilePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 6)}.tmp`;
        await this.fsAdapter.writeFile(tmpFile, payload, 'utf-8');

        // Preserve previous valid state as backup before atomic replace
        if (fs.existsSync(this.stateFilePath)) {
          await this.fsAdapter.copyFile(this.stateFilePath, this.backupFilePath).catch(() => {
            // Best-effort backup copy; do not fail primary atomic rename if .bak is busy
          });
        }
        await this.fsAdapter.rename(tmpFile, this.stateFilePath);
        tmpFile = null;

        const wasDegradedOrRetrying = this.health.status !== 'healthy' || this.health.consecutiveFailures > 0;
        this.persistedVersion = Math.max(this.persistedVersion, targetVersion);
        this.health.status = 'healthy';
        this.health.consecutiveFailures = 0;
        this.health.lastError = null;
        this.health.nextRetryAt = null;
        this.health.lastSavedAt = new Date().toISOString();
        this.health.pendingMutations = this.mutationVersion > this.persistedVersion;

        if (wasDegradedOrRetrying) {
          this.emitPersistenceEvent('persistence:recovered', 'Persistência local recuperada e sincronizada em disco.');
        } else {
          this.emitPersistenceEvent('persistence:saved', 'Estado salvo com sucesso.');
        }
      } catch (err) {
        if (tmpFile) {
          await this.fsAdapter.unlink(tmpFile).catch(() => {});
        }
        const message = err instanceof Error ? err.message : 'Erro desconhecido ao gravar estado em disco.';
        this.health.consecutiveFailures += 1;
        this.health.lastError = message;
        this.health.pendingMutations = true;
        this.scheduleRetry();
      }
    });

    return this.writeChain;
  }

  dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  save(): void {
    this.mutationVersion += 1;
    this.schedulePersist();
  }

  getSnapshot(): WorkspaceSnapshot {
    const queuesRecord: Record<string, QueueItem[]> = {};
    const flattened: QueueItem[] = [];
    for (const [convId, items] of this.queuesByConversation.entries()) {
      queuesRecord[convId] = [...items];
      flattened.push(...items);
    }
    this.state.queue = flattened;
    this.state.queuesByConversation = queuesRecord;
    this.state.persistenceHealth = this.getPersistenceHealth();
    return this.state;
  }

  resetToSeed(): WorkspaceSnapshot {
    this.queuesByConversation.clear();
    this.state = createSeedState();
    this.state.queuesByConversation = {};
    this.save();
    return this.getSnapshot();
  }

  importBackup(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
    this.queuesByConversation.clear();
    this.state = {
      ...snapshot,
      queue: [],
      queuesByConversation: {},
    };
    this.save();
    return this.getSnapshot();
  }

  // --- Per-Conversation Independent Queues ---
  getConversationQueue(conversationId: string): QueueItem[] {
    return [...(this.queuesByConversation.get(conversationId) ?? [])];
  }

  setConversationQueue(conversationId: string, items: QueueItem[]): QueueItem[] {
    if (items.length === 0) {
      this.queuesByConversation.delete(conversationId);
    } else {
      this.queuesByConversation.set(conversationId, [...items]);
    }
    return this.getSnapshot().queue;
  }

  // --- Agents / Connections ---
  getAgents(): AgentConnection[] {
    return this.state.agents;
  }

  getAgent(id: string): AgentConnection | undefined {
    return this.state.agents.find((a) => a.id === id);
  }

  upsertAgent(agent: AgentConnection): AgentConnection {
    const idx = this.state.agents.findIndex((a) => a.id === agent.id);
    if (idx >= 0) {
      this.state.agents[idx] = agent;
    } else {
      this.state.agents.push(agent);
    }
    this.save();
    return agent;
  }

  deleteAgent(id: string): boolean {
    const before = this.state.agents.length;
    this.state.agents = this.state.agents.filter((a) => a.id !== id);
    this.state.conversations.forEach((c) => {
      c.participantIds = c.participantIds.filter((pid) => pid !== id);
      if (c.leaderAgentId === id) c.leaderAgentId = c.participantIds[0] ?? null;
    });
    this.save();
    return this.state.agents.length < before;
  }

  // --- Projects ---
  getProjects(): ProjectWorkspace[] {
    return this.state.projects;
  }

  getProject(id: string): ProjectWorkspace | undefined {
    return this.state.projects.find((p) => p.id === id);
  }

  upsertProject(project: ProjectWorkspace): ProjectWorkspace {
    const idx = this.state.projects.findIndex((p) => p.id === project.id);
    if (idx >= 0) {
      this.state.projects[idx] = project;
    } else {
      this.state.projects.push(project);
    }
    this.save();
    return project;
  }

  // --- Conversations ---
  getConversation(id: string): ConversationRoom | undefined {
    return this.state.conversations.find((c) => c.id === id);
  }

  upsertConversation(conv: ConversationRoom): ConversationRoom {
    const idx = this.state.conversations.findIndex((c) => c.id === conv.id);
    if (idx >= 0) {
      this.state.conversations[idx] = conv;
    } else {
      this.state.conversations.unshift(conv);
    }
    this.save();
    return conv;
  }

  deleteConversation(id: string): boolean {
    const before = this.state.conversations.length;
    this.queuesByConversation.delete(id);
    this.state.conversations = this.state.conversations.filter((c) => c.id !== id);
    this.state.messages = this.state.messages.filter((m) => m.conversationId !== id);
    this.save();
    return this.state.conversations.length < before;
  }

  // --- Messages ---
  getMessagesForConversation(conversationId: string): ProtocolMessage[] {
    return this.state.messages.filter((m) => m.conversationId === conversationId);
  }

  addMessage(msg: ProtocolMessage): ProtocolMessage {
    const existing = this.state.messages.findIndex((m) => m.messageId === msg.messageId);
    if (existing >= 0) {
      this.state.messages[existing] = msg;
    } else {
      this.state.messages.push(msg);
    }
    this.save();
    return msg;
  }

  updateMessage(messageId: string, patch: Partial<ProtocolMessage>): ProtocolMessage | undefined {
    const idx = this.state.messages.findIndex((m) => m.messageId === messageId);
    if (idx < 0) return undefined;
    this.state.messages[idx] = { ...this.state.messages[idx], ...patch };
    this.save();
    return this.state.messages[idx];
  }

  // --- Tasks ---
  upsertTask(task: KanbanTask): KanbanTask {
    const idx = this.state.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) {
      this.state.tasks[idx] = task;
    } else {
      this.state.tasks.unshift(task);
    }
    this.save();
    return task;
  }

  deleteTask(id: string): boolean {
    const before = this.state.tasks.length;
    this.state.tasks = this.state.tasks.filter((t) => t.id !== id);
    this.save();
    return this.state.tasks.length < before;
  }

  // --- Memory ---
  upsertMemory(entry: MemoryEntry): MemoryEntry {
    const idx = this.state.memory.findIndex((m) => m.id === entry.id);
    if (idx >= 0) {
      this.state.memory[idx] = entry;
    } else {
      this.state.memory.unshift(entry);
    }
    this.save();
    return entry;
  }

  deleteMemory(id: string): boolean {
    const target = this.state.memory.find((m) => m.id === id);
    if (!target) return false;
    this.state.memory = this.state.memory.filter((m) => m.id !== id);
    this.save();
    return true;
  }

  // --- Approvals ---
  upsertApproval(item: ApprovalItem): ApprovalItem {
    const idx = this.state.approvals.findIndex((a) => a.id === item.id);
    if (idx >= 0) {
      this.state.approvals[idx] = item;
    } else {
      this.state.approvals.unshift(item);
    }
    this.save();
    return item;
  }

  // --- Files ---
  upsertFile(file: ProjectFileEntry): ProjectFileEntry {
    const idx = this.state.files.findIndex((f) => f.id === file.id);
    if (idx >= 0) {
      this.state.files[idx] = file;
    } else {
      this.state.files.push(file);
    }
    this.save();
    return file;
  }

  // --- Audit & Queue & Settings ---
  addAuditLog(entry: AuditLogEntry): AuditLogEntry {
    this.state.auditLogs.unshift(entry);
    if (this.state.auditLogs.length > 250) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 250);
    }
    this.save();
    return entry;
  }

  setQueue(items: QueueItem[]): void {
    this.queuesByConversation.clear();
    for (const item of items) {
      const list = this.queuesByConversation.get(item.conversationId) ?? [];
      list.push(item);
      this.queuesByConversation.set(item.conversationId, list);
    }
  }

  updateSettings(patch: Partial<OrchestratorSettings>): OrchestratorSettings {
    this.state.settings = { ...this.state.settings, ...patch };
    this.save();
    return this.state.settings;
  }
}

export const nexusStore = new NexusStore();
