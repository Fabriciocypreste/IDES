import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { IncomingMessage } from 'http';
import type { AgentConnection, WsEvent } from '../src/types/nexus';
import type { AdapterSendRequest, AdapterStreamChunk, AgentAdapter } from '../server/adapters/types';
import { AdapterRegistry } from '../server/adapters/registry';
import { CentralOrchestrator } from '../server/orchestration/engine';
import { NexusStore } from '../server/persistence/store';
import { isAuthorizedRequest } from '../server/security/auth';
import { resolveLocalSecurityConfig } from '../server/security/localConfig';
import {
  validateCreateAgentBody,
  validateCreateConversationBody,
  validateSendMessageBody,
  validateSettingsPatchBody,
  validateWsClientFrame,
} from '../server/security/schemas';

function createIsolatedHarness() {
  const events: WsEvent[] = [];
  const store = new NexusStore({ inMemoryOnly: true });
  const registry = new AdapterRegistry();
  const orchestrator = new CentralOrchestrator((ev) => events.push(ev), store, registry);
  return { events, store, registry, orchestrator };
}

function createScriptedAdapter(
  handler: (req: AdapterSendRequest) => Promise<string> | string,
  delayMs = 15
): AgentAdapter {
  return {
    adapterType: 'mock',
    async detect() {
      return { installed: true, detectedPath: null, version: 'test-1.0', environmentNote: 'test' };
    },
    async connect() {
      return { connected: true, status: 'simulation', note: 'test' };
    },
    async disconnect() {
      return { disconnected: true, status: 'disconnected' };
    },
    async healthCheck() {
      return {
        status: 'simulation',
        latencyMs: 1,
        message: 'ok',
        isSimulated: true,
        checkedAt: new Date().toISOString(),
      };
    },
    async createSession(agent, conversationId) {
      return {
        sessionId: `test-${agent.id}-${conversationId}`,
        agentId: agent.id,
        conversationId,
        createdAt: new Date().toISOString(),
        resumed: false,
      };
    },
    async resumeSession(agent, sessionId, conversationId) {
      return {
        sessionId,
        agentId: agent.id,
        conversationId,
        createdAt: new Date().toISOString(),
        resumed: true,
      };
    },
    async sendMessage(req) {
      const content = await handler(req);
      return { content, attachments: [], estimatedTokens: 10 };
    },
    async *streamResponse(req): AsyncGenerator<AdapterStreamChunk, void, unknown> {
      const content = await handler(req);
      const chunks = [content.slice(0, Math.ceil(content.length / 2)), content.slice(Math.ceil(content.length / 2))];
      let full = '';
      for (const piece of chunks) {
        if (req.signal.aborted) throw new Error('ABORTED');
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            req.signal.removeEventListener('abort', onAbort);
            resolve();
          }, delayMs);
          const onAbort = () => {
            clearTimeout(timer);
            reject(new Error('ABORTED'));
          };
          req.signal.addEventListener('abort', onAbort, { once: true });
        });
        full += piece;
        yield { delta: piece, fullText: full, done: false };
      }
      yield { delta: '', fullText: full, done: true, attachments: [], estimatedTokens: 16 };
    },
    async cancel() {
      return true;
    },
    getCapabilities(agent) {
      return { ...agent.capabilities };
    },
    getUsage(agent) {
      return { ...agent.usage, isDemoMetric: true };
    },
  };
}

