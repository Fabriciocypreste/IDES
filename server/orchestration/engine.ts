import crypto from 'crypto';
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
  isolateProjectContext,
  parseMentions,
  planCollaborationTurns,
} from '../../src/orchestrator/routing';
import { adapterRegistry } from '../adapters/registry';
import { nexusStore } from '../persistence/store';
import { redactSecrets, sanitizeText } from '../security/guard';

type BroadcastFn = (event: WsEvent) => void;

export class CentralOrchestrator {
  private broadcast: BroadcastFn;
  private activeControllers = new Map<string, AbortController>();
  private sessions = new Map<string, string>(); // key: `${conversationId}:${agentId}` -> sessionId

  constructor(broadcast: BroadcastFn) {
    this.broadcast = broadcast;
  }

  private emitAudit(projectId: string | null, actor: string, action: string, severity: AuditLogEntry['severity'], details: string) {
    const entry: AuditLogEntry = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId,
      timestamp: new Date().toISOString(),
      actor,
      action,
      severity,
      details: redactSecrets(details),
    };
    nexusStore.addAuditLog(entry);
    this.broadcast({ type: 'audit:created', payload: entry });
  }

  private setAgentStatus(agentId: string, status: ConnectionStatus, latencyMs?: number | null) {
    const agent = nexusStore.getAgent(agentId);
    if (!agent) return;
    agent.status = status;
    if (typeof latencyMs !== 'undefined') {
      agent.lastLatencyMs = latencyMs;
    }
    nexusStore.upsertAgent(agent);
    this.broadcast({ type: 'agent:status', payload: { agentId, status, lastLatencyMs: agent.lastLatencyMs } });
  }

  private updateQueue(items: QueueItem[]) {
    nexusStore.setQueue(items);
    this.broadcast({ type: 'queue:updated', payload: items });
  }

  cancelConversation(conversationId: string): boolean {
    const controller = this.activeControllers.get(conversationId);
    const conv = nexusStore.getConversation(conversationId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(conversationId);
    }
    if (conv) {
      conv.isRunning = false;
      conv.updatedAt = new Date().toISOString();
      nexusStore.upsertConversation(conv);
      this.broadcast({ type: 'conversation:updated', payload: conv });
      this.emitAudit(conv.projectId, 'Usuário', 'orchestrator.cancelled', 'warning', `Execução cancelada na conversa "${conv.title}".`);
    }
    const remainingQueue = nexusStore
      .getSnapshot()
      .queue.map((q) => (q.conversationId === conversationId && q.status !== 'completed' ? { ...q, status: 'cancelled' as const } : q));
    this.updateQueue(remainingQueue);
    return Boolean(controller);
  }

  async handleUserMessage(payload: SendMessagePayload): Promise<{ userMessage: ProtocolMessage; plannedCount: number }> {
    const conv = nexusStore.getConversation(payload.conversationId);
    if (!conv) {
      throw new Error('Conversa não encontrada.');
    }
    const project = nexusStore.getProject(conv.projectId);
    if (!project) {
      throw new Error('Projeto da conversa não encontrado.');
    }

    const cleanContent = sanitizeText(payload.content, 12000);
    if (!cleanContent) {
      throw new Error('A mensagem não pode estar vazia.');
    }

    // Cancel any existing run in this room cleanly before starting a new turn sequence
    if (this.activeControllers.has(conv.id)) {
      this.cancelConversation(conv.id);
    }

    const allAgents = nexusStore.getAgents();
    const { turns, parsedMentions } = planCollaborationTurns({
      mode: conv.mode,
      participantIds: conv.participantIds,
      allAgents,
      leaderAgentId: conv.leaderAgentId,
      content: cleanContent,
      maxRounds: Math.min(conv.maxRounds, nexusStore.getSnapshot().settings.maxRounds),
      explicitTargetIds: payload.targetAgentIds,
    });

    const userMessage: ProtocolMessage = {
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
      status: 'completed',
      metadata: {
        modelUsed: 'human',
        provider: 'User',
        isSimulated: false,
        mentions: parsedMentions.mentionedAgentIds,
        collaborationMode: conv.mode,
      },
    };

    nexusStore.addMessage(userMessage);
    this.broadcast({ type: 'message:created', payload: userMessage });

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
      nexusStore.addMessage(notice);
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
        content: 'Nenhum agente participante ativo está selecionado nesta conversa. Selecione ao menos um agente acima para iniciar a colaboração.',
        attachments: [],
        timestamp: new Date().toISOString(),
        status: 'error',
        metadata: {
          modelUsed: 'deterministic-router',
          provider: 'Cypreste Nexus',
          isSimulated: false,
        },
      };
      nexusStore.addMessage(emptyNotice);
      this.broadcast({ type: 'message:created', payload: emptyNotice });
      return { userMessage, plannedCount: 0 };
    }

    // Launch asynchronous orchestration pipeline
    void this.executeTurnPlan(conv.id, userMessage, turns);

    return { userMessage, plannedCount: turns.length };
  }

  private async executeTurnPlan(
    conversationId: string,
    userMessage: ProtocolMessage,
    initialTurns: ReturnType<typeof planCollaborationTurns>['turns']
  ) {
    const conv = nexusStore.getConversation(conversationId);
    if (!conv) return;
    const project = nexusStore.getProject(conv.projectId);
    if (!project) return;

    const controller = new AbortController();
    this.activeControllers.set(conversationId, controller);

    const settings = nexusStore.getSnapshot().settings;
    const timeoutTimer = setTimeout(() => {
      controller.abort();
    }, Math.max(5000, settings.timeoutMs));

    conv.isRunning = true;
    conv.currentRound = 0;
    conv.updatedAt = new Date().toISOString();
    nexusStore.upsertConversation(conv);
    this.broadcast({ type: 'conversation:updated', payload: conv });

    const edgeCounts = new Map<string, number>();
    const allAgents = nexusStore.getAgents();
    const participatingAgents = conv.participantIds
      .map((id) => allAgents.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));

    // Strictly isolate context to this project only
    const isolated = isolateProjectContext(
      project.id,
      nexusStore.getSnapshot().memory,
      project.permanentRules
    );

    const queueItems: QueueItem[] = initialTurns.map((t, idx) => {
      const ag = nexusStore.getAgent(t.agentId);
      return {
        id: `q-${conversationId.slice(-5)}-${idx}`,
        conversationId,
        agentId: t.agentId,
        agentName: ag?.name ?? t.agentId,
        taskLabel: `${t.roleLabel} · R${t.round}`,
        round: t.round,
        status: 'queued',
      };
    });
    this.updateQueue(queueItems);

    let parentId = userMessage.messageId;
    let lastSenderId = 'user';
    const maxRounds = Math.min(conv.maxRounds, settings.maxRounds);

    try {
      for (let i = 0; i < initialTurns.length; i++) {
        if (controller.signal.aborted) break;

        const turn = initialTurns[i];
        const agent = nexusStore.getAgent(turn.agentId);
        if (!agent || !agent.enabled) continue;

        const loopCheck = checkLoopAndLimits({
          currentRound: turn.round,
          maxRounds,
          edgeCounts,
          senderId: lastSenderId,
          recipientId: agent.id,
        });
        if (!loopCheck.allowed) {
          this.emitAudit(project.id, 'Orquestrador Central', 'loop_guard.triggered', 'warning', loopCheck.reason ?? 'Loop halted');
          break;
        }
        edgeCounts.set(`${lastSenderId}->${agent.id}`, (edgeCounts.get(`${lastSenderId}->${agent.id}`) ?? 0) + 1);

        // Update queue & statuses
        queueItems[i].status = 'running';
        this.updateQueue([...queueItems]);

        const originalStatus: ConnectionStatus = agent.isSimulated ? 'simulation' : agent.status;
        this.setAgentStatus(agent.id, 'working');

        conv.currentRound = turn.round;
        nexusStore.upsertConversation(conv);
        this.broadcast({ type: 'conversation:updated', payload: conv });

        const adapter = adapterRegistry.resolve(agent);
        const sessionKey = `${conversationId}:${agent.id}`;
        const existingSessionId = this.sessions.get(sessionKey);
        const session = existingSessionId
          ? await adapter.resumeSession(agent, existingSessionId, conversationId)
          : await adapter.createSession(agent, conversationId);
        this.sessions.set(sessionKey, session.sessionId);

        const messageId = `msg-${crypto.randomUUID().slice(0, 10)}`;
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

        nexusStore.addMessage(placeholder);
        this.broadcast({ type: 'message:created', payload: placeholder });

        let finalContent = '';
        let finalAttachments = placeholder.attachments;
        let estimatedTokens = 0;

        try {
          for await (const chunk of adapter.streamResponse({
            session,
            agent,
            conversationId,
            projectName: project.name,
            mode: conv.mode,
            roleLabel: turn.roleLabel,
            directive: turn.directive,
            messageType: turn.messageType,
            userPrompt: userMessage.content,
            previousMessages: nexusStore.getMessagesForConversation(conversationId),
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

          const latencyMs = Date.now() - startedAt;
          const peerMentions = parseMentions(finalContent, conv.participantIds, allAgents);

          // Handle Autonomous Mode approval gate creation
          let approvalId: string | undefined;
          if (turn.messageType === 'approval_request' && settings.requireApprovalForWrite) {
            const approval: ApprovalItem = {
              id: `appr-${crypto.randomUUID().slice(0, 8)}`,
              projectId: project.id,
              conversationId,
              messageId,
              requestedByAgentId: agent.id,
              requestedByAgentName: agent.name,
              actionType: 'write_files',
              title: `Aprovar execução autônoma — ${project.name}`,
              description: `Solicitação pausada por ${agent.name} para "${userMessage.content.slice(0, 80)}".`,
              targetPath: finalAttachments[0]?.path ?? 'src/services/orchestratorPolicy.ts',
              proposedDiff: finalAttachments[0]?.content,
              status: 'pending',
              createdAt: new Date().toISOString(),
            };
            approvalId = approval.id;
            nexusStore.upsertApproval(approval);
            this.broadcast({ type: 'approval:updated', payload: approval });
            this.emitAudit(project.id, agent.name, 'approval.requested', 'warning', approval.title);
          }

          const completed = nexusStore.updateMessage(messageId, {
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

          // Update usage counters honestly
          agent.usage = {
            requestsCount: agent.usage.requestsCount + 1,
            estimatedTokens: agent.usage.estimatedTokens + estimatedTokens,
            isDemoMetric: agent.isSimulated,
          };
          nexusStore.upsertAgent(agent);
          this.setAgentStatus(agent.id, originalStatus, latencyMs);

          queueItems[i].status = 'completed';
          this.updateQueue([...queueItems]);

          parentId = messageId;
          lastSenderId = agent.id;
        } catch (err) {
          const isAbort = err instanceof Error && err.message === 'ABORTED';
          const updated = nexusStore.updateMessage(messageId, {
            content: finalContent || (isAbort ? '*Execução interrompida pelo usuário ou timeout.*' : '*Erro durante processamento do adaptador.*'),
            status: isAbort ? 'cancelled' : 'error',
          });
          if (updated) this.broadcast({ type: 'message:updated', payload: updated });
          this.setAgentStatus(agent.id, originalStatus);
          queueItems[i].status = isAbort ? 'cancelled' : 'error';
          this.updateQueue([...queueItems]);
          if (isAbort) break;
        }
      }
    } finally {
      clearTimeout(timeoutTimer);
      this.activeControllers.delete(conversationId);
      const latestConv = nexusStore.getConversation(conversationId);
      if (latestConv) {
        latestConv.isRunning = false;
        latestConv.updatedAt = new Date().toISOString();
        nexusStore.upsertConversation(latestConv);
        this.broadcast({ type: 'conversation:updated', payload: latestConv });
      }
      this.broadcast({ type: 'state:sync', payload: { agents: nexusStore.getAgents() } });
    }
  }

  resolveApproval(approvalId: string, decision: 'approved' | 'rejected'): ApprovalItem | null {
    const snap = nexusStore.getSnapshot();
    const existing = snap.approvals.find((a) => a.id === approvalId);
    if (!existing) return null;

    existing.status = decision;
    existing.decidedBy = 'Usuário';
    existing.decidedAt = new Date().toISOString();
    nexusStore.upsertApproval(existing);
    this.broadcast({ type: 'approval:updated', payload: existing });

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
          ? `**Aprovação concedida:** "${existing.title}" autorizada pelo usuário. O fluxo pode prosseguir dentro das permissões do workspace.`
          : `**Aprovação rejeitada:** "${existing.title}" foi bloqueada pelo usuário. Nenhuma alteração foi aplicada.`,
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

    nexusStore.addMessage(resultMsg);
    this.broadcast({ type: 'message:created', payload: resultMsg });
    this.emitAudit(
      existing.projectId,
      'Usuário',
      `approval.${decision}`,
      decision === 'approved' ? 'info' : 'warning',
      `${existing.title} (${decision})`
    );

    return existing;
  }
}
