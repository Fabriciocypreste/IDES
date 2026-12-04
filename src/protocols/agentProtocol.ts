export type MessageType =
  | 'user_message'
  | 'agent_response'
  | 'help_request'
  | 'review_request'
  | 'task_assignment'
  | 'task_result'
  | 'critique'
  | 'proposal'
  | 'approval_request'
  | 'approval_result'
  | 'tool_event'
  | 'error'
  | 'final_consensus';

export type MessageStatus =
  | 'queued'
  | 'streaming'
  | 'completed'
  | 'awaiting_approval'
  | 'cancelled'
  | 'error';

export interface MessageAttachment {
  id: string;
  name: string;
  kind: 'file' | 'diff' | 'report' | 'code';
  path?: string;
  language?: string;
  content: string;
  sizeBytes?: number;
}

export interface MessageReference {
  id: string;
  label: string;
  sourceType: 'file' | 'memory' | 'rule' | 'task' | 'message';
  refId: string;
}

export interface MessageMetadata {
  modelUsed: string;
  provider: string;
  latencyMs?: number;
  tokensEstimated?: number;
  roundNumber?: number;
  collaborationMode?: string;
  isSimulated: boolean;
  mentions?: string[];
  references?: MessageReference[];
  approvalId?: string;
  taskCreatedId?: string;
}

export interface ProtocolMessage {
  messageId: string;
  conversationId: string;
  taskId: string | null;
  senderId: string;
  senderName: string;
  senderRole: 'user' | 'agent' | 'orchestrator';
  recipientIds: string[];
  parentMessageId: string | null;
  messageType: MessageType;
  content: string;
  attachments: MessageAttachment[];
  timestamp: string;
  status: MessageStatus;
  metadata: MessageMetadata;
}

export const ALL_MESSAGE_TYPES: readonly MessageType[] = [
  'user_message',
  'agent_response',
  'help_request',
  'review_request',
  'task_assignment',
  'task_result',
  'critique',
  'proposal',
  'approval_request',
  'approval_result',
  'tool_event',
  'error',
  'final_consensus',
] as const;

export function validateProtocolMessage(msg: Partial<ProtocolMessage>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!msg.messageId || typeof msg.messageId !== 'string') errors.push('Missing messageId');
  if (!msg.conversationId || typeof msg.conversationId !== 'string') errors.push('Missing conversationId');
  if (!msg.senderId || typeof msg.senderId !== 'string') errors.push('Missing senderId');
  if (!Array.isArray(msg.recipientIds)) errors.push('recipientIds must be an array');
  if (!msg.messageType || !ALL_MESSAGE_TYPES.includes(msg.messageType)) {
    errors.push(`Invalid messageType: ${String(msg.messageType)}`);
  }
  if (typeof msg.content !== 'string') errors.push('content must be a string');
  if (!msg.timestamp || typeof msg.timestamp !== 'string') errors.push('Missing timestamp');
  return { valid: errors.length === 0, errors };
}