test('simultaneous conversations run with independent per-conversation queues and concurrency control', async () => {
  const { store, orchestrator } = createIsolatedHarness();
  store.updateSettings({ maxConcurrency: 2, maxRounds: 2 });

  const convA = store.getSnapshot().conversations.find((c) => c.projectId === 'proj-uniplus')!;
  const convB = store.getSnapshot().conversations.find((c) => c.projectId === 'proj-btv')!;
  convA.maxRounds = 2;
  convB.maxRounds = 2;
  store.upsertConversation(convA);
  store.upsertConversation(convB);

  let observedPeakConcurrency = 0;
  orchestrator.onEvent('turn:started', () => {
    observedPeakConcurrency = Math.max(observedPeakConcurrency, orchestrator.getActiveConcurrency());
  });

  await Promise.all([
    orchestrator.handleUserMessage({ conversationId: convA.id, content: 'Analisar fila isolada do UniPlus' }),
    orchestrator.handleUserMessage({ conversationId: convB.id, content: 'Analisar buffer HLS isolado do BTV+' }),
  ]);

  await Promise.all([
    orchestrator.waitForConversationIdle(convA.id),
    orchestrator.waitForConversationIdle(convB.id),
  ]);

  const queueA = store.getConversationQueue(convA.id);
  const queueB = store.getConversationQueue(convB.id);

  assert.ok(queueA.length >= 2, 'Room A should have its own queue items');
  assert.ok(queueB.length >= 2, 'Room B should have its own queue items');
  assert.ok(queueA.every((q) => q.conversationId === convA.id && q.status === 'completed'));
  assert.ok(queueB.every((q) => q.conversationId === convB.id && q.status === 'completed'));
  assert.ok(observedPeakConcurrency <= 2, `Peak concurrency ${observedPeakConcurrency} exceeded maxConcurrency=2`);
});

test('dynamic event-driven agent-to-agent handoff routes @mention review request and enforces least privilege', async () => {
  const { store, orchestrator } = createIsolatedHarness();
  const conv = store.getConversation('conv-uniplus-arch')!;
  conv.mode = 'conversation';
  conv.participantIds = ['agent-codex', 'agent-deepseek'];
  conv.maxRounds = 4;
  store.upsertConversation(conv);

  const handoffs: Array<Record<string, unknown>> = [];
  orchestrator.onEvent('handoff:requested', (payload) => handoffs.push(payload));

  // Target ONLY @Codex initially (1 planned turn). @Codex's output mentions @DeepSeek asking for review.
  const res = await orchestrator.handleUserMessage({
    conversationId: conv.id,
    content: '@Codex estruture o validador de permissões para UniPlus',
  });
  assert.equal(res.plannedCount, 1);

  await orchestrator.waitForConversationIdle(conv.id);

  assert.ok(handoffs.length >= 1, 'Expected dynamic agent-to-agent handoff event');
  assert.equal(handoffs[0].fromAgentId, 'agent-codex');
  assert.equal(handoffs[0].toAgentId, 'agent-deepseek');

  const convMessages = store.getMessagesForConversation(conv.id);
  const deepseekReply = [...convMessages].reverse().find((m) => m.senderId === 'agent-deepseek');
  assert.ok(deepseekReply, 'DeepSeek should have executed dynamically after peer handoff');
  assert.equal(deepseekReply.status, 'completed');
});

test('mid-flight cancellation stops remaining turns cleanly and marks queue cancelled', async () => {
  const { store, orchestrator } = createIsolatedHarness();
  const conv = store.getConversation('conv-uniplus-arch')!;
  conv.mode = 'debate';
  conv.participantIds = ['agent-claude', 'agent-codex', 'agent-deepseek', 'agent-qwen'];
  conv.maxRounds = 5;
  store.upsertConversation(conv);

  let cancelledEventFired = false;
  orchestrator.onEvent('conversation:cancelled', () => {
    cancelledEventFired = true;
  });

  const beforeCount = store.getMessagesForConversation(conv.id).length;

  orchestrator.onEvent('turn:started', () => {
    setTimeout(() => {
      orchestrator.cancelConversation(conv.id, 'user');
    }, 10);
  });

  await orchestrator.handleUserMessage({
    conversationId: conv.id,
    content: 'Debate longo sobre arquitetura de cache',
  });
  await orchestrator.waitForConversationIdle(conv.id);

  const afterMessages = store.getMessagesForConversation(conv.id).slice(beforeCount);
  const roomQueue = store.getConversationQueue(conv.id);

  assert.equal(cancelledEventFired, true);
  assert.equal(store.getConversation(conv.id)?.isRunning, false);
  assert.ok(roomQueue.some((q) => q.status === 'cancelled'), 'Expected cancelled items in room queue');
  assert.ok(afterMessages.length < 5, 'Should not execute all planned turns after cancellation');
});

