import crypto from 'crypto';
import { EventEmitter } from 'events';
import type {
  ApprovalItem,
  AuditLogEntry,
  ConnectionStatus,
  QueueItem,
  SendMessagePayload,
  WsEvent,
} from '../../src/types/nexus';
import type { ProtocolMessage } from '../../src/protocols/agentProtocol';
import {
  checkLoopAndLimits,
  extractAgentRoutingIntents,
  isolateProjectContext,
  parseMentions,
  planCollaborationTurns,
  type PlannedTurn,
} from '../../src/orchestrator/routing';
import { AdapterRegistry, adapterRegistry } from '../adapters/registry';
import { NexusStore, nexusStore } from '../persistence/store';
import { redactSecrets, sanitizeText } from '../security/guard';

type BroadcastFn = (event: WsEvent) => void;

export type OrchestratorEventName =
  | 'prompt:received'
  | 'message:queued'
  | 'turn:enqueued'
  | 'turn:started'
  | 'turn:completed'
  | 'handoff:requested'
  | 'approval:paused'
  | 'approval:resumed'
  | 'approval:rejected'
  | 'conversation:cancelled'
  | 'conversation:error'
  | 'conversation:completed';

export class ConversationBusyError extends Error {
  readonly code = 'CONVERSATION_BUSY';
  readonly statusCode = 409;
  readonly conversationId: string;
  readonly isPausedForApproval: boolean;

  constructor(conversationId: string, isPausedForApproval: boolean) {
    super(
      isPausedForApproval
        ? 'A conversa aguarda aprovação humana. Escolha enfileirar a nova mensagem ou interromper o fluxo atual.'
        : 'A conversa já possui uma execução em andamento. Escolha enfileirar ou interromper a tarefa atual.'
    );
    this.name = 'ConversationBusyError';
    this.conversationId = conversationId;
    this.isPausedForApproval = isPausedForApproval;
  }
}

export interface HandleUserMessageResult {
  userMessage: ProtocolMessage;
  plannedCount: number;
  disposition: 'started' | 'queued' | 'interrupted_and_started' | 'no_participants';
  queuePosition?: number;
}

interface ActiveRun {
  runId: string;
  controller: AbortController;
  promise: Promise<void>;
  cancelReason: 'user' | 'timeout' | 'replaced' | null;
}

interface QueuedUserMessage {
  userMessage: ProtocolMessage;
  targetAgentIds?: string[];
}

interface PausedExecutionCheckpoint {
  approvalId: string;
  conversationId: string;
  projectId: string;
  userMessage: ProtocolMessage;
  remainingTurns: PlannedTurn[];
  completedQueueItems: QueueItem[];
  parentMessageId: string;
  lastSenderId: string;
  edgeCounts: Map<string, number>;
  maxRounds: number;
}

class ConcurrencySemaphore {
  private active = 0;
  private waiters: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    signal?: AbortSignal;
    onAbort?: () => void;
  }> = [];

  get activeCount(): number {
    return this.active;
  }

  async acquire(limit: number, signal?: AbortSignal): Promise<void> {
    const safeLimit = Math.max(1, limit);
    if (signal?.aborted) {
      throw new Error('ABORTED');
    }
    if (this.active < safeLimit) {
      this.active += 1;
      return;
    }

    return new Promise<void>((resolve, reject) => {
      const waiter: (typeof this.waiters)[number] = { resolve, reject, signal };
      if (signal) {
        const onAbort = () => {
          const idx = this.waiters.indexOf(waiter);
          if (idx >= 0) {
            this.waiters.splice(idx, 1);
          }
          reject(new Error('ABORTED'));
        };
        waiter.onAbort = onAbort;
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.waiters.push(waiter);
    });
  }

  release(limit: number): void {
    this.active = Math.max(0, this.active - 1);
    const safeLimit = Math.max(1, limit);
    while (this.active < safeLimit && this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      if (next.signal && next.onAbort) {
        next.signal.removeEventListener('abort', next.onAbort);
      }
      if (next.signal?.aborted) {
        next.reject(new Error('ABORTED'));
        continue;
      }
      this.active += 1;
      next.resolve();
    }
  }
}

export class CentralOrchestrator {
  private readonly broadcast: BroadcastFn;
  private readonly store: NexusStore;
  private readonly registry: AdapterRegistry;
  private readonly eventBus = new EventEmitter();
  private readonly semaphore = new ConcurrencySemaphore();

  private activeRuns = new Map<string, ActiveRun>();
  private pendingMessagesByConv = new Map<string, QueuedUserMessage[]>();
  private pausedCheckpoints = new Map<string, PausedExecutionCheckpoint>(); // keyed by approvalId
  private sessions = new Map<string, string>(); // key: `${conversationId}:${agentId}` -> sessionId
  private runSequence = 0;

  constructor(
    broadcast: BroadcastFn,
    store: NexusStore = nexusStore,
    registry: AdapterRegistry = adapterRegistry
  ) {
    this.broadcast = broadcast;
    this.store = store;
    this.registry = registry;
  }

  onEvent(eventName: OrchestratorEventName, listener: (payload: Record<string, unknown>) => void): () => void {
    this.eventBus.on(eventName, listener);
    return () => {
      this.eventBus.off(eventName, listener);
    };
  }

  private emitLifecycle(eventName: OrchestratorEventName, payload: Record<string, unknown>): void {
    this.eventBus.emit(eventName, payload);
  }

  getActiveConcurrency(): number {
    return this.semaphore.activeCount;
  }

