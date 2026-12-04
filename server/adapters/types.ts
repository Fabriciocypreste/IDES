import type {
  AgentConnection,
  CollaborationMode,
  ConnectionStatus,
  MemoryEntry,
  ProjectRule,
} from '../../src/types/nexus';
import type { MessageAttachment, MessageType, ProtocolMessage } from '../../src/protocols/agentProtocol';

export interface AdapterDetectResult {
  installed: boolean;
  detectedPath: string | null;
  version: string | null;
  environmentNote: string;
}

export interface AdapterHealthResult {
  status: ConnectionStatus;
  latencyMs: number;
  message: string;
  isSimulated: boolean;
  checkedAt: string;
}

export interface AdapterSession {
  sessionId: string;
  agentId: string;
  conversationId: string;
  createdAt: string;
  resumed: boolean;
}

export interface AdapterSendRequest {
  session: AdapterSession;
  agent: AgentConnection;
  conversationId: string;
  projectName: string;
  mode: CollaborationMode;
  roleLabel: string;
  directive: string;
  messageType: MessageType;
  userPrompt: string;
  previousMessages: ProtocolMessage[];
  projectRules: ProjectRule[];
  relevantMemory: MemoryEntry[];
  participatingAgents: AgentConnection[];
  roundNumber: number;
  maxRounds: number;
  signal: AbortSignal;
}

export interface AdapterStreamChunk {
  delta: string;
  fullText: string;
  done: boolean;
  attachments?: MessageAttachment[];
  estimatedTokens?: number;
}

export interface AgentAdapter {
  readonly adapterType: 'mock' | 'cli' | 'api' | 'sdk' | 'custom';
  detect(agent: AgentConnection): Promise<AdapterDetectResult>;
  connect(agent: AgentConnection): Promise<{ connected: boolean; status: ConnectionStatus; note: string }>;
  disconnect(agent: AgentConnection): Promise<{ disconnected: boolean; status: ConnectionStatus }>;
  healthCheck(agent: AgentConnection): Promise<AdapterHealthResult>;
  createSession(agent: AgentConnection, conversationId: string): Promise<AdapterSession>;
  resumeSession(agent: AgentConnection, sessionId: string, conversationId: string): Promise<AdapterSession>;
  sendMessage(req: AdapterSendRequest): Promise<{ content: string; attachments: MessageAttachment[]; estimatedTokens: number }>;
  streamResponse(req: AdapterSendRequest): AsyncGenerator<AdapterStreamChunk, void, unknown>;
  cancel(sessionId: string): Promise<boolean>;
  getCapabilities(agent: AgentConnection): AgentConnection['capabilities'];
  getUsage(agent: AgentConnection): AgentConnection['usage'];
}