test('human approval gate pauses execution in checkpoint, resumes on approved, and halts cleanly on rejected', async () => {
  const { store, orchestrator } = createIsolatedHarness();
  const conv = store.getConversation('conv-uniplus-arch')!;
  conv.mode = 'autonomous';
  conv.participantIds = ['agent-claude', 'agent-codex', 'agent-deepseek'];
  conv.leaderAgentId = 'agent-claude';
  conv.maxRounds = 4;
  store.upsertConversation(conv);

  let pausedApprovalId: string | null = null;
  let resumedFired = false;
  let rejectedFired = false;

  orchestrator.onEvent('approval:paused', (p) => {
    pausedApprovalId = String(p.approvalId);
  });
  orchestrator.onEvent('approval:resumed', () => {
    resumedFired = true;
  });
  orchestrator.onEvent('approval:rejected', () => {
    rejectedFired = true;
  });

  // --- Path 1: Pause -> Approve -> Verify Resume ---
  await orchestrator.handleUserMessage({
    conversationId: conv.id,
    content: 'Aplicar patch de política de autorização no UniPlus',
  });
  await orchestrator.waitForConversationIdle(conv.id);

  assert.ok(pausedApprovalId, 'Orchestrator must pause at approval gate');
  assert.equal(store.getConversation(conv.id)?.pausedForApprovalId, pausedApprovalId);
  assert.equal(orchestrator.getPendingCheckpointCount(), 1);
  assert.ok(
    store.getConversationQueue(conv.id).some((q) => q.status === 'paused'),
    'Remaining post-approval turn should be marked paused'
  );

  const msgsWhilePaused = store.getMessagesForConversation(conv.id).length;

  const approvedItem = orchestrator.resolveApproval(pausedApprovalId!, 'approved');
  assert.equal(approvedItem?.status, 'approved');
  await orchestrator.waitForConversationIdle(conv.id);

  assert.equal(resumedFired, true);
  assert.equal(store.getConversation(conv.id)?.pausedForApprovalId, null);
  const msgsAfterApprove = store.getMessagesForConversation(conv.id);
  assert.ok(
    msgsAfterApprove.length >= msgsWhilePaused + 2,
    'Expected approval_result plus resumed post-approval task_result message'
  );
  const postApprovalMsg = msgsAfterApprove[msgsAfterApprove.length - 1];
  assert.equal(postApprovalMsg.messageType, 'task_result');
  assert.match(postApprovalMsg.content, /Aprovação Humana|Retomada/i);

  // --- Path 2: Pause -> Reject -> Verify Halt (Zero Post-Approval Execution) ---
  pausedApprovalId = null;
  await orchestrator.handleUserMessage({
    conversationId: conv.id,
    content: 'Aplicar segundo patch sensível no UniPlus',
  });
  await orchestrator.waitForConversationIdle(conv.id);
  assert.ok(pausedApprovalId, 'Second run must pause for human approval');

  const msgsBeforeReject = store.getMessagesForConversation(conv.id).length;
  const rejectedItem = orchestrator.resolveApproval(pausedApprovalId!, 'rejected');
  assert.equal(rejectedItem?.status, 'rejected');
  await orchestrator.waitForConversationIdle(conv.id);

  assert.equal(rejectedFired, true);
  assert.equal(orchestrator.getPendingCheckpointCount(), 0);
  const msgsAfterReject = store.getMessagesForConversation(conv.id);
  // Only the orchestrator's approval_result message should be added — zero post-approval agent turns!
  assert.equal(msgsAfterReject.length, msgsBeforeReject + 1);
  assert.equal(msgsAfterReject[msgsAfterReject.length - 1].messageType, 'approval_result');
  assert.ok(
    store.getConversationQueue(conv.id).every((q) => q.status !== 'paused'),
    'No queue items should remain paused after rejection'
  );
});

