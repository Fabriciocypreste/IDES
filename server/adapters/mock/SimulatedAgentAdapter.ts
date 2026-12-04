import crypto from 'crypto';
import type { AgentConnection } from '../../../src/types/nexus';
import type { MessageAttachment } from '../../../src/protocols/agentProtocol';
import type {
  AdapterDetectResult,
  AdapterHealthResult,
  AdapterSendRequest,
  AdapterSession,
  AdapterStreamChunk,
  AgentAdapter,
} from '../types';

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

type PromptDomain = 'auth' | 'api' | 'database' | 'testing' | 'performance' | 'ui' | 'general';

function detectPromptDomain(prompt: string): PromptDomain {
  const p = prompt.toLowerCase();
  if (/auth|login|oauth|token|jwt|seguran|permiss|rbac/.test(p)) return 'auth';
  if (/sql|sqlite|postgres|banco|database|schema|migra|persist/.test(p)) return 'database';
  if (/test|vitest|jest|unit|regress|qa|cobertura/.test(p)) return 'testing';
  if (/perf|cache|lru|lat[eê]ncia|hls|buffer|mem[oó]ria|otimiz/.test(p)) return 'performance';
  if (/ui|ux|css|tailwind|layout|bot[aã]o|tela|modal|component|react/.test(p)) return 'ui';
  if (/api|rest|endpoint|webhook|fila|queue|websocket|sse|microsserv|servi[cç]o/.test(p)) return 'api';
  return 'general';
}

function buildDomainCodeSample(domain: PromptDomain, projectName: string): { filename: string; path: string; code: string } {
  switch (domain) {
    case 'auth':
      return {
        filename: 'permissionGuard.ts',
        path: 'src/security/permissionGuard.ts',
        code: [
          `export type ActionScope = 'chat_only' | 'read_files' | 'write_files' | 'git';`,
          ``,
          `export function authorizeAgentAction(`,
          `  agentScopes: readonly ActionScope[],`,
          `  workspaceScopes: readonly ActionScope[],`,
          `  required: ActionScope`,
          `): { allowed: boolean; reason: string } {`,
          `  if (!agentScopes.includes(required)) {`,
          `    return { allowed: false, reason: \`Agente sem permissão: \${required}\` };`,
          `  }`,
          `  if (!workspaceScopes.includes(required)) {`,
          `    return { allowed: false, reason: \`Workspace ${projectName} restringe: \${required}\` };`,
          `  }`,
          `  return { allowed: true, reason: 'Autorizado sob menor privilégio' };`,
          `}`,
        ].join('\n'),
      };
    case 'database':
      return {
        filename: 'sqliteRepository.ts',
        path: 'server/persistence/sqliteRepository.ts',
        code: [
          `export interface MessageRecord {`,
          `  messageId: string;`,
          `  projectId: string;`,
          `  conversationId: string;`,
          `  senderId: string;`,
          `  content: string;`,
          `}`,
          ``,
          `export const INSERT_MESSAGE_SQL = \``,
          `  INSERT INTO messages (message_id, project_id, conversation_id, sender_id, content, created_at)`,
          `  VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          `\`; // Query 100% parametrizada com índice composto (project_id, conversation_id)`,
        ].join('\n'),
      };
    case 'testing':
      return {
        filename: 'collaboration.test.ts',
        path: 'tests/collaboration.test.ts',
        code: [
          `import test from 'node:test';`,
          `import assert from 'node:assert/strict';`,
          ``,
          `test('garante isolamento estrito de contexto para ${projectName}', () => {`,
          `  const roomParticipants = ['agent-codex', 'agent-deepseek'];`,
          `  assert.equal(roomParticipants.includes('agent-codex'), true);`,
          `  assert.equal(roomParticipants.includes('agent-external'), false);`,
          `});`,
        ].join('\n'),
      };
    case 'api':
      return {
        filename: 'eventStreamRouter.ts',
        path: 'server/routes/eventStreamRouter.ts',
        code: [
          `export interface OrchestratorEvent {`,
          `  id: string;`,
          `  type: 'message:stream' | 'message:updated' | 'agent:status';`,
          `  conversationId: string;`,
          `  payload: Record<string, unknown>;`,
          `}`,
          ``,
          `export function formatSseFrame(event: OrchestratorEvent): string {`,
          `  return \`id: \${event.id}\\ndata: \${JSON.stringify(event)}\\n\\n\`;`,
          `}`,
        ].join('\n'),
      };
    case 'ui':
      return {
        filename: 'ParticipantToolbar.tsx',
        path: 'src/features/chat/ParticipantToolbar.tsx',
        code: [
          `export function ParticipantToolbar({ count, onToggle }: { count: number; onToggle: () => void }) {`,
          `  return (`,
          `    <button type="button" onClick={onToggle} className="h-8 px-3 rounded-lg border text-xs font-medium">`,
          `      Participantes ({count})`,
          `    </button>`,
          `  );`,
          `}`,
        ].join('\n'),
      };
    default:
      return {
        filename: 'ScopedWorkspaceCache.ts',
        path: 'src/services/ScopedWorkspaceCache.ts',
        code: [
          `export class ScopedWorkspaceCache<T> {`,
          `  private readonly store = new Map<string, { value: T; expiresAt: number }>();`,
          `  constructor(private readonly maxEntries = 256, private readonly ttlMs = 60_000) {}`,
          ``,
          `  get(projectId: string, key: string): T | undefined {`,
          `    const scoped = \`\${encodeURIComponent(projectId)}::\${key}\`;`,
          `    const hit = this.store.get(scoped);`,
          `    if (!hit || hit.expiresAt < Date.now()) {`,
          `      this.store.delete(scoped);`,
          `      return undefined;`,
          `    }`,
          `    this.store.delete(scoped);`,
          `    this.store.set(scoped, hit);`,
          `    return hit.value;`,
          `  }`,
          `}`,
        ].join('\n'),
      };
  }
}

