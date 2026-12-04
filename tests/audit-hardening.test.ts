import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ExecutableDiscovery } from '../desktop/bridge/ExecutableDiscovery';
import { SubprocessManager } from '../desktop/bridge/SubprocessManager';
import {
  IPC_CHANNELS,
  isAllowedIpcChannel,
  validateDiscoverCandidates,
  validateLaunchSubprocessRequest,
  validateWorktreeSpec,
} from '../desktop/ipc/channels';
import { isTrustedRendererFrame } from '../desktop/main';
import { AdapterRegistry } from '../server/adapters/registry';
import { CentralOrchestrator, ConversationBusyError } from '../server/orchestration/engine';
import { NexusStore } from '../server/persistence/store';
import { isAuthorizedRequest, verifyTokenValue } from '../server/security/auth';
import { redactSecrets } from '../server/security/guard';
import { resolveLocalSecurityConfig } from '../server/security/localConfig';
import { validateSendMessageBody, validateWsClientFrame } from '../server/security/schemas';
import {
  bootstrapAuthSession,
  clearAuthSession,
  getApiUrl,
  getAuthHeaders,
  getAuthToken,
  getWsUrl,
  isDesktopBridgeActive,
} from '../src/services/authSession';
import type { ConversationRoom, ProjectWorkspace, WsEvent } from '../src/types/nexus';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createHarness(options?: { requireApproval?: boolean }) {
  const store = new NexusStore({ inMemoryOnly: true });
  const registry = new AdapterRegistry();
  const events: WsEvent[] = [];
  const orchestrator = new CentralOrchestrator((ev) => events.push(ev), store, registry);
  store.updateSettings({
    requireApprovalForWrite: options?.requireApproval ?? false,
    requireApprovalForCommands: options?.requireApproval ?? false,
    maxRounds: 6,
    maxConcurrency: 2,
    timeoutMs: 15_000,
  });
  return { store, registry, orchestrator, events };
}

function createTestConversation(
  store: NexusStore,
  id: string,
  participantIds: string[],
  mode: ConversationRoom['mode'] = 'conversation'
): ConversationRoom {
  const project = store.getSnapshot().projects[0];
  const now = new Date().toISOString();
  const room: ConversationRoom = {
    id,
    projectId: project.id,
    title: `Sala ${id}`,
    mode,
    participantIds,
    leaderAgentId: participantIds[0] ?? null,
    useDeterministicOrchestrator: true,
    maxRounds: 6,
    currentRound: 0,
    isRunning: false,
    pausedForApprovalId: null,
    createdAt: now,
    updatedAt: now,
  };
  return store.upsertConversation(room);
}

function createTestProject(id: string, name: string, localDirectory: string): ProjectWorkspace {
  const template = new NexusStore({ inMemoryOnly: true }).getSnapshot().projects[0];
  const now = new Date().toISOString();
  return {
    ...template,
    id,
    name,
    localDirectory,
    description: 'Projeto de teste de persistencia',
    createdAt: now,
    updatedAt: now,
  };
}