test('project isolation prevents cross-project memory and rule leakage during adapter execution', async () => {
  const { store, registry, orchestrator } = createIsolatedHarness();
  const capturedContextByConv = new Map<string, { projectName: string; memoryProjectIds: string[] }>();

  // Switch two agents to custom provider factory so we inspect exact isolated request payloads
  const codex = store.getAgent('agent-codex')!;
  codex.isSimulated = false;
  codex.provider = 'SpyProvider';
  store.upsertAgent(codex);

  registry.registerProviderFactory('spyprovider', () =>
    createScriptedAdapter((req) => {
      capturedContextByConv.set(req.conversationId, {
        projectName: req.projectName,
        memoryProjectIds: req.relevantMemory.map((m) => m.projectId),
      });
      return `Resposta isolada para ${req.projectName}`;
    }, 5)
  );

  const convUniplus = store.getSnapshot().conversations.find((c) => c.projectId === 'proj-uniplus')!;
  convUniplus.participantIds = ['agent-codex'];
  convUniplus.maxRounds = 1;
  store.upsertConversation(convUniplus);

  const convBtv = store.getSnapshot().conversations.find((c) => c.projectId === 'proj-btv')!;
  convBtv.participantIds = ['agent-codex'];
  convBtv.maxRounds = 1;
  store.upsertConversation(convBtv);

  await Promise.all([
    orchestrator.handleUserMessage({ conversationId: convUniplus.id, content: 'Checar isolamento UniPlus' }),
    orchestrator.handleUserMessage({ conversationId: convBtv.id, content: 'Checar isolamento BTV+' }),
  ]);
  await Promise.all([
    orchestrator.waitForConversationIdle(convUniplus.id),
    orchestrator.waitForConversationIdle(convBtv.id),
  ]);

  const uniCtx = capturedContextByConv.get(convUniplus.id)!;
  const btvCtx = capturedContextByConv.get(convBtv.id)!;

  assert.equal(uniCtx.projectName, 'UniPlus');
  assert.ok(uniCtx.memoryProjectIds.length > 0 && uniCtx.memoryProjectIds.every((id) => id === 'proj-uniplus'));
  assert.equal(btvCtx.projectName, 'BTV+');
  assert.ok(btvCtx.memoryProjectIds.length > 0 && btvCtx.memoryProjectIds.every((id) => id === 'proj-btv'));
});

test('maxRounds cap and loop guard prevent ping-pong loops between mentioning agents', async () => {
  const { store, registry, orchestrator } = createIsolatedHarness();
  const codex = store.getAgent('agent-codex')!;
  const deepseek = store.getAgent('agent-deepseek')!;
  codex.isSimulated = false;
  codex.provider = 'LoopProvider';
  deepseek.isSimulated = false;
  deepseek.provider = 'LoopProvider';
  store.upsertAgent(codex);
  store.upsertAgent(deepseek);

  registry.registerProviderFactory('loopprovider', () =>
    createScriptedAdapter((req) => {
      return req.agent.id === 'agent-codex'
        ? '@DeepSeek revise novamente esta parte'
        : '@Codex revise novamente esta parte';
    }, 5)
  );

  const conv = store.getConversation('conv-uniplus-arch')!;
  conv.mode = 'conversation';
  conv.participantIds = ['agent-codex', 'agent-deepseek'];
  conv.maxRounds = 3;
  store.upsertConversation(conv);

  const before = store.getMessagesForConversation(conv.id).length;
  await orchestrator.handleUserMessage({
    conversationId: conv.id,
    content: '@Codex inicie um ping-pong para testar limite de rodadas',
  });
  await orchestrator.waitForConversationIdle(conv.id);

  const generatedAgentMsgs = store
    .getMessagesForConversation(conv.id)
    .slice(before)
    .filter((m) => m.senderRole === 'agent');

  assert.ok(generatedAgentMsgs.length >= 2 && generatedAgentMsgs.length <= 3, `Expected <=3 agent turns, got ${generatedAgentMsgs.length}`);
});