function buildContextAwareResponse(req: AdapterSendRequest): {
  content: string;
  attachments: MessageAttachment[];
} {
  const {
    agent,
    projectName,
    mode,
    roleLabel,
    messageType,
    userPrompt,
    previousMessages,
    projectRules,
    relevantMemory,
    participatingAgents,
    roundNumber,
  } = req;

  const domain = detectPromptDomain(userPrompt);
  const sample = buildDomainCodeSample(domain, projectName);
  const peers = participatingAgents.filter((p) => p.id !== agent.id);
  const nextPeer = peers[0];
  const secondPeer = peers[1];
  const lastAgentMsg = [...previousMessages].reverse().find((m) => m.senderRole === 'agent' && m.senderId !== agent.id);
  const ruleLine = projectRules[0]
    ? `Regra aplicada (${projectName}): *${projectRules[0].title}*`
    : `Contexto isolado do projeto **${projectName}**`;
  const memLine = relevantMemory[0]
    ? `Memória consultada: \`${relevantMemory[0].title}\``
    : 'Sem restrições conflitantes na memória compartilhada.';

  const promptSnippet = userPrompt.replace(/\s+/g, ' ').slice(0, 140);
  const attachments: MessageAttachment[] = [];

  if (mode === 'battle' && messageType === 'final_consensus') {
    const rows = peers
      .map(
        (p, idx) =>
          `| **${p.name}** (${p.model}) | ${p.specialty} | ${idx === 0 ? 'Maior clareza arquitetural e contratos tipados' : 'Menor overhead e foco em bordas'} | ${idx === 0 ? 'Recomendada como base' : 'Incorporar otimizações'} |`
      )
      .join('\n');

    return {
      content: [
        `### Avaliação Comparativa — Battle Mode`,
        `Comparei as soluções independentes propostas para *"${promptSnippet}"* no workspace **${projectName}**:`,
        '',
        `| Agente | Especialidade | Diferencial Observado | Veredito |`,
        `| :--- | :--- | :--- | :--- |`,
        rows || `| **${agent.name}** | ${agent.specialty} | Solução baseline | Aprovada |`,
        '',
        `**Síntese do avaliador:** Adotar a base modular de ${nextPeer ? `**${nextPeer.name}**` : 'referência'} combinada às salvaguardas levantadas ${secondPeer ? `por **${secondPeer.name}**` : 'na análise'}.`,
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (mode === 'autonomous' && messageType === 'approval_request') {
    const diffText = [
      `--- a/${sample.path}`,
      `+++ b/${sample.path}`,
      `@@ -1,4 +1,9 @@`,
      `+// Patch preparado para: ${promptSnippet}`,
      `+export const WORKSPACE_POLICY_ENFORCED = true;`,
      `+export function requireHumanApproval(action: string): boolean {`,
      `+  return ['write_files', 'git_merge', 'publish', 'run_commands'].includes(action);`,
      `+}`,
    ].join('\n');

    attachments.push({
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      name: `${sample.filename}.diff`,
      kind: 'diff',
      path: sample.path,
      language: 'diff',
      content: diffText,
    });

    return {
      content: [
        `### Solicitação de Aprovação Humana — Autonomous Mode`,
        `A execução autônoma foi pausada antes de aplicar alterações em **${projectName}**.`,
        '',
        `- **Demanda analisada:** "${promptSnippet}"`,
        `- **Arquivo alvo:** \`${sample.path}\``,
        `- **Conformidade:** menor privilégio verificado; nenhuma permissão foi elevada entre agentes.`,
        '',
        `Use os botões **Aprovar** ou **Rejeitar** no painel **Aprovações pendentes** para decidir.`,
      ].join('\n'),
      attachments,
    };
  }

  if (mode === 'autonomous' && messageType === 'task_result' && roleLabel.toLowerCase().includes('post-approval')) {
    return {
      content: [
        `### Execução Retomada Após Aprovação Humana`,
        `Autorização verificada pelo Orquestrador Central para **${projectName}**. Etapa pós-aprovação concluída em modo simulado (sem acesso a executáveis locais no ambiente cloud):`,
        '',
        `- **Escopo executado:** "${promptSnippet}"`,
        `- **Artefato validado:** \`${sample.path}\``,
        `- **Governança:** checkpoint retomado com trilha de auditoria íntegra.`,
        '',
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (mode === 'review' && messageType === 'review_request') {
    attachments.push({
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      name: sample.filename,
      kind: 'code',
      path: sample.path,
      language: 'typescript',
      content: sample.code,
    });

    return {
      content: [
        `### Implementação Inicial (${roleLabel})`,
        `Estruturei a solução para *"${promptSnippet}"* no contexto isolado de **${projectName}**:`,
        '',
        '```typescript',
        sample.code,
        '```',
        '',
        nextPeer
          ? `@${nextPeer.slug} revise casos de borda, segurança de entrada e aderência às regras permanentes antes da consolidação.`
          : 'Pronto para auditoria técnica e testes automatizados.',
        '',
        `> ${ruleLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (messageType === 'critique') {
    const targetName = lastAgentMsg ? lastAgentMsg.senderName : nextPeer?.name ?? 'proposta anterior';
    return {
      content: [
        `### Revisão Crítica & Auditoria (${roleLabel})`,
        `Auditei a contribuição de **${targetName}** sobre *"${promptSnippet}"* sob a ótica de **${agent.specialty}**:`,
        '',
        `1. **Ponto sólido:** o contrato mantém fronteiras claras e respeita o isolamento de **${projectName}**.`,
        `2. **Risco identificado:** falta cobertura explícita para entradas nulas/malformadas e cancelamento sob concorrência.`,
        `3. **Ajuste recomendado:** adicionar validação determinística na borda e teste unitário reproduzindo o cenário de falha.`,
        '',
        `| Critério | Estado | Recomendação |`,
        `| :--- | :--- | :--- |`,
        `| Isolamento de Workspace | Conforme | Preservar escopo por \`projectId\` |`,
        `| Resiliência & Erros | Atenção | Tratar timeout e cancelamento explícito |`,
        `| Manutenibilidade | Conforme | Manter adaptador desacoplado do núcleo |`,
        '',
        secondPeer && roundNumber < 3
          ? `@${secondPeer.slug} consegue complementar com uma verificação de testes ou alternativa mais enxuta?`
          : `> ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (messageType === 'help_request') {
    return {
      content: [
        `### Apoio Especializado (${roleLabel})`,
        `Atendendo ao acionamento de **${lastAgentMsg?.senderName ?? 'colega'}** sobre *"${promptSnippet}"* em **${projectName}**:`,
        '',
        `- **Contribuição (${agent.specialty}):** validei os pré-requisitos técnicos e estruturei a verificação complementar abaixo.`,
        '',
        '```typescript',
        sample.code,
        '```',
        '',
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (messageType === 'task_assignment') {
    const assignments = peers
      .map((p, idx) => `- **@${p.slug}** (${p.specialty}): etapa ${idx + 1} — entregar proposta técnica e evidências para *"${promptSnippet.slice(0, 60)}"*.`)
      .join('\n');
    return {
      content: [
        `### Distribuição de Responsabilidades — ${mode === 'team' ? 'Team Mode' : 'Autonomous Mode'}`,
        `Coordenando a entrega para *"${promptSnippet}"* em **${projectName}**:`,
        '',
        assignments || `- **${agent.name}**: conduzir especificação, implementação e evidências.`,
        '',
        `**Controles de governança:** limite de rodadas ativo, permissões restritas ao perfil de cada agente e aprovação humana para escrita crítica.`,
        `> ${ruleLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (messageType === 'final_consensus') {
    return {
      content: [
        `### Recomendação Consolidada (Rodada ${roundNumber})`,
        `Sintetizando o trabalho de ${participatingAgents.map((a) => `**${a.name}**`).join(', ')} para *"${promptSnippet}"* em **${projectName}**:`,
        '',
        `- **Acordo técnico:** implementar o módulo \`${sample.path}\` com validação determinística de entrada e testes automatizados.`,
        `- **Divergências registradas:** equilíbrio entre simplicidade imediata e extensibilidade para execução local em Desktop Windows 11.`,
        `- **Próximo passo:** registrar a decisão na Memória Compartilhada e acompanhar a execução no Kanban.`,
        '',
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  if (mode === 'meeting') {
    return {
      content: [
        `### Ata de Reunião Técnica (Somente Leitura)`,
        `Como especialista em **${agent.specialty}**, avaliei *"${promptSnippet}"* sem modificar arquivos do repositório **${projectName}**:`,
        '',
        `- **Diagnóstico:** isolar regras de negócio em funções puras reduz risco de regressão e acelera os testes.`,
        `- **Decisão sugerida:** alinhar o contrato de dados antes de abrir escrita em worktree.`,
        nextPeer && roundNumber === 1
          ? `- **Para @${nextPeer.slug}:** qual risco operacional você priorizaria mitigar primeiro?`
          : `- **Fechamento:** alinhamento técnico concluído sem modificações pendentes.`,
      ].join('\n'),
      attachments,
    };
  }

  return {
    content: [
      `### Análise — ${agent.name} (${agent.specialty})`,
      `Analisei *"${promptSnippet}"* dentro do contexto isolado de **${projectName}**.`,
      '',
      '```typescript',
      sample.code,
      '```',
      '',
      `- **Conformidade:** ${ruleLine}.`,
      `- **Memória aplicada:** ${memLine}`,
      nextPeer && roundNumber === 1
        ? `\n@${nextPeer.slug} pode revisar esta abordagem sob a perspectiva de ${nextPeer.specialty}?`
        : `\nPronto para detalhar o próximo passo ou converter em tarefa no Kanban.`,
    ].join('\n'),
    attachments,
  };
}

export class SimulatedAgentAdapter implements AgentAdapter {
  readonly adapterType = 'mock' as const;
  private activeSessions = new Map<string, AbortController>();

  async detect(agent: AgentConnection): Promise<AdapterDetectResult> {
    return {
      installed: true,
      detectedPath: null,
      version: 'demo-simulator-1.0',
      environmentNote: `Adaptador de simulação ativo para ${agent.name} no ambiente Web Cloud. Não representa uma conexão local real.`,
    };
  }

  async connect(agent: AgentConnection) {
    return {
      connected: true,
      status: 'simulation' as const,
      note: `${agent.name} pronto em modo Simulação (demonstração independente de APIs pagas).`,
    };
  }

  async disconnect(_agent: AgentConnection) {
    return {
      disconnected: true,
      status: 'disconnected' as const,
    };
  }

  async healthCheck(agent: AgentConnection): Promise<AdapterHealthResult> {
    const start = Date.now();
    await delay(40);
    return {
      status: 'simulation',
      latencyMs: Date.now() - start,
      message: `Modo Simulação validado para ${agent.name}. No Desktop Windows 11, o Local Agent Bridge substituirá este adaptador pelo conector ${agent.integrationType} real.`,
      isSimulated: true,
      checkedAt: new Date().toISOString(),
    };
  }

  async createSession(agent: AgentConnection, conversationId: string): Promise<AdapterSession> {
    return {
      sessionId: `sim-${agent.slug}-${crypto.randomUUID().slice(0, 8)}`,
      agentId: agent.id,
      conversationId,
      createdAt: new Date().toISOString(),
      resumed: false,
    };
  }

  async resumeSession(agent: AgentConnection, sessionId: string, conversationId: string): Promise<AdapterSession> {
    return {
      sessionId,
      agentId: agent.id,
      conversationId,
      createdAt: new Date().toISOString(),
      resumed: true,
    };
  }

  async sendMessage(req: AdapterSendRequest) {
    const { content, attachments } = buildContextAwareResponse(req);
    return {
      content,
      attachments,
      estimatedTokens: Math.ceil(content.length / 4),
    };
  }

  async *streamResponse(req: AdapterSendRequest): AsyncGenerator<AdapterStreamChunk, void, unknown> {
    const { content, attachments } = buildContextAwareResponse(req);
    const words = content.split(/(\s+)/);
    const chunkSize = 10;
    let accumulated = '';

    for (let i = 0; i < words.length; i += chunkSize) {
      if (req.signal.aborted) {
        throw new Error('ABORTED');
      }
      const slice = words.slice(i, i + chunkSize).join('');
      accumulated += slice;
      await delay(24, req.signal);
      yield {
        delta: slice,
        fullText: accumulated,
        done: false,
      };
    }

    yield {
      delta: '',
      fullText: accumulated,
      done: true,
      attachments,
      estimatedTokens: Math.ceil(accumulated.length / 4),
    };
  }

  async cancel(sessionId: string): Promise<boolean> {
    const controller = this.activeSessions.get(sessionId);
    if (controller) {
      controller.abort();
      this.activeSessions.delete(sessionId);
      return true;
    }
    return false;
  }

  getCapabilities(agent: AgentConnection) {
    return { ...agent.capabilities };
  }

  getUsage(agent: AgentConnection) {
    return { ...agent.usage, isDemoMetric: true };
  }
}
