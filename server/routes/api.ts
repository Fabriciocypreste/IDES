import crypto from 'crypto';
import express from 'express';
import type {
  AgentConnection,
  CollaborationMode,
  ConversationRoom,
  KanbanTask,
  MemoryEntry,
  PermissionKey,
  ProjectDocument,
  ProjectRule,
  ProjectWorkspace,
  WsEvent,
} from '../../src/types/nexus';
import { adapterRegistry } from '../adapters/registry';
import { CentralOrchestrator, ConversationBusyError } from '../orchestration/engine';
import { nexusStore } from '../persistence/store';
import { sanitizeText, validateCommandInput } from '../security/guard';
import {
  validateCreateAgentBody,
  validateCreateConversationBody,
  validateCreateProjectBody,
  validateMemoryBody,
  validatePermissionsArray,
  validateSendMessageBody,
  validateSettingsPatchBody,
  validateTaskBody,
  validateUpdateAgentBody,
  validateUpdateConversationBody,
} from '../security/schemas';

export function createApiRouter(orchestrator: CentralOrchestrator, broadcast: (event: WsEvent) => void) {
  const router = express.Router();

  // Full state hydration
  router.get('/state', (_req, res) => {
    res.json(nexusStore.getSnapshot());
  });

  // Explicit platform capabilities matrix: Real vs Simulated vs Planned (Desktop Windows 11)
  router.get('/capabilities', (_req, res) => {
    res.json({
      runtime: nexusStore.getSnapshot().environment,
      real: [
        'Orquestrador central orientado a eventos com filas independentes por conversa',
        'Roteamento dinâmico entre agentes (@menções, revisão e pedido de ajuda) com prevenção de loops',
        'Controle global de concorrência (maxConcurrency), cancelamento efetivo e timeout',
        'Fluxo verificável de aprovação humana com pausa em checkpoint e retomada condicional',
        'Validação por schema em endpoints REST e frames WebSocket + autenticação local pronta para Desktop',
        'Persistência atômica assíncrona com debounce (.tmp + backup .bak + flush no encerramento)',
        'Isolamento estrito de contexto, memória e regras permanentes por projeto',
        'Registro multi-instância de adaptadores suportando múltiplas conexões e modelos por fornecedor',
      ],
      simulated: [
        'Adaptadores de demonstração Web (SimulatedAgentAdapter) sem dependência de APIs pagas ou CLIs locais',
        'Métricas de consumo de tokens e latência marcadas explicitamente como Demonstração quando simuladas',
        'Preview de terminal em sandbox web (valida comandos via Security Guard sem executar no SO hospedeiro)',
      ],
      plannedDesktopWindows11: [
        'Descoberta automática e execução real de CLIs locais (Codex, Claude Code, Qwen Code, Gemini CLI, Cline, Roo Code, OpenCode)',
        'Electron Local Agent Bridge sobre 127.0.0.1 com token efêmero de sessão por inicialização',
        'Persistência nativa em SQLite (better-sqlite3) substituindo o snapshot JSON atômico',
        'Armazenamento de credenciais no Windows Credential Manager / DPAPI',
        'Checkout real de Git Worktree por agente e transporte MCP nativo',
      ],
    });
  });

  // Provider adapter catalog (multi-instance registry)
  router.get('/providers', (_req, res) => {
    res.json({
      providers: adapterRegistry.listProviders(),
      activeAdapterInstances: adapterRegistry.getActiveInstanceCount(),
    });
  });

  // Persistence health & manual recovery retry
  router.get('/persistence/health', (_req, res) => {
    res.json(nexusStore.getPersistenceHealth());
  });

  router.post('/persistence/retry', async (_req, res) => {
    const health = await nexusStore.retryPersistence();
    broadcast({ type: 'persistence:status', payload: health });
    res.status(health.status === 'healthy' ? 200 : 503).json(health);
  });

  // Reset demo data
  router.post('/state/reset', (_req, res) => {
    for (const conv of nexusStore.getSnapshot().conversations) {
      orchestrator.cancelConversation(conv.id, 'replaced');
    }
    const snap = nexusStore.resetToSeed();
    broadcast({ type: 'state:init', payload: snap });
    res.json(snap);
  });

  // Export backup JSON
  router.get('/backup/export', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="cypreste-ai-nexus-backup.json"');
    res.json(nexusStore.getSnapshot());
  });

  // --- Agents & Connections ---
  router.post('/agents', (req, res) => {
    const check = validateCreateAgentBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    const name = sanitizeText(body.name, 80);
    const slug = sanitizeText(body.slug || name.replace(/[^a-zA-Z0-9]/g, ''), 40) || `Agent${Date.now()}`;
    const isSimulated = Boolean(body.isSimulated);
    const integrationType = body.integrationType || 'Custom';
    const adapterType = isSimulated
      ? 'mock'
      : integrationType === 'CLI'
        ? 'cli'
        : integrationType === 'API'
          ? 'api'
          : integrationType === 'SDK'
            ? 'sdk'
            : 'custom';
    const validatedPerms = body.permissions !== undefined ? validatePermissionsArray(body.permissions) : null;
    const permissions: PermissionKey[] =
      validatedPerms && validatedPerms.length > 0 ? validatedPerms : ['chat_only'];

    const agent: AgentConnection = {
      id: typeof body.id === 'string' && body.id.trim() ? sanitizeText(body.id, 60) : `agent-${crypto.randomUUID().slice(0, 8)}`,
      slug,
      name,
      logoCode: sanitizeText(body.logoCode || name.slice(0, 2).toUpperCase(), 3) || 'AG',
      accentColor: typeof body.accentColor === 'string' ? body.accentColor.slice(0, 20) : '#528DCC',
      provider: sanitizeText(body.provider || 'Personalizado', 60),
      model: sanitizeText(body.model || 'custom-model', 80),
      integrationType,
      executablePath: sanitizeText(body.executablePath || '', 260),
      customArgs: sanitizeText(body.customArgs || '', 260),
      workingDirectory: sanitizeText(body.workingDirectory || '', 260),
      authMethod: isSimulated ? 'simulation_demo' : body.authMethod || 'local_socket',
      permissions: [...permissions],
      specialty: sanitizeText(body.specialty || 'Agente Especialista', 100),
      description: sanitizeText(body.description || 'Agente personalizado adicionado ao catálogo modular.', 300),
      status: isSimulated ? 'simulation' : integrationType === 'CLI' ? 'not_installed' : 'disconnected',
      enabled: body.enabled !== false,
      isSimulated,
      adapterType,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastError: isSimulated ? null : 'Conexão real ainda não testada ou bridge local indisponível no ambiente cloud.',
      usage: { requestsCount: 0, estimatedTokens: 0, isDemoMetric: isSimulated },
      capabilities: {
        streaming: true,
        mentions: true,
        codeDiff: Boolean(body.capabilities?.codeDiff ?? true),
        fileRead: permissions.includes('read_files'),
        fileWrite: permissions.includes('write_files'),
        mcpReady: integrationType === 'MCP',
      },
    };

    nexusStore.upsertAgent(agent);
    adapterRegistry.invalidate(agent.id);
    nexusStore.addAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId: null,
      timestamp: new Date().toISOString(),
      actor: 'Usuário',
      action: 'connection.saved',
      severity: 'info',
      details: `Conexão "${agent.name}" (${agent.provider} / ${agent.model} · ${agent.isSimulated ? 'Simulação' : agent.integrationType}) salva.`,
    });
    broadcast({ type: 'state:sync', payload: { agents: nexusStore.getAgents(), auditLogs: nexusStore.getSnapshot().auditLogs } });
    res.status(201).json(agent);
  });

  router.patch('/agents/:id', (req, res) => {
    const existing = nexusStore.getAgent(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Agente não encontrado.' });
      return;
    }
    const check = validateUpdateAgentBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    const isSimulated = typeof body.isSimulated === 'boolean' ? body.isSimulated : existing.isSimulated;
    const integrationType = body.integrationType ?? existing.integrationType;
    const nextPermissions =
      body.permissions !== undefined ? validatePermissionsArray(body.permissions) ?? existing.permissions : existing.permissions;

    const updated: AgentConnection = {
      ...existing,
      name: body.name !== undefined ? sanitizeText(body.name, 80) : existing.name,
      slug: body.slug !== undefined ? sanitizeText(body.slug, 40) : existing.slug,
      logoCode: body.logoCode !== undefined ? sanitizeText(body.logoCode, 3) : existing.logoCode,
      provider: body.provider !== undefined ? sanitizeText(body.provider, 60) : existing.provider,
      model: body.model !== undefined ? sanitizeText(body.model, 80) : existing.model,
      integrationType,
      executablePath: body.executablePath !== undefined ? sanitizeText(body.executablePath, 260) : existing.executablePath,
      customArgs: body.customArgs !== undefined ? sanitizeText(body.customArgs, 260) : existing.customArgs,
      workingDirectory: body.workingDirectory !== undefined ? sanitizeText(body.workingDirectory, 260) : existing.workingDirectory,
      authMethod: body.authMethod !== undefined ? body.authMethod : existing.authMethod,
      permissions: nextPermissions,
      specialty: body.specialty !== undefined ? sanitizeText(body.specialty, 100) : existing.specialty,
      description: body.description !== undefined ? sanitizeText(body.description, 300) : existing.description,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled,
      isSimulated,
      adapterType: isSimulated
        ? 'mock'
        : integrationType === 'CLI'
          ? 'cli'
          : integrationType === 'API'
            ? 'api'
            : integrationType === 'SDK'
              ? 'sdk'
              : 'custom',
      status: isSimulated
        ? 'simulation'
        : existing.status === 'simulation'
          ? integrationType === 'CLI'
            ? 'not_installed'
            : 'disconnected'
          : existing.status,
      capabilities: {
        ...existing.capabilities,
        fileRead: nextPermissions.includes('read_files'),
        fileWrite: nextPermissions.includes('write_files'),
        mcpReady: integrationType === 'MCP',
      },
    };

    nexusStore.upsertAgent(updated);
    adapterRegistry.invalidate(updated.id);
    broadcast({ type: 'state:sync', payload: { agents: nexusStore.getAgents() } });
    res.json(updated);
  });

  router.delete('/agents/:id', (req, res) => {
    const deleted = nexusStore.deleteAgent(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Agente não encontrado.' });
      return;
    }
    adapterRegistry.invalidate(req.params.id);
    broadcast({
      type: 'state:sync',
      payload: { agents: nexusStore.getAgents(), conversations: nexusStore.getSnapshot().conversations },
    });
    res.json({ deleted: true });
  });

  router.post('/agents/:id/test', async (req, res) => {
    const agent = nexusStore.getAgent(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agente não encontrado.' });
      return;
    }
    const adapter = adapterRegistry.resolve(agent);
    const result = await adapter.healthCheck(agent);
    agent.status = result.status;
    agent.lastCheckedAt = result.checkedAt;
    agent.lastLatencyMs = result.latencyMs;
    agent.lastError = result.status === 'simulation' || result.status === 'connected' ? null : result.message;
    nexusStore.upsertAgent(agent);

    nexusStore.addAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId: null,
      timestamp: result.checkedAt,
      actor: 'Connection Tester',
      action: 'connection.tested',
      severity: result.isSimulated ? 'info' : 'warning',
      details: `${agent.name}: status=${result.status} (${result.message})`,
    });

    broadcast({
      type: 'state:sync',
      payload: { agents: nexusStore.getAgents(), auditLogs: nexusStore.getSnapshot().auditLogs },
    });
    res.json({ agent, result });
  });

  // --- Projects ---
  router.post('/projects', (req, res) => {
    const check = validateCreateProjectBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    const name = sanitizeText(body.name, 80);
    const validatedPerms = body.permissions !== undefined ? validatePermissionsArray(body.permissions) : null;
    const now = new Date().toISOString();
    const project: ProjectWorkspace = {
      id: `proj-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description: sanitizeText(body.description || '', 400),
      localDirectory: sanitizeText(body.localDirectory || `C:\\Workspaces\\${name}`, 260),
      gitRepository: sanitizeText(body.gitRepository || '', 260),
      activeBranch: sanitizeText(body.activeBranch || 'main', 80),
      availableAgentIds: Array.isArray(body.availableAgentIds)
        ? body.availableAgentIds.filter((id: unknown): id is string => typeof id === 'string')
        : nexusStore.getAgents().filter((a) => a.enabled).slice(0, 4).map((a) => a.id),
      permanentRules: [
        {
          id: `rule-${crypto.randomUUID().slice(0, 6)}`,
          title: 'Isolamento de contexto do workspace',
          content: `Manter histórico, memória e arquivos estritamente isolados no projeto ${name}.`,
          locked: true,
          updatedAt: now,
        },
      ],
      documents: [],
      permissions: validatedPerms && validatedPerms.length > 0 ? validatedPerms : ['chat_only', 'read_files'],
      createdAt: now,
      updatedAt: now,
    };

    nexusStore.upsertProject(project);
    broadcast({ type: 'state:sync', payload: { projects: nexusStore.getProjects() } });
    res.status(201).json(project);
  });

  router.post('/projects/:id/rules', (req, res) => {
    const project = nexusStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const title = sanitizeText(req.body?.title, 120);
    const content = sanitizeText(req.body?.content, 2000);
    if (!title || !content) {
      res.status(400).json({ error: 'Título e conteúdo da regra são obrigatórios.' });
      return;
    }
    const rule: ProjectRule = {
      id: `rule-${crypto.randomUUID().slice(0, 8)}`,
      title,
      content,
      locked: true,
      updatedAt: new Date().toISOString(),
    };
    project.permanentRules.push(rule);
    project.updatedAt = new Date().toISOString();
    nexusStore.upsertProject(project);
    broadcast({ type: 'state:sync', payload: { projects: nexusStore.getProjects() } });
    res.status(201).json(project);
  });

  router.post('/projects/:id/documents', (req, res) => {
    const project = nexusStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    const filename = sanitizeText(req.body?.filename, 120);
    const content = sanitizeText(req.body?.content, 12000);
    if (!filename || !content) {
      res.status(400).json({ error: 'Nome do arquivo e conteúdo são obrigatórios.' });
      return;
    }
    const upper = filename.toUpperCase();
    const kind: ProjectDocument['kind'] = upper.includes('README')
      ? 'README'
      : upper.includes('AGENTS')
        ? 'AGENTS'
        : 'TECH_SPEC';
    project.documents.push({
      id: `doc-${crypto.randomUUID().slice(0, 8)}`,
      filename,
      kind,
      content,
      importedAt: new Date().toISOString(),
    });
    project.updatedAt = new Date().toISOString();
    nexusStore.upsertProject(project);
    broadcast({ type: 'state:sync', payload: { projects: nexusStore.getProjects() } });
    res.status(201).json(project);
  });

  // --- Conversations ---
  router.post('/conversations', (req, res) => {
    const check = validateCreateConversationBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload inválido.', details: check.errors });
      return;
    }
    const data = check.data;
    const project = nexusStore.getProject(data.projectId);
    if (!project) {
      res.status(400).json({ error: 'Projeto inválido.' });
      return;
    }
    // Filter participantIds strictly against registered agents
    const validAgentIds = new Set(nexusStore.getAgents().map((a) => a.id));
    const filteredParticipants = data.participantIds.filter((id) => validAgentIds.has(id));
    const now = new Date().toISOString();
    const conv: ConversationRoom = {
      id: `conv-${crypto.randomUUID().slice(0, 8)}`,
      projectId: project.id,
      title: sanitizeText(data.title, 120),
      mode: data.mode,
      participantIds: filteredParticipants,
      leaderAgentId:
        data.leaderAgentId && filteredParticipants.includes(data.leaderAgentId)
          ? data.leaderAgentId
          : filteredParticipants[0] ?? null,
      useDeterministicOrchestrator: data.useDeterministicOrchestrator,
      maxRounds: data.maxRounds ?? nexusStore.getSnapshot().settings.maxRounds,
      currentRound: 0,
      isRunning: false,
      pausedForApprovalId: null,
      createdAt: now,
      updatedAt: now,
    };
    nexusStore.upsertConversation(conv);
    broadcast({ type: 'state:sync', payload: { conversations: nexusStore.getSnapshot().conversations } });
    res.status(201).json(conv);
  });

  router.patch('/conversations/:id', (req, res) => {
    const existing = nexusStore.getConversation(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    const check = validateUpdateConversationBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    const validAgentIds = new Set(nexusStore.getAgents().map((a) => a.id));
    const nextParticipants = Array.isArray(body.participantIds)
      ? body.participantIds.filter((id: string) => validAgentIds.has(id))
      : existing.participantIds;

    const updated: ConversationRoom = {
      ...existing,
      title: body.title ? sanitizeText(body.title, 120) : existing.title,
      mode: (body.mode as CollaborationMode) ?? existing.mode,
      participantIds: nextParticipants,
      leaderAgentId:
        body.leaderAgentId !== undefined
          ? body.leaderAgentId && nextParticipants.includes(body.leaderAgentId)
            ? body.leaderAgentId
            : null
          : existing.leaderAgentId,
      useDeterministicOrchestrator:
        typeof body.useDeterministicOrchestrator === 'boolean'
          ? body.useDeterministicOrchestrator
          : existing.useDeterministicOrchestrator,
      maxRounds: body.maxRounds ? Math.max(1, Math.min(12, Number(body.maxRounds))) : existing.maxRounds,
      updatedAt: new Date().toISOString(),
    };
    nexusStore.upsertConversation(updated);
    broadcast({ type: 'conversation:updated', payload: updated });
    res.json(updated);
  });

  router.delete('/conversations/:id', (req, res) => {
    orchestrator.cancelConversation(req.params.id);
    const ok = nexusStore.deleteConversation(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    broadcast({
      type: 'state:sync',
      payload: {
        conversations: nexusStore.getSnapshot().conversations,
        messages: nexusStore.getSnapshot().messages,
        queue: nexusStore.getSnapshot().queue,
      },
    });
    res.json({ deleted: true });
  });

  router.post('/conversations/:id/messages', async (req, res) => {
    const check = validateSendMessageBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Mensagem inválida.', details: check.errors });
      return;
    }
    try {
      const result = await orchestrator.handleUserMessage({
        conversationId: req.params.id,
        content: check.data.content,
        attachments: check.data.attachments as any[],
        targetAgentIds: check.data.targetAgentIds,
        conflictStrategy: check.data.conflictStrategy,
      });
      res.status(result.disposition === 'queued' ? 202 : 201).json(result);
    } catch (err) {
      if (err instanceof ConversationBusyError) {
        res.status(409).json({
          error: err.message,
          code: err.code,
          isPausedForApproval: err.isPausedForApproval,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao enviar mensagem.' });
    }
  });

  router.post('/conversations/:id/cancel', (req, res) => {
    const conv = nexusStore.getConversation(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    const cancelled = orchestrator.cancelConversation(req.params.id, 'user');
    res.json({ cancelled });
  });

  // --- Tasks (Kanban) ---
  router.post('/tasks', (req, res) => {
    const check = validateTaskBody(req.body, true);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload de tarefa inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    if (!nexusStore.getProject(body.projectId)) {
      res.status(400).json({ error: 'Projeto da tarefa não encontrado.' });
      return;
    }
    const now = new Date().toISOString();
    const task: KanbanTask = {
      id: `task-${crypto.randomUUID().slice(0, 8)}`,
      projectId: body.projectId,
      conversationId: typeof body.conversationId === 'string' ? body.conversationId : null,
      title: sanitizeText(body.title, 140),
      description: sanitizeText(body.description || '', 800),
      column: body.column || 'pending',
      assigneeAgentId: typeof body.assigneeAgentId === 'string' ? body.assigneeAgentId : null,
      participantAgentIds: Array.isArray(body.participantAgentIds) ? body.participantAgentIds : [],
      dependencies: Array.isArray(body.dependencies) ? body.dependencies : [],
      evidence: Array.isArray(body.evidence) ? body.evidence : [],
      modifiedFiles: Array.isArray(body.modifiedFiles) ? body.modifiedFiles : [],
      progress: Number(body.progress) || 0,
      resultSummary: sanitizeText(body.resultSummary || '', 500),
      priority: body.priority || 'medium',
      createdAt: now,
      updatedAt: now,
    };
    nexusStore.upsertTask(task);
    broadcast({ type: 'task:updated', payload: task });
    res.status(201).json(task);
  });

  router.patch('/tasks/:id', (req, res) => {
    const existing = nexusStore.getSnapshot().tasks.find((t) => t.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Tarefa não encontrada.' });
      return;
    }
    const check = validateTaskBody(req.body, false);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Atualização de tarefa inválida.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    const updated: KanbanTask = {
      ...existing,
      title: body.title !== undefined ? sanitizeText(body.title, 140) : existing.title,
      description: body.description !== undefined ? sanitizeText(body.description, 800) : existing.description,
      column: body.column ?? existing.column,
      assigneeAgentId: body.assigneeAgentId !== undefined ? body.assigneeAgentId : existing.assigneeAgentId,
      priority: body.priority ?? existing.priority,
      progress: body.progress !== undefined ? Number(body.progress) : existing.progress,
      resultSummary: body.resultSummary !== undefined ? sanitizeText(body.resultSummary, 500) : existing.resultSummary,
      updatedAt: new Date().toISOString(),
    };
    nexusStore.upsertTask(updated);
    broadcast({ type: 'task:updated', payload: updated });
    res.json(updated);
  });

  router.delete('/tasks/:id', (req, res) => {
    const deleted = nexusStore.deleteTask(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Tarefa não encontrada.' });
      return;
    }
    broadcast({ type: 'state:sync', payload: { tasks: nexusStore.getSnapshot().tasks } });
    res.json({ deleted: true });
  });

  // --- Shared Memory ---
  router.post('/memory', (req, res) => {
    const check = validateMemoryBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Payload de memória inválido.', details: check.errors });
      return;
    }
    const body = check.data as Record<string, any>;
    if (!nexusStore.getProject(body.projectId)) {
      res.status(400).json({ error: 'Projeto da memória não encontrado.' });
      return;
    }
    const now = new Date().toISOString();
    const entry: MemoryEntry = {
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      projectId: body.projectId,
      category: body.category || 'technical_decision',
      title: sanitizeText(body.title, 140),
      summary: sanitizeText(body.summary || '', 300),
      content: sanitizeText(body.content || '', 4000),
      sourceRef: sanitizeText(body.sourceRef || 'Manual', 120),
      authorId: 'user',
      authorName: 'Usuário',
      protectedRule: Boolean(body.protectedRule),
      tags: Array.isArray(body.tags) ? body.tags.map((t: string) => sanitizeText(t, 32)).filter(Boolean) : [],
      createdAt: now,
      updatedAt: now,
    };
    nexusStore.upsertMemory(entry);
    broadcast({ type: 'state:sync', payload: { memory: nexusStore.getSnapshot().memory } });
    res.status(201).json(entry);
  });

  router.delete('/memory/:id', (req, res) => {
    const target = nexusStore.getSnapshot().memory.find((m) => m.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Item de memória não encontrado.' });
      return;
    }
    if (target.protectedRule && req.query.force !== 'true') {
      res.status(403).json({ error: 'Regra protegida exige confirmação explícita do usuário.' });
      return;
    }
    nexusStore.deleteMemory(req.params.id);
    broadcast({ type: 'state:sync', payload: { memory: nexusStore.getSnapshot().memory } });
    res.json({ deleted: true });
  });

  // --- Approvals ---
  router.post('/approvals/:id/decision', (req, res) => {
    const decision = req.body?.decision;
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Decisão inválida. Use "approved" ou "rejected".' });
      return;
    }
    const item = orchestrator.resolveApproval(req.params.id, decision);
    if (!item) {
      res.status(404).json({ error: 'Solicitação de aprovação não encontrada.' });
      return;
    }
    res.json(item);
  });

  // --- Files & Code Collaboration ---
  router.post('/files/:id/revert', (req, res) => {
    const file = nexusStore.getSnapshot().files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    file.content = file.previousContent;
    file.lastModifiedBy = 'Usuário (Reversão)';
    file.updatedAt = new Date().toISOString();
    nexusStore.upsertFile(file);
    nexusStore.addAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId: file.projectId,
      timestamp: file.updatedAt,
      actor: 'Usuário',
      action: 'file.reverted',
      severity: 'info',
      details: `Alterações revertidas em ${file.path}.`,
    });
    broadcast({
      type: 'state:sync',
      payload: { files: nexusStore.getSnapshot().files, auditLogs: nexusStore.getSnapshot().auditLogs },
    });
    res.json(file);
  });

  router.patch('/files/:id/lock', (req, res) => {
    const file = nexusStore.getSnapshot().files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const rawLock = req.body?.writeLockAgentId;
    if (rawLock !== null && rawLock !== undefined && typeof rawLock !== 'string') {
      res.status(400).json({ error: 'writeLockAgentId deve ser string ou null.' });
      return;
    }
    const lockAgentId: string | null = rawLock ?? null;
    if (lockAgentId && !nexusStore.getAgent(lockAgentId)) {
      res.status(400).json({ error: 'Agente informado para write-lock não existe.' });
      return;
    }
    file.writeLockAgentId = lockAgentId;
    file.reviewingAgentIds = file.reviewingAgentIds.filter((id) => id !== lockAgentId);
    file.updatedAt = new Date().toISOString();
    nexusStore.upsertFile(file);
    broadcast({ type: 'state:sync', payload: { files: nexusStore.getSnapshot().files } });
    res.json(file);
  });

  router.put('/files/:id', (req, res) => {
    const file = nexusStore.getSnapshot().files.find((f) => f.id === req.params.id);
    if (!file) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const nextContent = typeof req.body?.content === 'string' ? req.body.content.slice(0, 50000) : null;
    if (nextContent === null) {
      res.status(400).json({ error: 'Conteúdo do arquivo é obrigatório.' });
      return;
    }
    file.previousContent = file.content;
    file.content = nextContent;
    file.lastModifiedBy = 'Usuário (Editor)';
    file.updatedAt = new Date().toISOString();
    nexusStore.upsertFile(file);
    nexusStore.addAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId: file.projectId,
      timestamp: file.updatedAt,
      actor: 'Usuário',
      action: 'file.updated',
      severity: 'info',
      details: `Arquivo ${file.path} atualizado com diff registrado.`,
    });
    broadcast({
      type: 'state:sync',
      payload: { files: nexusStore.getSnapshot().files, auditLogs: nexusStore.getSnapshot().auditLogs },
    });
    res.json(file);
  });

  router.post('/files', (req, res) => {
    const project = nexusStore.getProject(req.body?.projectId);
    const filePath = sanitizeText(req.body?.path || '', 200).replace(/^[/\\]+/, '');
    if (!project || !filePath || filePath.includes('..') || filePath.includes('\0')) {
      res.status(400).json({ error: 'Projeto e caminho relativo válido são obrigatórios.' });
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content.slice(0, 50000) : '';
    const now = new Date().toISOString();
    const entry = {
      id: `file-${crypto.randomUUID().slice(0, 8)}`,
      projectId: project.id,
      path: filePath,
      language: filePath.endsWith('.json') ? 'json' : filePath.endsWith('.md') ? 'markdown' : 'typescript',
      content,
      previousContent: '',
      branch: project.activeBranch,
      worktreePath: `.nexus-worktrees/${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      writeLockAgentId: null,
      reviewingAgentIds: [],
      lastModifiedBy: 'Usuário',
      updatedAt: now,
    };
    nexusStore.upsertFile(entry);
    broadcast({ type: 'state:sync', payload: { files: nexusStore.getSnapshot().files } });
    res.status(201).json(entry);
  });

  // --- Terminal Safe Sandbox Preview ---
  router.post('/terminals/:id/command', (req, res) => {
    const session = nexusStore.getSnapshot().terminals.find((t) => t.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Sessão de terminal não encontrada.' });
      return;
    }
    const command = sanitizeText(req.body?.command || '', 300);
    const check = validateCommandInput(command);
    const now = new Date().toISOString();
    if (!check.valid) {
      session.lines.push({
        id: `tl-${crypto.randomUUID().slice(0, 6)}`,
        timestamp: now,
        stream: 'stderr',
        text: `[Security Guard] Comando bloqueado: ${check.reason}`,
      });
      nexusStore.save();
      broadcast({ type: 'state:sync', payload: { terminals: nexusStore.getSnapshot().terminals } });
      res.status(400).json({ error: check.reason, session });
      return;
    }

    session.lines.push({
      id: `tl-${crypto.randomUUID().slice(0, 6)}`,
      timestamp: now,
      stream: 'stdout',
      text: `$ ${command}`,
    });

    const responseText = command.startsWith('git status')
      ? '[Preview Web · Simulado] Branch ativa sincronizada · 2 arquivos modificados em worktree virtual.'
      : command.startsWith('npm test') || command.startsWith('vitest')
        ? '[Preview Web · Não executado no SO] Para execução real no repositório local, utilize o Desktop Local Agent Bridge (Windows 11).'
        : `[Preview Web · Validado] Comando aprovado pelo Security Guard. Execução real de subprocessos será ativada no Desktop Electron (Windows 11).`;

    session.lines.push({
      id: `tl-${crypto.randomUUID().slice(0, 6)}`,
      timestamp: now,
      stream: 'system',
      text: responseText,
    });
    nexusStore.save();
    broadcast({ type: 'state:sync', payload: { terminals: nexusStore.getSnapshot().terminals } });
    res.json(session);
  });

  // --- Settings ---
  router.patch('/settings', (req, res) => {
    const check = validateSettingsPatchBody(req.body);
    if (!check.ok || !check.data) {
      res.status(400).json({ error: check.errors?.[0] ?? 'Configuração inválida.', details: check.errors });
      return;
    }
    const updated = nexusStore.updateSettings(check.data);
    broadcast({ type: 'state:sync', payload: { settings: updated } });
    res.json(updated);
  });

  return router;
}