describe('Audit 1 & 2 — Auth Hardening (REST, WS, SSE) & Zero Credential Exposure', () => {
  const desktopCfg = resolveLocalSecurityConfig({
    NEXUS_RUNTIME: 'desktop',
    NEXUS_LOCAL_AUTH_TOKEN: 'super-secret-ephemeral-token-1234',
    PORT: '3471',
  });

  it('rejects credentials passed in URL query strings (?token=, ?access_token=, ?auth=)', () => {
    const res1 = isAuthorizedRequest(
      {
        headers: { origin: 'http://127.0.0.1:3471' },
        url: '/api/bootstrap?token=super-secret-ephemeral-token-1234',
      },
      desktopCfg
    );
    assert.equal(res1.authorized, false);
    assert.match(res1.reason ?? '', /URL/i);

    const res2 = isAuthorizedRequest(
      {
        headers: {
          authorization: 'Bearer super-secret-ephemeral-token-1234',
          origin: 'http://127.0.0.1:3471',
        },
        url: '/api/events?access_token=super-secret-ephemeral-token-1234',
      },
      desktopCfg
    );
    assert.equal(res2.authorized, false);
  });

  it('accepts valid Authorization Bearer and x-nexus-token headers and blocks unauthorized origins', () => {
    const bearerOk = isAuthorizedRequest(
      {
        headers: {
          authorization: 'Bearer super-secret-ephemeral-token-1234',
          origin: 'http://127.0.0.1:3471',
        },
        url: '/api/bootstrap',
      },
      desktopCfg
    );
    assert.equal(bearerOk.authorized, true);

    const customHeaderOk = isAuthorizedRequest(
      {
        headers: {
          'x-nexus-token': 'super-secret-ephemeral-token-1234',
          origin: 'http://localhost:3471',
        },
        url: '/api/events',
      },
      desktopCfg
    );
    assert.equal(customHeaderOk.authorized, true);

    const badOrigin = isAuthorizedRequest(
      {
        headers: {
          authorization: 'Bearer super-secret-ephemeral-token-1234',
          origin: 'https://malicious.example.com',
        },
        url: '/api/bootstrap',
      },
      desktopCfg
    );
    assert.equal(badOrigin.authorized, false);

    const missingToken = isAuthorizedRequest(
      {
        headers: { origin: 'http://127.0.0.1:3471' },
        url: '/api/bootstrap',
      },
      desktopCfg
    );
    assert.equal(missingToken.authorized, false);
  });

  it('validates in-band WebSocket auth:hello frames and timing-safe token verification', () => {
    const validFrame = validateWsClientFrame({
      type: 'auth:hello',
      token: 'super-secret-ephemeral-token-1234',
    });
    assert.equal(validFrame.ok, true);
    assert.equal(validFrame.data?.type, 'auth:hello');

    const invalidFrame = validateWsClientFrame({ type: 'auth:hello', token: '   ' });
    assert.equal(invalidFrame.ok, false);

    assert.equal(verifyTokenValue('super-secret-ephemeral-token-1234', desktopCfg).authorized, true);
    assert.equal(verifyTokenValue('wrong-token', desktopCfg).authorized, false);
  });

  it('redacts Bearer headers, x-nexus-token, API keys, and query tokens from logs', () => {
    const raw =
      'Authorization: Bearer tok_1234567890abcdef x-nexus-token: my_local_token_abc123 GET /ws?token=leak_me_now sk-proj-999999999999999999';
    const safe = redactSecrets(raw);
    assert.equal(safe.includes('tok_1234567890abcdef'), false);
    assert.equal(safe.includes('my_local_token_abc123'), false);
    assert.equal(safe.includes('leak_me_now'), false);
    assert.equal(safe.includes('sk-proj-999999999999999999'), false);
  });

  it('bootstraps authSession from Electron preload IPC strictly in memory without touching storage', async () => {
    clearAuthSession();

    const originalWindow = (globalThis as { window?: unknown }).window;
    let storageTouched = false;
    const mockStorage = {
      setItem: () => {
        storageTouched = true;
      },
      getItem: () => null,
    };

    (globalThis as { window?: unknown }).window = {
      localStorage: mockStorage,
      sessionStorage: mockStorage,
      location: { protocol: 'http:', host: '127.0.0.1:3471' },
      nexusDesktop: {
        getLocalServiceAuth: async () => ({
          apiBaseUrl: 'http://127.0.0.1:3471',
          wsUrl: 'ws://127.0.0.1:3471/ws',
          bearerToken: 'ipc-ephemeral-token-987654',
          issuedAt: new Date().toISOString(),
        }),
      },
    };

    try {
      await bootstrapAuthSession();
      assert.equal(isDesktopBridgeActive(), true);
      assert.equal(getAuthToken(), 'ipc-ephemeral-token-987654');
      assert.deepEqual(getAuthHeaders(), {
        Authorization: 'Bearer ipc-ephemeral-token-987654',
      });
      assert.equal(getApiUrl('/api/bootstrap'), 'http://127.0.0.1:3471/api/bootstrap');
      assert.equal(getWsUrl(), 'ws://127.0.0.1:3471/ws');
      assert.equal(getWsUrl().includes('ipc-ephemeral-token-987654'), false);
      assert.equal(storageTouched, false);
    } finally {
      clearAuthSession();
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});

describe('Audit 3 — Persistence Error Handling, Controlled Retries & Backup Recovery', () => {
  it('preserves dirty mutations on write failure, retries with backoff, and recovers automatically', async () => {
    const tmpDir = createTempDir('nexus-persist-retry-');
    const stateFile = path.join(tmpDir, 'nexus-state.json');

    let writeAttempts = 0;
    const store = new NexusStore({
      stateFilePath: stateFile,
      debounceMs: 15,
      retryBaseDelayMs: 25,
      maxRetries: 3,
      fsAdapter: {
        writeFile: (async (...args: Parameters<typeof fsPromises.writeFile>) => {
          writeAttempts += 1;
          if (writeAttempts <= 2) {
            throw new Error(`Simulated EBUSY write failure #${writeAttempts}`);
          }
          return fsPromises.writeFile(...args);
        }) as typeof fsPromises.writeFile,
      },
    });

    const seenEvents: string[] = [];
    store.onPersistenceEvent((ev) => seenEvents.push(ev.type));

    try {
      store.upsertProject(createTestProject('proj-resilient', 'Projeto Resiliente', '/workspace/resiliente'));

      const deadline = Date.now() + 1500;
      while (Date.now() < deadline) {
        const health = store.getPersistenceHealth();
        if (writeAttempts >= 3 && health.status === 'healthy' && !health.pendingMutations) {
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }

      const health = store.getPersistenceHealth();
      assert.ok(writeAttempts >= 3, `Expected at least 3 write attempts, got ${writeAttempts}`);
      assert.equal(health.status, 'healthy');
      assert.equal(health.pendingMutations, false);
      assert.ok(seenEvents.includes('persistence:retrying'));
      assert.ok(seenEvents.includes('persistence:recovered'));

      const reloaded = new NexusStore({ stateFilePath: stateFile });
      const found = reloaded.getSnapshot().projects.some((p) => p.name === 'Projeto Resiliente');
      assert.equal(found, true);
      reloaded.dispose();
    } finally {
      store.dispose();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enters degraded state after maxRetries exhaustion and recovers on manual retryPersistence()', async () => {
    const tmpDir = createTempDir('nexus-persist-degraded-');
    const stateFile = path.join(tmpDir, 'nexus-state.json');

    let shouldFail = true;
    const store = new NexusStore({
      stateFilePath: stateFile,
      debounceMs: 10,
      retryBaseDelayMs: 15,
      maxRetries: 1,
      fsAdapter: {
        writeFile: (async (...args: Parameters<typeof fsPromises.writeFile>) => {
          if (shouldFail) {
            throw new Error('Disk temporarily read-only');
          }
          return fsPromises.writeFile(...args);
        }) as typeof fsPromises.writeFile,
      },
    });

    const events: string[] = [];
    store.onPersistenceEvent((ev) => events.push(ev.type));

    try {
      store.updateSettings({ maxRounds: 8 });

      const deadline = Date.now() + 1000;
      while (Date.now() < deadline && store.getPersistenceHealth().status !== 'degraded') {
        await new Promise((r) => setTimeout(r, 20));
      }

      const degradedHealth = store.getPersistenceHealth();
      assert.equal(degradedHealth.status, 'degraded');
      assert.equal(degradedHealth.pendingMutations, true);
      assert.match(degradedHealth.lastError ?? '', /read-only/i);
      assert.ok(events.includes('persistence:error'));

      shouldFail = false;
      const recoveredHealth = await store.retryPersistence();
      assert.equal(recoveredHealth.status, 'healthy');
      assert.equal(recoveredHealth.pendingMutations, false);
      assert.ok(events.includes('persistence:recovered'));
    } finally {
      store.dispose();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('recovers cleanly from .bak when primary state file is corrupted', async () => {
    const tmpDir = createTempDir('nexus-persist-bak-');
    const stateFile = path.join(tmpDir, 'nexus-state.json');

    const writer = new NexusStore({ stateFilePath: stateFile, debounceMs: 10 });
    writer.upsertProject(createTestProject('proj-bak', 'Projeto Salvo Backup', '/workspace/backup-ok'));
    await writer.flush();
    writer.updateSettings({ maxRounds: 7 });
    await writer.flush();
    writer.dispose();

    fs.writeFileSync(stateFile, '{corrupted_json', 'utf-8');

    const reader = new NexusStore({ stateFilePath: stateFile });
    try {
      const health = reader.getPersistenceHealth();
      assert.equal(health.recoveredFromBackup, true);
      assert.ok(reader.getSnapshot().projects.some((p) => p.name === 'Projeto Salvo Backup'));
    } finally {
      reader.dispose();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Audit 4 & 5 — Non-Destructive Queueing, Explicit Interrupt & Race Conditions', () => {
  it('queues a second message by default while a run is active without cancelling the first task', async () => {
    const { store, orchestrator } = createHarness();
    const conv = createTestConversation(store, 'conv-queue-1', ['agent-codex', 'agent-qwen']);

    const first = await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Primeira tarefa em andamento',
      targetAgentIds: ['agent-codex'],
    });
    assert.equal(first.disposition, 'started');

    const second = await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Segunda tarefa enfileirada',
      targetAgentIds: ['agent-qwen'],
    });
    assert.equal(second.disposition, 'queued');
    assert.equal(second.queuePosition, 1);

    await orchestrator.waitForConversationIdle(conv.id);

    const updatedConv = store.getConversation(conv.id)!;
    assert.equal(updatedConv.isRunning, false);
    assert.equal(updatedConv.pendingMessageCount ?? 0, 0);

    const messages = store.getSnapshot().messages.filter((m) => m.conversationId === conv.id);
    const agentReplies = messages.filter((m) => m.senderRole === 'agent' && m.status === 'completed');
    const cancelledReplies = messages.filter((m) => m.status === 'cancelled');

    assert.equal(cancelledReplies.length, 0, 'First run should NOT have been cancelled');
    assert.ok(agentReplies.some((m) => m.senderId === 'agent-codex'), 'First task agent must complete');
    assert.ok(agentReplies.some((m) => m.senderId === 'agent-qwen'), 'Queued task agent must auto-drain and complete');
  });

  it('supports conflictStrategy="reject" (409) and conflictStrategy="interrupt" cleanly without race corruption', async () => {
    const { store, orchestrator } = createHarness();
    const conv = createTestConversation(store, 'conv-interrupt-1', ['agent-codex', 'agent-qwen']);

    await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Execucao longa inicial',
      targetAgentIds: ['agent-codex'],
    });

    await assert.rejects(
      () =>
        orchestrator.handleUserMessage({
          conversationId: conv.id,
          content: 'Mensagem rejeitada enquanto ocupado',
          conflictStrategy: 'reject',
        }),
      (err: unknown) => err instanceof ConversationBusyError && err.statusCode === 409
    );

    const interrupted = await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Substituir e rodar com Qwen agora',
      targetAgentIds: ['agent-qwen'],
      conflictStrategy: 'interrupt',
    });
    assert.equal(interrupted.disposition, 'interrupted_and_started');
    assert.equal(store.getConversation(conv.id)?.isRunning, true);

    await orchestrator.waitForConversationIdle(conv.id);
    const finalConv = store.getConversation(conv.id)!;
    assert.equal(finalConv.isRunning, false);

    const qwenCompleted = store
      .getSnapshot()
      .messages.some((m) => m.conversationId === conv.id && m.senderId === 'agent-qwen' && m.status === 'completed');
    assert.equal(qwenCompleted, true);
  });

  it('prevents double execution when resolveApproval is called concurrently twice', async () => {
    const { store, orchestrator } = createHarness({ requireApproval: true });
    const conv = createTestConversation(
      store,
      'conv-approval-atomic',
      ['agent-claude', 'agent-codex', 'agent-deepseek'],
      'autonomous'
    );

    await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Implemente escrita de arquivos e refatore o modulo principal',
    });
    await orchestrator.waitForConversationIdle(conv.id);

    const pendingApproval = store
      .getSnapshot()
      .approvals.find((a) => a.conversationId === conv.id && a.status === 'pending');
    assert.ok(pendingApproval, 'Expected pending approval');

    let resumedEventCount = 0;
    orchestrator.onEvent('approval:resumed', () => {
      resumedEventCount += 1;
    });
    const beforeResumeAgentMsgs = store
      .getSnapshot()
      .messages.filter((m) => m.conversationId === conv.id && m.senderRole === 'agent' && m.status === 'completed').length;

    const [r1, r2] = await Promise.all([
      orchestrator.resolveApproval(pendingApproval.id, 'approved'),
      orchestrator.resolveApproval(pendingApproval.id, 'approved'),
    ]);
    assert.ok(r1);
    assert.ok(r2);

    await orchestrator.waitForConversationIdle(conv.id);

    const afterResumeAgentMsgs = store
      .getSnapshot()
      .messages.filter((m) => m.conversationId === conv.id && m.senderRole === 'agent' && m.status === 'completed').length;
    assert.equal(resumedEventCount, 1, 'approval:resumed must emit strictly once');
    assert.ok(afterResumeAgentMsgs > beforeResumeAgentMsgs, 'Post-approval turns must complete once');
  });

  it('clears paused checkpoint on cancel so a late approval cannot resurrect a cancelled run', async () => {
    const { store, orchestrator } = createHarness({ requireApproval: true });
    const conv = createTestConversation(
      store,
      'conv-approval-cancel',
      ['agent-claude', 'agent-codex'],
      'autonomous'
    );

    await orchestrator.handleUserMessage({
      conversationId: conv.id,
      content: 'Execute comando npm run build e atualize o deploy',
    });
    await orchestrator.waitForConversationIdle(conv.id);

    const pendingApproval = store
      .getSnapshot()
      .approvals.find((a) => a.conversationId === conv.id && a.status === 'pending');
    assert.ok(pendingApproval);

    const beforeCancelCompleted = store
      .getSnapshot()
      .messages.filter((m) => m.conversationId === conv.id && m.senderRole === 'agent' && m.status === 'completed').length;

    await orchestrator.cancelConversation(conv.id);
    assert.equal(store.getConversation(conv.id)?.pausedForApprovalId, null);

    let resumedAfterCancel = 0;
    orchestrator.onEvent('approval:resumed', () => {
      resumedAfterCancel += 1;
    });

    await orchestrator.resolveApproval(pendingApproval.id, 'approved');
    await orchestrator.waitForConversationIdle(conv.id);

    const afterLateApproveCompleted = store
      .getSnapshot()
      .messages.filter((m) => m.conversationId === conv.id && m.senderRole === 'agent' && m.status === 'completed').length;
    assert.equal(resumedAfterCancel, 0, 'Cancelled approval checkpoint must never resume');
    assert.equal(afterLateApproveCompleted, beforeCancelCompleted);
  });

  it('validates conflictStrategy in REST schema validator', () => {
    assert.equal(validateSendMessageBody({ content: 'Oi', conflictStrategy: 'queue' }).ok, true);
    assert.equal(validateSendMessageBody({ content: 'Oi', conflictStrategy: 'interrupt' }).ok, true);
    assert.equal(validateSendMessageBody({ content: 'Oi', conflictStrategy: 'invalid_mode' }).ok, false);
  });
});

describe('Audit 6, 7 & 8 — Electron IPC Validation, Honest CLI Discovery & Secure SubprocessManager', () => {
  it('enforces strict IPC channel allowlist, origin checks, and payload injection rejection', () => {
    assert.equal(isAllowedIpcChannel(IPC_CHANNELS.AUTH_HANDSHAKE), true);
    assert.equal(isAllowedIpcChannel('shell:exec'), false);

    assert.equal(isTrustedRendererFrame('http://127.0.0.1:3471/', 3471), true);
    assert.equal(isTrustedRendererFrame('http://localhost:3471/chat', 3471), true);
    assert.equal(isTrustedRendererFrame('https://evil.example.com/', 3471), false);
    assert.equal(isTrustedRendererFrame('http://127.0.0.1:9999/', 3471), false);

    assert.equal(validateDiscoverCandidates(['codex', 'claude']).ok, true);
    assert.equal(validateDiscoverCandidates(['codex && calc.exe']).ok, false);

    assert.equal(
      validateWorktreeSpec({
        projectDirectory: '/workspace/app',
        agentSlug: 'codex',
        branchName: 'nexus/codex/t1',
        worktreePath: '/workspace/app/.nexus-worktrees/codex-t1',
      }).ok,
      true
    );
    assert.equal(
      validateWorktreeSpec({
        projectDirectory: '/workspace/app',
        agentSlug: 'codex',
        branchName: 'nexus/../../escape',
        worktreePath: '/workspace/app/../../etc',
      }).ok,
      false
    );

    const badSubprocess = validateLaunchSubprocessRequest({
      requestId: 'req-1',
      sessionId: 'sess-1',
      executablePath: 'codex; rm -rf /',
      agent: {
        id: 'a1',
        slug: 'codex',
        name: 'Codex',
        executablePath: 'codex; rm -rf /',
        integrationType: 'CLI',
        isSimulated: false,
      },
      args: ['--version'],
      workingDirectory: '/workspace',
      grantedPermissions: ['read_files'],
      timeoutMs: 5000,
    });
    assert.equal(badSubprocess.ok, false);
  });

  it('honestly reports nonexistent CLI binaries as installed=false without faking connections', async () => {
    const discovery = new ExecutableDiscovery({ timeoutMs: 1500 });
    const results = await discovery.discover(['nonexistent-nexus-cli-999']);
    assert.equal(results.length, 1);
    assert.equal(results[0].installed, false);
    assert.equal(results[0].resolvedPath, null);
    assert.equal(results[0].detectedVersion, null);
  });

  it('spawns real subprocesses with shell=false, redacts secrets, enforces cwd confinement, isolates sessions, and cancels cleanly', async () => {
    const workspaceDir = createTempDir('nexus-subproc-ws-');
    const outsideDir = createTempDir('nexus-subproc-outside-');
    const streamed: string[] = [];

    const manager = new SubprocessManager({
      authorizedDirectories: [workspaceDir],
      killGracePeriodMs: 100,
      onStream: (ev) => {
        if (ev.stream === 'stdout') {
          streamed.push(ev.data);
        }
      },
    });

    const nodeAgent = {
      id: 'a',
      slug: 'node',
      name: 'Node',
      executablePath: process.execPath,
      integrationType: 'CLI' as const,
      isSimulated: false,
    };

    try {
      assert.throws(() => {
        manager.launch({
          requestId: 'req-outside',
          sessionId: 'sess-outside',
          executablePath: process.execPath,
          agent: nodeAgent,
          args: ['-e', 'console.log("nope")'],
          workingDirectory: outsideDir,
          grantedPermissions: ['run_commands'],
          timeoutMs: 3000,
        });
      }, /fora dos workspaces autorizados/i);

      const run1 = manager.launch({
        requestId: 'req-redact',
        sessionId: 'sess-a',
        executablePath: process.execPath,
        agent: nodeAgent,
        args: ['-e', 'console.log("hello Bearer secret_token_1234567890 ok")'],
        workingDirectory: workspaceDir,
        grantedPermissions: ['run_commands'],
        timeoutMs: 5000,
      });
      const exit1 = await run1.exitPromise;
      assert.equal(exit1.exitCode, 0);
      assert.equal(exit1.cancelled, false);
      const output = streamed.join('');
      assert.ok(output.includes('hello'));
      assert.equal(output.includes('secret_token_1234567890'), false);

      const longA = manager.launch({
        requestId: 'req-long-a',
        sessionId: 'sess-alpha',
        executablePath: process.execPath,
        agent: nodeAgent,
        args: ['-e', 'setTimeout(() => {}, 30000)'],
        workingDirectory: workspaceDir,
        grantedPermissions: ['run_commands'],
        timeoutMs: 20_000,
      });
      const longB = manager.launch({
        requestId: 'req-long-b',
        sessionId: 'sess-beta',
        executablePath: process.execPath,
        agent: { ...nodeAgent, id: 'b' },
        args: ['-e', 'setTimeout(() => {}, 30000)'],
        workingDirectory: workspaceDir,
        grantedPermissions: ['run_commands'],
        timeoutMs: 20_000,
      });

      assert.equal(manager.listActiveSessions().length, 2);

      const cancelledAlpha = await manager.cancelSession('sess-alpha');
      assert.equal(cancelledAlpha, 1);
      const summaryA = await longA.exitPromise;
      assert.equal(summaryA.cancelled, true);
      assert.equal(manager.listActiveSessions().length, 1);
      assert.equal(manager.listActiveSessions()[0].sessionId, 'sess-beta');

      const cancelledBeta = await manager.cancel('req-long-b');
      assert.equal(cancelledBeta, true);
      const summaryB = await longB.exitPromise;
      assert.equal(summaryB.cancelled, true);
      assert.equal(manager.listActiveSessions().length, 0);
    } finally {
      await manager.cancelAll();
      fs.rmSync(workspaceDir, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});
