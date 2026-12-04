import fs from 'fs';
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'nexus-state.json');

/**
 * Modular persistence layer.
 * Uses local JSON file storage in Web/Node mode with a clean repository interface
 * designed for 1:1 replacement by SQLite (better-sqlite3) in Electron Windows 11 desktop builds.
 */
class NexusStore {
  private state: WorkspaceSnapshot;

  constructor() {
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): WorkspaceSnapshot {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as WorkspaceSnapshot;
        if (parsed && Array.isArray(parsed.projects) && Array.isArray(parsed.agents)) {
          // Ensure runtime flags reset cleanly on boot
          parsed.queue = [];
          parsed.conversations = parsed.conversations.map((c) => ({ ...c, isRunning: false }));
          parsed.agents = parsed.agents.map((a) => ({
            ...a,
            status: a.status === 'working' || a.status === 'awaiting_response' ? (a.isSimulated ? 'simulation' : 'disconnected') : a.status,
          }));
          return parsed;
        }
      }
    } catch {
      // Fallback to fresh seed if file corrupted
    }
    const seed = createSeedState();
    this.persistToDisk(seed);
    return seed;
  }

  private persistToDisk(snapshot: WorkspaceSnapshot): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(snapshot, null, 2), 'utf-8');
    } catch {
      // Non-fatal in read-only sandboxes
    }
  }

  save(): void {
    this.persistToDisk(this.state);
  }

  getSnapshot(): WorkspaceSnapshot {
    return this.state;
  }

  resetToSeed(): WorkspaceSnapshot {
    this.state = createSeedState();
    this.save();
    return this.state;
  }

  importBackup(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
    this.state = {
      ...snapshot,
      queue: [],
    };
    this.save();
    return this.state;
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
    this.state.queue = items;
  }

  updateSettings(patch: Partial<OrchestratorSettings>): OrchestratorSettings {
    this.state.settings = { ...this.state.settings, ...patch };
    this.save();
    return this.state.settings;
  }
}

export const nexusStore = new NexusStore();