test('AdapterRegistry isolates multiple connections and models from the same provider', () => {
  const registry = new AdapterRegistry();
  const baseStore = new NexusStore({ inMemoryOnly: true });
  const codex = baseStore.getAgent('agent-codex')!;
  const secondOpenAi: AgentConnection = {
    ...codex,
    id: 'agent-openai-second',
    name: 'OpenAI Reviewer Mini',
    slug: 'OpenAIMini',
    model: 'gpt-4.1-mini',
  };

  const inst1 = registry.resolve(codex);
  const inst2 = registry.resolve(secondOpenAi);

  assert.notEqual(inst1, inst2, 'Two connections from the same provider must receive isolated adapter instances');
  assert.equal(registry.getActiveInstanceCount(), 2);

  registry.invalidate(codex.id);
  assert.equal(registry.getActiveInstanceCount(), 1);
});

test('REST/WS schema validation and desktop localhost authentication guard enforce security contracts', () => {
  assert.equal(validateCreateAgentBody({ name: '' }).ok, false);
  assert.equal(validateCreateAgentBody({ name: 'Valid Agent', integrationType: 'INVALID' }).ok, false);
  assert.equal(validateCreateAgentBody({ name: 'Valid Agent', integrationType: 'CLI', permissions: ['chat_only'] }).ok, true);

  assert.equal(validateCreateConversationBody({ projectId: 'proj-uniplus', mode: 'invalid_mode' }).ok, false);
  assert.equal(validateSendMessageBody({ content: '   ' }).ok, false);
  assert.equal(validateSettingsPatchBody({ maxConcurrency: 99 }).ok, false);

  assert.equal(validateWsClientFrame({ type: 'unknown:frame' }).ok, false);
  assert.equal(validateWsClientFrame({ type: 'approval:decision', approvalId: 'appr-1', decision: 'approved' }).ok, true);

  const desktopCfg = resolveLocalSecurityConfig({ NEXUS_RUNTIME: 'desktop' });
  assert.equal(desktopCfg.host, '127.0.0.1');
  assert.equal(desktopCfg.isDesktopLocal, true);
  assert.ok(desktopCfg.localAuthToken && desktopCfg.localAuthToken.length >= 32);

  const missingTokenReq = { headers: { origin: 'http://127.0.0.1:3000' }, url: '/api/state' } as IncomingMessage;
  assert.equal(isAuthorizedRequest(missingTokenReq, desktopCfg).authorized, false);

  const validReq = {
    headers: {
      origin: 'http://127.0.0.1:3000',
      authorization: `Bearer ${desktopCfg.localAuthToken}`,
    },
    url: '/api/state',
  } as IncomingMessage;
  assert.equal(isAuthorizedRequest(validReq, desktopCfg).authorized, true);

  const evilOriginReq = {
    headers: {
      origin: 'https://evil.example.com',
      authorization: `Bearer ${desktopCfg.localAuthToken}`,
    },
    url: '/api/state',
  } as IncomingMessage;
  assert.equal(isAuthorizedRequest(evilOriginReq, desktopCfg).authorized, false);
});

test('debounced atomic persistence flushes cleanly to disk and reloads without corruption', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypreste-nexus-test-'));
  const statePath = path.join(tmpDir, 'nexus-state.json');

  try {
    const store1 = new NexusStore({ stateFilePath: statePath, debounceMs: 50 });
    store1.updateSettings({ maxConcurrency: 4, maxRounds: 7 });
    await store1.flush();

    assert.equal(fs.existsSync(statePath), true);

    const store2 = new NexusStore({ stateFilePath: statePath, debounceMs: 50 });
    assert.equal(store2.getSnapshot().settings.maxConcurrency, 4);
    assert.equal(store2.getSnapshot().settings.maxRounds, 7);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
