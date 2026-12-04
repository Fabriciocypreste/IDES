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
  ProjectFileEntry,
  ProjectWorkspace,
  QueueItem,
  WorkspaceSnapshot,
} from '../../src/types/nexus';
import type { ProtocolMessage } from '../../src/protocols/agentProtocol';
import { createSeedState } from './seed';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const DEFAULT_STATE_FILE = path.join(DEFAULT_DATA_DIR, 'nexus-state.json');

export interface NexusStoreOptions {
  stateFilePath?: string;
  debounceMs?: number;
  inMemoryOnly?: boolean;
}

/**
 * Modular asynchronous atomic persistence store.
 * - Debounces bursts of mutations and serializes async writes via tmp + atomic rename
 *   so streaming chunks never block the Node.js event loop and crashes never corrupt JSON.
 * - Maintains a backup copy (.bak) for automatic recovery.
 * - Repository contract maps 1:1 to SQLite (better-sqlite3) for Desktop Electron builds.
 */
export class NexusStore {
  private state: WorkspaceSnapshot;
  private readonly stateFilePath: string;
  private readonly backupFilePath: string;
  private readonly debounceMs: number;
  private readonly inMemoryOnly: boolean;

  private dirty = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private queuesByConversation = new Map<string, QueueItem[]>();

  constructor(options: NexusStoreOptions = {}) {
    this.stateFilePath = options.stateFilePath ?? DEFAULT_STATE_FILE;
    this.backupFilePath = `${this.stateFilePath}.bak`;
    this.debounceMs = options.debounceMs ?? 120;
    this.inMemoryOnly = Boolean(options.inMemoryOnly);
    this.state = this.loadInitialState();
  }

  private tryReadJson(filePath: string): WorkspaceSnapshot | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as WorkspaceSnapshot;
      if (parsed && Array.isArray(parsed.projects) && Array.isArray(parsed.agents)) {
        parsed.queue = [];
        parsed.queuesByConversation = {};
        parsed.conversations = parsed.conversations.map((c) => ({
          ...c,
          isRunning: false,
          pausedForApprovalId: c.pausedForApprovalId ?? null,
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
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  }

  private loadInitialState(): WorkspaceSnapshot {
    if (!this.inMemoryOnly) {
      const primary = this.tryReadJson(this.stateFilePath);
      if (primary) return primary;
      const backup = this.tryReadJson(this.backupFilePath);
      if (backup) return backup;
    }
    const seed = createSeedState();
    seed.queuesByConversation = {};
    this.schedulePersist();
    return seed;
  }

  private schedulePersist(): void {
    if (this.inMemoryOnly) return;
    this.dirty = true;
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flush();
    }, this.debounceMs);
  }

  /**
   * Atomically flushes dirty state to disk using write-to-temp + rename, serialized cleanly.
   */
  flush(): Promise<void> {
    if (this.inMemoryOnly) return Promise.resolve();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (!this.dirty) return this.writeChain;
    this.dirty = false;

    // Snapshot without ephemeral active queue items
    const payload = JSON.stringify(
      {
        ...this.state,
        queue: [],
        queuesByConversation: {},
      },
      null,
      2
    );

    this.writeChain = this.writeChain
      .then(async () => {
        const dir = path.dirname(this.stateFilePath);
        await fsPromises.mkdir(dir, { recursive: true });
        const tmpFile = `${this.stateFilePath}.${process.pid}.${Date.now()}.tmp`;
        await fsPromises.writeFile(tmpFile, payload, 'utf-8');

        // Preserve previous valid state as backup before atomic replace
        if (fs.existsSync(this.stateFilePath)) {
          await fsPromises.copyFile(this.stateFilePath, this.backupFilePath).catch(() => {});
        }
        await fsPromises.rename(tmpFile, this.stateFilePath);
      })
      .catch(() => {
        // Non-fatal in read-only sandboxes
      });

    return this.writeChain;
  }

  save(): void {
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