  getPendingCheckpointCount(): number {
    return this.pausedCheckpoints.size;
  }

  getPendingMessageCount(conversationId: string): number {
    return this.pendingMessagesByConv.get(conversationId)?.length ?? 0;
  }

  private syncConversationPendingCount(conversationId: string): void {
    const conv = this.store.getConversation(conversationId);
    if (!conv) return;
    conv.pendingMessageCount = this.getPendingMessageCount(conversationId);
    conv.updatedAt = new Date().toISOString();
    this.store.upsertConversation(conv);
    this.broadcast({ type: 'conversation:updated', payload: conv });
  }

  async waitForConversationIdle(conversationId: string): Promise<void> {
    // Loop because a completed run may immediately launch the next queued user message
    while (true) {
      const active = this.activeRuns.get(conversationId);
      if (!active) break;
      await active.promise.catch(() => {});
    }
  }

  private emitAudit(
    projectId: string | null,
    actor: string,
    action: string,
    severity: AuditLogEntry['severity'],
    details: string
  ) {
    const entry: AuditLogEntry = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId,
      timestamp: new Date().toISOString(),
      actor,
      action,
      severity,
      details: redactSecrets(details),
    };
    this.store.addAuditLog(entry);
    this.broadcast({ type: 'audit:created', payload: entry });
  }

  private setAgentStatus(agentId: string, status: ConnectionStatus, latencyMs?: number | null) {
    const agent = this.store.getAgent(agentId);
    if (!agent) return;
    agent.status = status;
    if (typeof latencyMs !== 'undefined') {
      agent.lastLatencyMs = latencyMs;
    }
    this.store.upsertAgent(agent);
    this.broadcast({ type: 'agent:status', payload: { agentId, status, lastLatencyMs: agent.lastLatencyMs } });
  }

  private updateConversationQueue(conversationId: string, items: QueueItem[]) {
    const combinedQueue = this.store.setConversationQueue(conversationId, items);
    this.broadcast({ type: 'queue:updated', payload: combinedQueue, conversationId });
  }

  private hasActivePausedCheckpoint(conversationId: string): boolean {
    for (const cp of this.pausedCheckpoints.values()) {
      if (cp.conversationId === conversationId) return true;
    }
    return false;
  }

  cancelConversation(
    conversationId: string,
    reason: 'user' | 'timeout' | 'replaced' = 'user',
    options?: { clearPendingMessages?: boolean }
  ): boolean {
    const activeRun = this.activeRuns.get(conversationId);
    const conv = this.store.getConversation(conversationId);
    let cancelledAnything = false;

    if (activeRun) {
      activeRun.cancelReason = reason;
      activeRun.controller.abort();
      cancelledAnything = true;
    }

    // Discard any paused approval checkpoints bound to this conversation
    for (const [approvalId, cp] of this.pausedCheckpoints.entries()) {
      if (cp.conversationId === conversationId) {
        this.pausedCheckpoints.delete(approvalId);
        cancelledAnything = true;
      }
    }

    const shouldClearPending = options?.clearPendingMessages ?? reason !== 'replaced';
    if (shouldClearPending && (this.pendingMessagesByConv.get(conversationId)?.length ?? 0) > 0) {
      this.pendingMessagesByConv.delete(conversationId);
      cancelledAnything = true;
    }

    if (conv) {
      conv.isRunning = false;
      conv.pausedForApprovalId = null;
      conv.pendingMessageCount = this.getPendingMessageCount(conversationId);
      conv.updatedAt = new Date().toISOString();
      this.store.upsertConversation(conv);
      this.broadcast({ type: 'conversation:updated', payload: conv });
      if (reason !== 'replaced') {
        this.emitAudit(
          conv.projectId,
          reason === 'timeout' ? 'Orquestrador Central' : 'Usuário',
          reason === 'timeout' ? 'orchestrator.timeout' : 'orchestrator.cancelled',
          'warning',
          reason === 'timeout'
            ? `Timeout atingido na conversa "${conv.title}".`
            : `Execução cancelada na conversa "${conv.title}".`
        );
      }
    }

    const currentQueue = this.store.getConversationQueue(conversationId);
    if (currentQueue.length > 0) {
      const updatedQueue = currentQueue.map((q) =>
        q.status === 'queued' || q.status === 'running' || q.status === 'paused'
          ? { ...q, status: 'cancelled' as const }
          : q
      );
      this.updateConversationQueue(conversationId, updatedQueue);
    }

    if (cancelledAnything) {
      this.emitLifecycle('conversation:cancelled', { conversationId, reason });
    }
    return cancelledAnything;
  }

  async handleUserMessage(payload: SendMessagePayload): Promise<HandleUserMessageResult> {
    const conv = this.store.getConversation(payload.conversationId);
    if (!conv) {
      throw new Error('Conversa não encontrada.');
    }
    const project = this.store.getProject(conv.projectId);
    if (!project) {
      throw new Error('Projeto da conversa não encontrado.');
    }

    const cleanContent = sanitizeText(payload.content, 12000);
    if (!cleanContent) {
      throw new Error('A mensagem não pode estar vazia.');
    }

    const strategy = payload.conflictStrategy ?? 'queue';
    const existingRun = this.activeRuns.get(conv.id);
    const isPaused = Boolean(conv.pausedForApprovalId) || this.hasActivePausedCheckpoint(conv.id);
    const isBusy = Boolean(existingRun) || isPaused;

    // Explicit conflict handling: NEVER silently cancel an in-flight or paused task.
    if (isBusy) {
      if (strategy === 'reject') {
        throw new ConversationBusyError(conv.id, isPaused);
      }

      if (strategy === 'queue') {
        const allAgents = this.store.getAgents();
        const maxRounds = Math.min(conv.maxRounds, this.store.getSnapshot().settings.maxRounds);
        const { turns, parsedMentions } = planCollaborationTurns({
          mode: conv.mode,
          participantIds: conv.participantIds,
          allAgents,
          leaderAgentId: conv.leaderAgentId,
          content: cleanContent,
          maxRounds,
          explicitTargetIds: payload.targetAgentIds,
        });

        const queuedMessage: ProtocolMessage = {
          messageId: `msg-${crypto.randomUUID().slice(0, 10)}`,
          conversationId: conv.id,
          taskId: null,
          senderId: 'user',
          senderName: 'Você',
          senderRole: 'user',
          recipientIds: turns.length > 0 ? Array.from(new Set(turns.map((t) => t.agentId))) : conv.participantIds,
          parentMessageId: null,
          messageType: 'user_message',
          content: cleanContent,
          attachments: payload.attachments ?? [],
          timestamp: new Date().toISOString(),
          status: 'queued',
          metadata: {
            modelUsed: 'human',
            provider: 'User',
            isSimulated: false,
            mentions: parsedMentions.mentionedAgentIds,
            collaborationMode: conv.mode,
          },
        };

        this.store.addMessage(queuedMessage);
        this.broadcast({ type: 'message:created', payload: queuedMessage });

        const list = this.pendingMessagesByConv.get(conv.id) ?? [];
        list.push({ userMessage: queuedMessage, targetAgentIds: payload.targetAgentIds });
        this.pendingMessagesByConv.set(conv.id, list);
        this.syncConversationPendingCount(conv.id);

        this.emitAudit(
          project.id,
          'Orquestrador Central',
          'orchestrator.message_queued',
          'info',
          `Nova mensagem enfileirada na posição #${list.length} sem interromper a execução atual em "${conv.title}".`
        );
        this.emitLifecycle('message:queued', {
          conversationId: conv.id,
          messageId: queuedMessage.messageId,
          queuePosition: list.length,
        });

        return {
          userMessage: queuedMessage,
          plannedCount: turns.length,
          disposition: 'queued',
          queuePosition: list.length,
        };
      }

      // strategy === 'interrupt': explicitly cancel and wait for clean teardown before launching new run
      this.cancelConversation(conv.id, 'replaced', { clearPendingMessages: false });
      if (existingRun) {
        await existingRun.promise.catch(() => {});
      }
    }

    return this.startUserMessageRun(conv.id, {
      content: cleanContent,
      attachments: payload.attachments ?? [],
      targetAgentIds: payload.targetAgentIds,
      wasInterrupted: isBusy && strategy === 'interrupt',
    });
  }

  private startUserMessageRun(
    conversationId: string,
    opts: {
      existingMessage?: ProtocolMessage;
      content: string;
      attachments: SendMessagePayload['attachments'];
      targetAgentIds?: string[];
      wasInterrupted: boolean;
    }
  ): HandleUserMessageResult {
    const conv = this.store.getConversation(conversationId);
    if (!conv) {
      throw new Error('Conversa não encontrada.');
    }
    const project = this.store.getProject(conv.projectId);
    if (!project) {
      throw new Error('Projeto da conversa não encontrado.');
    }

    const allAgents = this.store.getAgents();
    const maxRounds = Math.min(conv.maxRounds, this.store.getSnapshot().settings.maxRounds);
    const { turns, parsedMentions } = planCollaborationTurns({
      mode: conv.mode,
      participantIds: conv.participantIds,
      allAgents,
      leaderAgentId: conv.leaderAgentId,
      content: opts.content,
      maxRounds,
      explicitTargetIds: opts.targetAgentIds,
    });

    let userMessage: ProtocolMessage;
    if (opts.existingMessage) {
      const updated = this.store.updateMessage(opts.existingMessage.messageId, {
        status: 'completed',
        recipientIds: turns.length > 0 ? Array.from(new Set(turns.map((t) => t.agentId))) : conv.participantIds,
      });
      userMessage = updated ?? { ...opts.existingMessage, status: 'completed' };
      this.broadcast({ type: 'message:updated', payload: userMessage });
    } else {
      userMessage = {
        messageId: `msg-${crypto.randomUUID().slice(0, 10)}`,
        conversationId: conv.id,
        taskId: null,
        senderId: 'user',
        senderName: 'Você',
        senderRole: 'user',
        recipientIds: turns.length > 0 ? Array.from(new Set(turns.map((t) => t.agentId))) : conv.participantIds,
        parentMessageId: null,
        messageType: 'user_message',
        content: opts.content,
        attachments: opts.attachments ?? [],
        timestamp: new Date().toISOString(),
        status: 'completed',
        metadata: {
          modelUsed: 'human',
          provider: 'User',
          isSimulated: false,
          mentions: parsedMentions.mentionedAgentIds,
          collaborationMode: conv.mode,
        },
      };
      this.store.addMessage(userMessage);
      this.broadcast({ type: 'message:created', payload: userMessage });
    }

    this.emitLifecycle('prompt:received', {
      conversationId: conv.id,
      projectId: project.id,
      messageId: userMessage.messageId,
      plannedTurns: turns.length,
    });

    // Notify if user mentioned an agent that is NOT selected in this conversation
    if (parsedMentions.excludedNonParticipants.length > 0) {
      const notice: ProtocolMessage = {
        messageId: `msg-${crypto.randomUUID().slice(0, 10)}`,
        conversationId: conv.id,
        taskId: null,
        senderId: 'orchestrator',
        senderName: 'Orquestrador Central',
        senderRole: 'orchestrator',
        recipientIds: ['user'],
        parentMessageId: userMessage.messageId,
        messageType: 'tool_event',
        content: `Menção ignorada por regra de participantes: **${parsedMentions.excludedNonParticipants.join(', ')}** não está selecionado nesta sala. Adicione o agente aos participantes caso deseje incluí-lo.`,
        attachments: [],
        timestamp: new Date().toISOString(),
        status: 'completed',
        metadata: {
          modelUsed: 'deterministic-router',
          provider: 'Cypreste Nexus',
          isSimulated: false,
        },
      };
      this.store.addMessage(notice);
      this.broadcast({ type: 'message:created', payload: notice });
    }

    if (turns.length === 0) {
      const emptyNotice: ProtocolMessage = {
        messageId: `msg-${crypto.randomUUID().slice(0, 10)}`,
        conversationId: conv.id,
        taskId: null,
        senderId: 'orchestrator',
        senderName: 'Orquestrador Central',
        senderRole: 'orchestrator',
        recipientIds: ['user'],
        parentMessageId: userMessage.messageId,
        messageType: 'error',
        content:
          'Nenhum agente participante ativo está selecionado nesta conversa. Selecione ao menos um agente acima para iniciar a colaboração.',
        attachments: [],
        timestamp: new Date().toISOString(),
        status: 'error',
        metadata: {
          modelUsed: 'deterministic-router',
          provider: 'Cypreste Nexus',
          isSimulated: false,
        },
      };
      this.store.addMessage(emptyNotice);
      this.broadcast({ type: 'message:created', payload: emptyNotice });
      return { userMessage, plannedCount: 0, disposition: 'no_participants' };
    }

    this.launchExecution(conv.id, {
      userMessage,
      turns,
      priorCompletedQueue: [],
      parentMessageId: userMessage.messageId,
      lastSenderId: 'user',
      edgeCounts: new Map<string, number>(),
      maxRounds,
      allowDynamicHandoffs: true,
    });

    return {
      userMessage,
      plannedCount: turns.length,
      disposition: opts.wasInterrupted ? 'interrupted_and_started' : 'started',
    };
  }

  private drainNextQueuedMessage(conversationId: string): void {
    // Only drain when room is genuinely idle and not awaiting approval
    if (this.activeRuns.has(conversationId) || this.hasActivePausedCheckpoint(conversationId)) {
      return;
    }
    const queue = this.pendingMessagesByConv.get(conversationId);
    if (!queue || queue.length === 0) return;

    const next = queue.shift()!;
    if (queue.length === 0) {
      this.pendingMessagesByConv.delete(conversationId);
    }
    this.syncConversationPendingCount(conversationId);

    const conv = this.store.getConversation(conversationId);
    if (!conv) return;

    this.startUserMessageRun(conversationId, {
      existingMessage: next.userMessage,
      content: next.userMessage.content,
      attachments: next.userMessage.attachments,
      targetAgentIds: next.targetAgentIds,
      wasInterrupted: false,
    });
  }

  private launchExecution(
    conversationId: string,
    params: {
      userMessage: ProtocolMessage;
      turns: PlannedTurn[];
      priorCompletedQueue: QueueItem[];
      parentMessageId: string;
      lastSenderId: string;
      edgeCounts: Map<string, number>;
      maxRounds: number;
      allowDynamicHandoffs: boolean;
    }
  ): Promise<void> {
    const runId = `run-${++this.runSequence}-${crypto.randomUUID().slice(0, 6)}`;
    const controller = new AbortController();
    const runEntry: ActiveRun = {
      runId,
      controller,
      promise: Promise.resolve(),
      cancelReason: null,
    };

    const runPromise = this.executeTurnQueue(conversationId, runEntry, params);
    runEntry.promise = runPromise;
    this.activeRuns.set(conversationId, runEntry);
    return runPromise;
  }

  private async executeTurnQueue(
    conversationId: string,
    runEntry: ActiveRun,
    params: {
      userMessage: ProtocolMessage;
      turns: PlannedTurn[];
      priorCompletedQueue: QueueItem[];
      parentMessageId: string;
      lastSenderId: string;
      edgeCounts: Map<string, number>;
      maxRounds: number;
      allowDynamicHandoffs: boolean;
    }
  ): Promise<void> {
    const conv = this.store.getConversation(conversationId);
    if (!conv) return;
    const project = this.store.getProject(conv.projectId);
    if (!project) return;

    const { controller, runId } = runEntry;

    const settings = this.store.getSnapshot().settings;
    const timeoutMs = Math.max(1500, settings.timeoutMs);
    const timeoutTimer = setTimeout(() => {
      if (!controller.signal.aborted) {
        runEntry.cancelReason = 'timeout';
        controller.abort();
      }
    }, timeoutMs);

    conv.isRunning = true;
    conv.pausedForApprovalId = null;
    conv.pendingMessageCount = this.getPendingMessageCount(conversationId);
    conv.updatedAt = new Date().toISOString();
    this.store.upsertConversation(conv);
    this.broadcast({ type: 'conversation:updated', payload: conv });

    const allAgents = this.store.getAgents();
    const participatingAgents = conv.participantIds
      .map((id) => allAgents.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));

    // Strictly isolate context to this conversation's project only
    const isolated = isolateProjectContext(
      project.id,
      this.store.getSnapshot().memory,
      project.permanentRules
    );

    const turnsQueue: PlannedTurn[] = [...params.turns];
    const queueItems: QueueItem[] = [
      ...params.priorCompletedQueue,
      ...turnsQueue.map((t, idx) => {
        const ag = this.store.getAgent(t.agentId);
        return {
          id: `q-${conversationId.slice(-5)}-${params.priorCompletedQueue.length + idx}-${crypto.randomUUID().slice(0, 4)}`,
          conversationId,
          agentId: t.agentId,
          agentName: ag?.name ?? t.agentId,
          taskLabel: `${t.roleLabel} · R${t.round}`,
          round: t.round,
          status: 'queued' as const,
        };
      }),
    ];
    this.updateConversationQueue(conversationId, queueItems);

    let parentId = params.parentMessageId;
    let lastSenderId = params.lastSenderId;
    const edgeCounts = params.edgeCounts;
    const maxRounds = params.maxRounds;
    let pausedForApproval = false;

    try {
      for (let i = 0; i < turnsQueue.length; i++) {
        if (controller.signal.aborted) break;

        const queueOffset = params.priorCompletedQueue.length + i;
        const turn = turnsQueue[i];
        const agent = this.store.getAgent(turn.agentId);
        if (!agent || !agent.enabled) {
          if (queueItems[queueOffset]) {
            queueItems[queueOffset].status = 'cancelled';
            this.updateConversationQueue(conversationId, [...queueItems]);
          }
          continue;
        }

        const loopCheck = checkLoopAndLimits({
          currentRound: turn.round,
          maxRounds,
          edgeCounts,
          senderId: lastSenderId,
          recipientId: agent.id,
        });
        if (!loopCheck.allowed) {
          this.emitAudit(
            project.id,
            'Orquestrador Central',
            'loop_guard.triggered',
            'warning',
            loopCheck.reason ?? 'Loop halted'
          );
          if (queueItems[queueOffset]) {
            queueItems[queueOffset].status = 'cancelled';
            this.updateConversationQueue(conversationId, [...queueItems]);
          }
          break;
        }
        edgeCounts.set(`${lastSenderId}->${agent.id}`, (edgeCounts.get(`${lastSenderId}->${agent.id}`) ?? 0) + 1);

        // Enforce global concurrency cap across simultaneous conversations
        const concurrencyLimit = Math.max(1, this.store.getSnapshot().settings.maxConcurrency);
        let slotAcquired = false;
        try {
          await this.semaphore.acquire(concurrencyLimit, controller.signal);
          slotAcquired = true;
        } catch {
          if (queueItems[queueOffset]) {
            queueItems[queueOffset].status = 'cancelled';
            this.updateConversationQueue(conversationId, [...queueItems]);
          }
          break;
        }

        const originalStatus: ConnectionStatus = agent.isSimulated ? 'simulation' : agent.status;
        const messageId = `msg-${crypto.randomUUID().slice(0, 10)}`;
        let finalContent = '';

        try {
          queueItems[queueOffset].status = 'running';
          this.updateConversationQueue(conversationId, [...queueItems]);

          this.setAgentStatus(agent.id, 'working');
          this.emitLifecycle('turn:started', {
            conversationId,
            agentId: agent.id,
            round: turn.round,
            messageType: turn.messageType,
          });

          conv.currentRound = turn.round;
          this.store.upsertConversation(conv);
          this.broadcast({ type: 'conversation:updated', payload: conv });

          const adapter = this.registry.resolve(agent);
          const sessionKey = `${conversationId}:${agent.id}`;
          const existingSessionId = this.sessions.get(sessionKey);
          const session = existingSessionId
            ? await adapter.resumeSession(agent, existingSessionId, conversationId)
            : await adapter.createSession(agent, conversationId);
          this.sessions.set(sessionKey, session.sessionId);

          const startedAt = Date.now();
          const placeholder: ProtocolMessage = {
            messageId,
            conversationId,
            taskId: null,
            senderId: agent.id,
            senderName: agent.name,
            senderRole: 'agent',
            recipientIds: turn.recipientIds,
            parentMessageId: parentId,
            messageType: turn.messageType,
            content: '',
            attachments: [],
            timestamp: new Date().toISOString(),
            status: 'streaming',
            metadata: {
              modelUsed: agent.model,
              provider: agent.provider,
              roundNumber: turn.round,
              collaborationMode: conv.mode,
              isSimulated: agent.isSimulated,
              references: [
                ...isolated.rules.slice(0, 1).map((r) => ({
                  id: `ref-${r.id}`,
                  label: r.title,
                  sourceType: 'rule' as const,
                  refId: r.id,
                })),
                ...isolated.memory.slice(0, 1).map((m) => ({
                  id: `ref-${m.id}`,
                  label: m.title,
                  sourceType: 'memory' as const,
                  refId: m.id,
                })),
              ],
            },
          };

          this.store.addMessage(placeholder);
          this.broadcast({ type: 'message:created', payload: placeholder });

          let finalAttachments = placeholder.attachments;
          let estimatedTokens = 0;

          for await (const chunk of adapter.streamResponse({
            session,
            agent,
            conversationId,
            projectName: project.name,
            mode: conv.mode,
            roleLabel: turn.roleLabel,
            directive: turn.directive,
            messageType: turn.messageType,
            userPrompt: params.userMessage.content,
            previousMessages: this.store.getMessagesForConversation(conversationId),
            projectRules: isolated.rules,
            relevantMemory: isolated.memory,
            participatingAgents,
            roundNumber: turn.round,
            maxRounds,
            signal: controller.signal,
          })) {
            finalContent = chunk.fullText;
            if (chunk.attachments) finalAttachments = chunk.attachments;
            if (chunk.estimatedTokens) estimatedTokens = chunk.estimatedTokens;

            this.broadcast({
              type: 'message:stream',
              payload: {
                messageId,
                conversationId,
                delta: chunk.delta,
                content: finalContent,
              },
            });
          }

          if (controller.signal.aborted) {
            throw new Error('ABORTED');
          }

          const latencyMs = Date.now() - startedAt;
          const peerMentions = parseMentions(finalContent, conv.participantIds, allAgents);

          // Check human approval gate
          let approvalId: string | undefined;
          if (turn.messageType === 'approval_request' && this.store.getSnapshot().settings.requireApprovalForWrite) {
            const approval: ApprovalItem = {
              id: `appr-${crypto.randomUUID().slice(0, 8)}`,
              projectId: project.id,
              conversationId,
              messageId,
              requestedByAgentId: agent.id,
              requestedByAgentName: agent.name,
              actionType: 'write_files',
              title: `Aprovar execução autônoma — ${project.name}`,
              description: `Execução pausada por ${agent.name} para "${params.userMessage.content.slice(0, 80)}".`,
              targetPath: finalAttachments[0]?.path ?? 'src/services/orchestratorPolicy.ts',
              proposedDiff: finalAttachments[0]?.content,
              status: 'pending',
              createdAt: new Date().toISOString(),
            };
            approvalId = approval.id;
            this.store.upsertApproval(approval);
            this.broadcast({ type: 'approval:updated', payload: approval });
            this.emitAudit(project.id, agent.name, 'approval.requested', 'warning', approval.title);
          }

          const completed = this.store.updateMessage(messageId, {
            content: finalContent,
            attachments: finalAttachments,
            status: approvalId ? 'awaiting_approval' : 'completed',
            metadata: {
              ...placeholder.metadata,
              latencyMs,
              tokensEstimated: estimatedTokens,
              mentions: peerMentions.mentionedAgentIds,
              approvalId,
            },
          });

          if (completed) {
            this.broadcast({ type: 'message:updated', payload: completed });
          }

          agent.usage = {
            requestsCount: agent.usage.requestsCount + 1,
            estimatedTokens: agent.usage.estimatedTokens + estimatedTokens,
            isDemoMetric: agent.isSimulated,
          };
          this.store.upsertAgent(agent);
          this.setAgentStatus(agent.id, originalStatus, latencyMs);

          queueItems[queueOffset].status = 'completed';
          this.emitLifecycle('turn:completed', {
            conversationId,
            agentId: agent.id,
            messageId,
            round: turn.round,
            approvalId: approvalId ?? null,
          });

          parentId = messageId;
          lastSenderId = agent.id;

          // PAUSE & CHECKPOINT ON APPROVAL GATE
          if (approvalId) {
            let remainingTurns = turnsQueue.slice(i + 1);
            if (remainingTurns.length === 0) {
              const executorId =
                turn.dependsOnAgentId && this.store.getAgent(turn.dependsOnAgentId)
                  ? turn.dependsOnAgentId
                  : agent.id;
              remainingTurns = [
                {
                  stepIndex: turnsQueue.length,
                  round: turn.round + 1,
                  agentId: executorId,
                  recipientIds: ['user', agent.id],
                  messageType: 'task_result',
                  directive:
                    'Resume after explicit human approval, confirm authorized delivery, and summarize applied changes.',
                  roleLabel: 'Post-Approval Execution',
                  dependsOnAgentId: agent.id,
                },
              ];
              const execAgent = this.store.getAgent(executorId);
              queueItems.push({
                id: `q-${conversationId.slice(-5)}-resume-${crypto.randomUUID().slice(0, 4)}`,
                conversationId,
                agentId: executorId,
                agentName: execAgent?.name ?? executorId,
                taskLabel: `Post-Approval Execution · R${turn.round + 1}`,
                round: turn.round + 1,
                status: 'paused',
              });
            } else {
              for (let j = queueOffset + 1; j < queueItems.length; j++) {
                queueItems[j].status = 'paused';
              }
            }

            const checkpoint: PausedExecutionCheckpoint = {
              approvalId,
              conversationId,
              projectId: project.id,
              userMessage: params.userMessage,
              remainingTurns,
              completedQueueItems: queueItems.slice(0, queueOffset + 1).map((q) => ({ ...q })),
              parentMessageId: messageId,
              lastSenderId: agent.id,
              edgeCounts: new Map(edgeCounts),
              maxRounds: Math.max(maxRounds, remainingTurns[remainingTurns.length - 1]?.round ?? maxRounds),
            };
            this.pausedCheckpoints.set(approvalId, checkpoint);

            pausedForApproval = true;
            conv.pausedForApprovalId = approvalId;
            conv.isRunning = false;
            conv.updatedAt = new Date().toISOString();
            this.store.upsertConversation(conv);
            this.broadcast({ type: 'conversation:updated', payload: conv });
            this.updateConversationQueue(conversationId, [...queueItems]);
            this.emitLifecycle('approval:paused', {
              conversationId,
              approvalId,
              remainingCount: remainingTurns.length,
            });
            break;
          }

          // EVENT-DRIVEN DYNAMIC AGENT-TO-AGENT ROUTING
          if (params.allowDynamicHandoffs && !controller.signal.aborted) {
            const extraction = extractAgentRoutingIntents({
              content: finalContent,
              senderAgent: agent,
              participantIds: conv.participantIds,
              allAgents: this.store.getAgents(),
              projectPermissions: project.permissions,
            });

            for (const blocked of extraction.blockedEscalations) {
              this.emitAudit(
                project.id,
                'Orquestrador Central',
                'permission.escalation_blocked',
                'warning',
                `${agent.name} -> ${blocked.targetAgentName}: ${blocked.reason}`
              );
            }

            const highestScheduledRound = turnsQueue.reduce((max, t) => Math.max(max, t.round), turn.round);
            let nextRoundNumber = highestScheduledRound + 1;

            for (const intent of extraction.intents) {
              if (nextRoundNumber > maxRounds || turnsQueue.length >= maxRounds) {
                break;
              }
              const alreadyUpcoming = turnsQueue.slice(i + 1).some((t) => t.agentId === intent.targetAgentId);
              if (alreadyUpcoming) continue;

              const handoffCheck = checkLoopAndLimits({
                currentRound: nextRoundNumber,
                maxRounds,
                edgeCounts,
                senderId: agent.id,
                recipientId: intent.targetAgentId,
              });
              if (!handoffCheck.allowed) {
                this.emitAudit(
                  project.id,
                  'Orquestrador Central',
                  'loop_guard.handoff_blocked',
                  'warning',
                  handoffCheck.reason ?? 'Handoff blocked by loop guard'
                );
                continue;
              }

              const targetPeer = this.store.getAgent(intent.targetAgentId);
              if (!targetPeer || !targetPeer.enabled) continue;

              const dynamicTurn: PlannedTurn = {
                stepIndex: turnsQueue.length,
                round: nextRoundNumber,
                agentId: intent.targetAgentId,
                recipientIds: [agent.id, 'user'],
                messageType: intent.messageType,
                directive: intent.directive,
                roleLabel: intent.roleLabel,
                dependsOnAgentId: agent.id,
              };
              turnsQueue.push(dynamicTurn);

              const dynamicQueueItem: QueueItem = {
                id: `q-${conversationId.slice(-5)}-dyn-${crypto.randomUUID().slice(0, 4)}`,
                conversationId,
                agentId: targetPeer.id,
                agentName: targetPeer.name,
                taskLabel: `${intent.roleLabel} · R${nextRoundNumber}`,
                round: nextRoundNumber,
                status: 'queued',
              };
              queueItems.push(dynamicQueueItem);

              this.emitLifecycle('handoff:requested', {
                conversationId,
                fromAgentId: agent.id,
                toAgentId: targetPeer.id,
                intentKind: intent.intentKind,
                round: nextRoundNumber,
              });
              this.emitLifecycle('turn:enqueued', {
                conversationId,
                agentId: targetPeer.id,
                round: nextRoundNumber,
                dynamic: true,
              });
              this.emitAudit(
                project.id,
                agent.name,
                'orchestrator.dynamic_handoff',
                'info',
                `Encaminhamento dinâmico (${intent.intentKind}) de ${agent.name} para ${targetPeer.name} na rodada R${nextRoundNumber}.`
              );

              nextRoundNumber += 1;
            }
          }

          this.updateConversationQueue(conversationId, [...queueItems]);
        } catch (err) {
          const isAbort = (err instanceof Error && err.message === 'ABORTED') || controller.signal.aborted;
          const cancelReason = runEntry.cancelReason ?? 'user';
          const errorDetail = err instanceof Error ? err.message : 'Erro desconhecido no adaptador.';

          const updated = this.store.updateMessage(messageId, {
            content:
              finalContent ||
              (isAbort
                ? cancelReason === 'timeout'
                  ? '*Execução interrompida por limite de timeout configurado.*'
                  : '*Execução interrompida pelo usuário.*'
                : `*Erro durante processamento do adaptador: ${redactSecrets(errorDetail)}*`),
            status: isAbort ? 'cancelled' : 'error',
          });
          if (updated) this.broadcast({ type: 'message:updated', payload: updated });

          this.setAgentStatus(agent.id, originalStatus);
          if (queueItems[queueOffset]) {
            queueItems[queueOffset].status = isAbort ? 'cancelled' : 'error';
          }
          if (isAbort) {
            for (let j = queueOffset + 1; j < queueItems.length; j++) {
              if (queueItems[j].status === 'queued') {
                queueItems[j].status = 'cancelled';
              }
            }
          } else {
            this.emitAudit(
              project.id,
              agent.name,
              'orchestrator.adapter_error',
              'error',
              `Falha no turno R${turn.round} de ${agent.name}: ${errorDetail}`
            );
            this.emitLifecycle('conversation:error', {
              conversationId,
              agentId: agent.id,
              error: errorDetail,
            });
          }
          this.updateConversationQueue(conversationId, [...queueItems]);
          if (isAbort) break;
        } finally {
          if (slotAcquired) {
            this.semaphore.release(Math.max(1, this.store.getSnapshot().settings.maxConcurrency));
          }
        }
      }
    } finally {
      clearTimeout(timeoutTimer);

      // Generation-token guard: an older aborted run NEVER clobbers a newer run's state.
      const isCurrentOwner = this.activeRuns.get(conversationId)?.runId === runId;
      if (isCurrentOwner) {
        this.activeRuns.delete(conversationId);

        const latestConv = this.store.getConversation(conversationId);
        if (latestConv) {
          latestConv.isRunning = false;
          if (!pausedForApproval) {
            latestConv.pausedForApprovalId = null;
          }
          latestConv.pendingMessageCount = this.getPendingMessageCount(conversationId);
          latestConv.updatedAt = new Date().toISOString();
          this.store.upsertConversation(latestConv);
          this.broadcast({ type: 'conversation:updated', payload: latestConv });
        }
        this.broadcast({ type: 'state:sync', payload: { agents: this.store.getAgents() } });

        if (!pausedForApproval && !controller.signal.aborted) {
          this.emitLifecycle('conversation:completed', { conversationId });
          // Automatically drain the next queued user message for this conversation
          this.drainNextQueuedMessage(conversationId);
        }
      }
    }
  }

  resolveApproval(approvalId: string, decision: 'approved' | 'rejected'): ApprovalItem | null {
    const snap = this.store.getSnapshot();
    const existing = snap.approvals.find((a) => a.id === approvalId);
    if (!existing) return null;

    // Atomic idempotency guard: prevent double-approve or approve+reject race
    if (existing.status !== 'pending') {
      return existing;
    }

    existing.status = decision;
    existing.decidedBy = 'Usuário';
    existing.decidedAt = new Date().toISOString();
    this.store.upsertApproval(existing);
    this.broadcast({ type: 'approval:updated', payload: existing });

    const checkpoint = this.pausedCheckpoints.get(approvalId);
    this.pausedCheckpoints.delete(approvalId);

    const conv = this.store.getConversation(existing.conversationId);
    if (conv && conv.pausedForApprovalId === approvalId) {
      conv.pausedForApprovalId = null;
      conv.updatedAt = new Date().toISOString();
      this.store.upsertConversation(conv);
      this.broadcast({ type: 'conversation:updated', payload: conv });
    }

    const resultMsg: ProtocolMessage = {
      messageId: `msg-${crypto.randomUUID().slice(0, 10)}`,
      conversationId: existing.conversationId,
      taskId: null,
      senderId: 'orchestrator',
      senderName: 'Orquestrador Central',
      senderRole: 'orchestrator',
      recipientIds: [existing.requestedByAgentId, 'user'],
      parentMessageId: existing.messageId,
      messageType: 'approval_result',
      content:
        decision === 'approved'
          ? checkpoint
            ? `**Aprovação concedida:** "${existing.title}" autorizada pelo usuário. Retomando execução (${checkpoint.remainingTurns.length} etapa restante).`
            : `**Aprovação concedida:** "${existing.title}" autorizada pelo usuário.`
          : `**Aprovação rejeitada:** "${existing.title}" foi bloqueada pelo usuário. Fluxo encerrado e nenhuma etapa pós-aprovação será executada.`,
      attachments: [],
      timestamp: new Date().toISOString(),
      status: 'completed',
      metadata: {
        modelUsed: 'approval-gate',
        provider: 'Cypreste Nexus',
        isSimulated: false,
        approvalId: existing.id,
      },
    };

    this.store.addMessage(resultMsg);
    this.broadcast({ type: 'message:created', payload: resultMsg });
    this.emitAudit(
      existing.projectId,
      'Usuário',
      `approval.${decision}`,
      decision === 'approved' ? 'info' : 'warning',
      `${existing.title} (${decision})`
    );

    if (decision === 'approved' && checkpoint) {
      this.emitAudit(
        existing.projectId,
        'Orquestrador Central',
        'orchestrator.resumed_after_approval',
        'info',
        `Checkpoint retomado após aprovação ${approvalId} (${checkpoint.remainingTurns.length} etapa(s)).`
      );
      this.emitLifecycle('approval:resumed', {
        conversationId: checkpoint.conversationId,
        approvalId,
        remainingCount: checkpoint.remainingTurns.length,
      });

      const launchResumed = () => {
        void this.launchExecution(checkpoint.conversationId, {
          userMessage: checkpoint.userMessage,
          turns: checkpoint.remainingTurns,
          priorCompletedQueue: checkpoint.completedQueueItems,
          parentMessageId: resultMsg.messageId,
          lastSenderId: 'orchestrator',
          edgeCounts: checkpoint.edgeCounts,
          maxRounds: checkpoint.maxRounds,
          allowDynamicHandoffs: false,
        });
      };

      // Chain onto any unwinding previous run promise so resumed run never races its cleanup
      const unwindingRun = this.activeRuns.get(checkpoint.conversationId);
      if (unwindingRun) {
        void unwindingRun.promise.finally(launchResumed);
      } else {
        launchResumed();
      }
    } else if (decision === 'rejected') {
      const currentQueue = this.store.getConversationQueue(existing.conversationId);
      if (currentQueue.length > 0) {
        const updatedQueue = currentQueue.map((q) =>
          q.status === 'paused' || q.status === 'queued' ? { ...q, status: 'cancelled' as const } : q
        );
        this.updateConversationQueue(existing.conversationId, updatedQueue);
      }
      this.emitAudit(
        existing.projectId,
        'Orquestrador Central',
        'orchestrator.halted_after_rejection',
        'warning',
        `Execução interrompida após rejeição da aprovação ${approvalId}.`
      );
      this.emitLifecycle('approval:rejected', {
        conversationId: existing.conversationId,
        approvalId,
      });

      // If user queued another message while paused, allow it to run now that the rejected run is closed
      const unwindingRun = this.activeRuns.get(existing.conversationId);
      if (unwindingRun) {
        void unwindingRun.promise.finally(() => this.drainNextQueuedMessage(existing.conversationId));
      } else {
        this.drainNextQueuedMessage(existing.conversationId);
      }
    }

    return existing;
  }
}
