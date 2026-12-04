import crypto from 'crypto';
import express from 'express';
import type {
  AgentConnection,
  CollaborationMode,
  ConversationRoom,
  KanbanTask,
  MemoryEntry,
  ProjectDocument,
  ProjectRule,
  ProjectWorkspace,
  WsEvent,
} from '../../src/types/nexus';
import { adapterRegistry } from '../adapters/registry';
import { CentralOrchestrator } from '../orchestration/engine';
import { nexusStore } from '../persistence/store';
import { sanitizeText, validateCommandInput } from '../security/guard';

export function createApiRouter(orchestrator: CentralOrchestrator, broadcast: (event: WsEvent) => void) {
  const router = express.Router();

  // Full state hydration
  router.get('/state', (_req, res) => {
    res.json(nexusStore.getSnapshot());
  });

  // Reset demo data
  router.post('/state/reset', (_req, res) => {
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
    const body = req.body ?? {};
    const name = sanitizeText(body.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Nome do agente é obrigatório.' });
      return;
    }
    const slug = sanitizeText(body.slug || name.replace(/[^a-zA-Z0-9]/g, ''), 40) || `Agent${Date.now()}`;
    const isSimulated = Boolean(body.isSimulated);
    const adapterType = isSimulated ? 'mock' : body.adapterType || 'custom';

    const agent: AgentConnection = {
      id: body.id || `agent-${crypto.randomUUID().slice(0, 8)}`,
      slug,
      name,
      logoCode: sanitizeText(body.logoCode || name.slice(0, 2).toUpperCase(), 3) || 'AG',
      accentColor: typeof body.accentColor === 'string' ? body.accentColor : '#528DCC',
      provider: sanitizeText(body.provider || 'Personalizado', 60),
      model: sanitizeText(body.model || 'custom-model', 80),
      integrationType: body.integrationType || 'Custom',
      executablePath: sanitizeText(body.executablePath || '', 260),
      customArgs: sanitizeText(body.customArgs || '', 260),
      workingDirectory: sanitizeText(body.workingDirectory || '', 260),
      authMethod: isSimulated ? 'simulation_demo' : body.authMethod || 'local_socket',
      permissions: Array.isArray(body.permissions) && body.permissions.length > 0 ? body.permissions : ['chat_only'],
      specialty: sanitizeText(body.specialty || 'Agente Especialista', 100),
      description: sanitizeText(body.description || 'Agente personalizado adicionado ao catálogo modular.', 300),
      status: isSimulated ? 'simulation' : body.integrationType === 'CLI' ? 'not_installed' : 'disconnected',
      enabled: body.enabled !== false,
      isSimulated,
      adapterType,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastError: isSimulated ? null : 'Conexão real ainda não testada ou bridge local indisponível.',
      usage: { requestsCount: 0, estimatedTokens: 0, isDemoMetric: isSimulated },
      capabilities: {
        streaming: true,
        mentions: true,
        codeDiff: Boolean(body.capabilities?.codeDiff ?? true),
        fileRead: Array.isArray(body.permissions) ? body.permissions.includes('read_files') : false,
        fileWrite: Array.isArray(body.permissions) ? body.permissions.includes('write_files') : false,
        mcpReady: body.integrationType === 'MCP',
      },
    };

    nexusStore.upsertAgent(agent);
    nexusStore.addAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      projectId: null,
      timestamp: new Date().toISOString(),
      actor: 'Usuário',
      action: 'connection.saved',
      severity: 'info',
      details: `Conexão "${agent.name}" (${agent.isSimulated ? 'Simulação' : agent.integrationType}) salva.`,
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
    const body = req.body ?? {};
    const isSimulated = typeof body.isSimulated === 'boolean' ? body.isSimulated : existing.isSimulated;
    const integrationType = body.integrationType ?? existing.integrationType;
    const updated: AgentConnection = {
      ...existing,
      ...body,
      id: existing.id,
      name: body.name ? sanitizeText(body.name, 80) : existing.name,
      slug: body.slug ? sanitizeText(body.slug, 40) : existing.slug,
      provider: body.provider !== undefined ? sanitizeText(body.provider, 60) : existing.provider,
      model: body.model !== undefined ? sanitizeText(body.model, 80) : existing.model,
      executablePath: body.executablePath !== undefined ? sanitizeText(body.executablePath, 260) : existing.executablePath,
      customArgs: body.customArgs !== undefined ? sanitizeText(body.customArgs, 260) : existing.customArgs,
      workingDirectory: body.workingDirectory !== undefined ? sanitizeText(body.workingDirectory, 260) : existing.workingDirectory,
      specialty: body.specialty !== undefined ? sanitizeText(body.specialty, 100) : existing.specialty,
      isSimulated,
      adapterType: isSimulated ? 'mock' : integrationType === 'CLI' ? 'cli' : integrationType === 'API' ? 'api' : integrationType === 'SDK' ? 'sdk' : 'custom',
      status: isSimulated
        ? 'simulation'
        : existing.status === 'simulation'
          ? integrationType === 'CLI'
            ? 'not_installed'
            : 'disconnected'
          : body.status ?? existing.status,
    };

    nexusStore.upsertAgent(updated);
    broadcast({ type: 'state:sync', payload: { agents: nexusStore.getAgents() } });
    res.json(updated);
  });

  router.delete('/agents/:id', (req, res) => {
    const deleted = nexusStore.deleteAgent(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Agente não encontrado.' });
      return;
    }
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
    const body = req.body ?? {};
    const name = sanitizeText(body.name, 80);
    if (!name) {
      res.status(400).json({ error: 'Nome do projeto é obrigatório.' });
      return;
    }
    const now = new Date().toISOString();
    const project: ProjectWorkspace = {
      id: `proj-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description: sanitizeText(body.description || '', 400),
      localDirectory: sanitizeText(body.localDirectory || `C:\\Workspaces\\${name}`, 260),
      gitRepository: sanitizeText(body.gitRepository || '', 260),
      activeBranch: sanitizeText(body.activeBranch || 'main', 80),
      availableAgentIds: Array.isArray(body.availableAgentIds)
        ? body.availableAgentIds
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
      permissions: Array.isArray(body.permissions) ? body.permissions : ['chat_only', 'read_files'],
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
    const body = req.body ?? {};
    const project = nexusStore.getProject(body.projectId);
    if (!project) {
      res.status(400).json({ error: 'Projeto inválido.' });
      return;
    }
    const title = sanitizeText(body.title || 'Nova sala colaborativa', 120);
    const participantIds: string[] = Array.isArray(body.participantIds) ? body.participantIds : [];
    const now = new Date().toISOString();
    const conv: ConversationRoom = {
      id: `conv-${crypto.randomUUID().slice(0, 8)}`,
      projectId: project.id,
      title,
      mode: (body.mode as CollaborationMode) || 'conversation',
      participantIds,
      leaderAgentId: body.leaderAgentId ?? participantIds[0] ?? null,
      useDeterministicOrchestrator: body.useDeterministicOrchestrator !== false,
      maxRounds: Number(body.maxRounds) || nexusStore.getSnapshot().settings.maxRounds,
      currentRound: 0,
      isRunning: false,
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
    const body = req.body ?? {};
    const updated: ConversationRoom = {
      ...existing,
      title: body.title ? sanitizeText(body.title, 120) : existing.title,
      mode: body.mode ?? existing.mode,
      participantIds: Array.isArray(body.participantIds) ? body.participantIds : existing.participantIds,
      leaderAgentId: body.leaderAgentId !== undefined ? body.leaderAgentId : existing.leaderAgentId,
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
      },
    });
    res.json({ deleted: true });
  });

  router.post('/conversations/:id/messages', async (req, res) => {
    try {
      const result = await orchestrator.handleUserMessage({
        conversationId: req.params.id,
        content: req.body?.content ?? '',
        attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : [],
        targetAgentIds: Array.isArray(req.body?.targetAgentIds) ? req.body.targetAgentIds : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao enviar mensagem.' });
    }
  });

  router.post('/conversations/:id/cancel', (req, res) => {
    const cancelled = orchestrator.cancelConversation(req.params.id);
    res.json({ cancelled });
  });

  // --- Tasks (Kanban) ---
  router.post('/tasks', (req, res) => {
    const body = req.body ?? {};
    const title = sanitizeText(body.title, 140);
    if (!title || !body.projectId) {
      res.status(400).json({ error: 'Título e projeto são obrigatórios.' });
      return;
    }
    const now = new Date().toISOString();
    const task: KanbanTask = {
      id: `task-${crypto.randomUUID().slice(0, 8)}`,
      projectId: body.projectId,
      conversationId: body.conversationId ?? null,
      title,
      description: sanitizeText(body.description || '', 800),
      column: body.column || 'pending',
      assigneeAgentId: body.assigneeAgentId ?? null,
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
    const body = req.body ?? {};
    const updated: KanbanTask = {
      ...existing,
      ...body,
      id: existing.id,
      title: body.title ? sanitizeText(body.title, 140) : existing.title,
      description: body.description !== undefined ? sanitizeText(body.description, 800) : existing.description,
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
    const body = req.body ?? {};
    const title = sanitizeText(body.title, 140);
    if (!title || !body.projectId) {
      res.status(400).json({ error: 'Título e projeto são obrigatórios.' });
      return;
    }
    const now = new Date().toISOString();
    const entry: MemoryEntry = {
      id: `mem-${crypto.randomUUID().slice(0, 8)}`,
      projectId: body.projectId,
      category: body.category || 'technical_decision',
      title,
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
      res.status(400).json({ error: 'Decisão inválida.' });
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
    const lockAgentId: string | null = req.body?.writeLockAgentId ?? null;
    file.writeLockAgentId = lockAgentId;
    file.reviewingAgentIds = file.reviewingAgentIds.filter((id) => id !== lockAgentId);
    file.updatedAt = new Date().toISOString();
    nexusStore.upsertFile(file);
    broadcast({ type: 'state:sync', payload: { files: nexusStore.getSnapshot().files } });
    res.json(file);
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
      ? '[Preview Web] Branch ativa sincronizada · 2 arquivos modificados em worktree isolada.'
      : command.startsWith('npm test') || command.startsWith('vitest')
        ? '[Preview Web] Para execução real no repositório local, conecte o Desktop Local Agent Bridge (Windows 11).'
        : `[Preview Web] Comando validado pela política de segurança. Execução real de subprocessos ocorre exclusivamente no Desktop Electron.`;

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
    const updated = nexusStore.updateSettings(req.body ?? {});
    broadcast({ type: 'state:sync', payload: { settings: updated } });
    res.json(updated);
  });

  return router;
}
