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

  const peers = participatingAgents.filter((p) => p.id !== agent.id);
  const nextPeer = peers[0];
  const secondPeer = peers[1];
  const lastAgentMsg = [...previousMessages].reverse().find((m) => m.senderRole === 'agent');
  const ruleLine = projectRules[0]
    ? `Regra aplicada (${projectName}): *${projectRules[0].title}*`
    : `Contexto isolado do projeto **${projectName}**`;
  const memLine = relevantMemory[0]
    ? `Memória consultada: \`${relevantMemory[0].title}\``
    : 'Sem restrições conflitantes na memória compartilhada.';

  const promptSnippet = userPrompt.replace(/\s+/g, ' ').slice(0, 120);
  const attachments: MessageAttachment[] = [];

  // Battle Mode evaluator comparison table
  if (mode === 'battle' && messageType === 'final_consensus') {
    const rows = peers
      .map(
        (p, idx) =>
          `| **${p.name}** (${p.model}) | ${p.specialty} | ${idx === 0 ? 'Alta clareza estrutural' : 'Menor latência e alocação'} | ${idx === 0 ? 'Excelente' : 'Forte'} |`
      )
      .join('\n');

    return {
      content: [
        `### Avaliação Comparativa — Battle Mode`,
        `Com base nas soluções independentes produzidas para *"${promptSnippet}"* no workspace **${projectName}**:`,
        '',
        `| Agente | Foco Técnico | Ponto Forte | Veredito |`,
        `| :--- | :--- | :--- | :--- |`,
        rows || `| **${agent.name}** | ${agent.specialty} | Solução baseline | Aprovada |`,
        '',
        `**Decisão consolidada:** Combinar a arquitetura modular de ${nextPeer ? `**${nextPeer.name}**` : 'baseline'} com as otimizações defensivas propostas ${secondPeer ? `por **${secondPeer.name}**` : 'na revisão'}.`,
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  // Autonomous Mode human approval gate
  if (mode === 'autonomous' && messageType === 'approval_request') {
    const diffText = [
      `--- a/src/services/orchestratorPolicy.ts`,
      `+++ b/src/services/orchestratorPolicy.ts`,
      `@@ -14,6 +14,11 @@ export function evaluateExecutionStep(step: Step) {`,
      `   if (step.requiresWrite && !step.humanApproved) {`,
      `+    return {`,
      `+      status: 'awaiting_approval',`,
      `+      reason: 'Protected workspace write requires explicit user approval',`,
      `+    };`,
      `   }`,
    ].join('\n');

    attachments.push({
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      name: 'proposed-change.diff',
      kind: 'diff',
      path: 'src/services/orchestratorPolicy.ts',
      language: 'diff',
      content: diffText,
    });

    return {
      content: [
        `### Solicitação de Aprovação Humana — Autonomous Mode`,
        `Etapa autônoma pausada antes de qualquer escrita em disco ou operação Git no projeto **${projectName}**.`,
        '',
        `- **Escopo validado:** "${promptSnippet}"`,
        `- **Privilégio mínimo:** nenhuma permissão foi elevada a partir de mensagens entre agentes.`,
        `- **Ação pendente:** aplicar patch proposto em \`src/services/orchestratorPolicy.ts\` e avançar tarefa no Kanban.`,
        '',
        `Use o painel lateral **Aprovações pendentes** para autorizar ou rejeitar esta execução.`,
      ].join('\n'),
      attachments,
    };
  }

  // Review Mode — Implementer requesting review from peer
  if (mode === 'review' && messageType === 'review_request') {
    const codeSample = [
      `export interface CacheEntry<T> {`,
      `  value: T;`,
      `  expiresAt: number;`,
      `}`,
      ``,
      `export class ScopedWorkspaceCache<T> {`,
      `  private readonly store = new Map<string, CacheEntry<T>>();`,
      `  constructor(private readonly maxEntries = 256, private readonly ttlMs = 60_000) {}`,
      ``,
      `  set(projectId: string, key: string, value: T): void {`,
      `    const scopedKey = \`\${projectId}::\${key}\`;`,
      `    if (this.store.size >= this.maxEntries) {`,
      `      const oldestKey = this.store.keys().next().value;`,
      `      if (oldestKey) this.store.delete(oldestKey);`,
      `    }`,
      `    this.store.set(scopedKey, { value, expiresAt: Date.now() + this.ttlMs });`,
      `  }`,
      `}`,
    ].join('\n');

    attachments.push({
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      name: 'ScopedWorkspaceCache.ts',
      kind: 'code',
      path: 'src/services/ScopedWorkspaceCache.ts',
      language: 'typescript',
      content: codeSample,
    });

    return {
      content: [
        `### Implementação Inicial (${roleLabel})`,
        `Estruturei a solução para *"${promptSnippet}"* respeitando isolamento de contexto em **${projectName}**.`,
        '',
        '```typescript',
        codeSample,
        '```',
        '',
        nextPeer
          ? `@${nextPeer.slug} por favor revise os limites de evicção, isolamento por \`projectId\` e cenários de concorrência antes de consolidarmos.`
          : 'Pronto para validação técnica e testes unitários.',
        '',
        `> ${ruleLine}`,
      ].join('\n'),
      attachments,
    };
  }

  // Critique (Debate or Review)
  if (messageType === 'critique') {
    const targetName = lastAgentMsg ? lastAgentMsg.senderName : nextPeer?.name ?? 'implementação anterior';
    return {
      content: [
        `### Revisão Crítica & Auditoria (${roleLabel})`,
        `Analisei a proposta de **${targetName}** sob a ótica de **${agent.specialty}**:`,
        '',
        `1. **Ponto sólido:** o escopo por workspace evita vazamento de contexto entre projetos independentes.`,
        `2. **Risco identificado:** em acessos concorrentes de alta frequência, a leitura sem atualização de recência (LRU real) pode descartar chaves quentes.`,
        `3. **Ajuste recomendado:** reordenar a chave no \`Map\` durante \`get()\` e validar expiração lazy + limite rígido de memória.`,
        '',
        `| Critério | Estado Atual | Ação Sugerida |`,
        `| :--- | :--- | :--- |`,
        `| Isolamento de Projeto | Conforme | Manter prefixo obrigatório |`,
        `| Concorrência / LRU | Parcial | Promover chave no \`get()\` |`,
        `| Segurança de Entrada | Conforme | Validar tamanho máximo da chave |`,
        '',
        `> ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  // Task assignment (Team / Autonomous)
  if (messageType === 'task_assignment') {
    const assignments = peers
      .map((p, idx) => `- **@${p.slug}** (${p.specialty}): etapa ${idx + 1} — entregar análise técnica e evidências verificáveis.`)
      .join('\n');
    return {
      content: [
        `### Distribuição de Responsabilidades — ${mode === 'team' ? 'Team Mode' : 'Autonomous Mode'}`,
        `Objetivo no workspace **${projectName}**: *"${promptSnippet}"*`,
        '',
        assignments || `- **${agent.name}**: executar análise completa e registrar evidências.`,
        '',
        `**Controles ativos:** limite de rodadas respeitado, contexto isolado por projeto e aprovação humana obrigatória para escrita crítica.`,
        `> ${ruleLine}`,
      ].join('\n'),
      attachments,
    };
  }

  // Final consensus
  if (messageType === 'final_consensus') {
    return {
      content: [
        `### Síntese & Recomendação Consolidada (Rodada ${roundNumber})`,
        `Consolidando as contribuições de ${participatingAgents.map((a) => `**${a.name}**`).join(', ')} para **${projectName}**:`,
        '',
        `- **Consenso técnico:** adotar implementação modular desacoplada por adaptadores com validação determinística de permissões.`,
        `- **Divergências registradas:** trade-off entre simplicidade imediata (cache em memória local) versus persistência distribuída para sessões longas.`,
        `- **Próximo passo acionável:** registrar decisão na Memória Compartilhada e acompanhar a execução no quadro Kanban de Tarefas.`,
        '',
        `> ${ruleLine} · ${memLine}`,
      ].join('\n'),
      attachments,
    };
  }

  // Meeting mode read-only
  if (mode === 'meeting') {
    return {
      content: [
        `### Posicionamento na Reunião Técnica (Somente Leitura)`,
        `Como especialista em **${agent.specialty}**, avaliei *"${promptSnippet}"* sem alterar arquivos do repositório **${projectName}**:`,
        '',
        `- **Diagnóstico:** separar a camada de contrato de protocolo dos adaptadores de runtime mantém compatibilidade imediata com Electron + Windows 11.`,
        `- **Recomendação:** priorizar testes determinísticos de roteamento antes de conectar executáveis CLI locais.`,
        nextPeer && roundNumber === 1
          ? `- **Pergunta para @${nextPeer.slug}:** qual contrato de observabilidade mínima você recomenda para streaming JSONL/SSE?`
          : `- **Alinhamento:** pronto para encerrar a ata desta reunião.`,
      ].join('\n'),
      attachments,
    };
  }

  // Standard conversation / proposal / task_result
  return {
    content: [
      `### Análise — ${agent.name} (${agent.specialty})`,
      `Recebi a solicitação *"${promptSnippet}"* no projeto **${projectName}**.`,
      '',
      `- **Abordagem sugerida:** modularizar o fluxo em contratos tipados com validação de entrada na borda e estado sincronizado via WebSocket.`,
      `- **Verificação de regras:** ${ruleLine}.`,
      `- **Contexto recuperado:** ${memLine}`,
      nextPeer && roundNumber === 1
        ? `\n@${nextPeer.slug} consegue revisar os impactos de performance e casos de borda desta proposta?`
        : `\nPosso detalhar o diff ou criar os testes automatizados correspondentes assim que autorizarem.`,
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
    await delay(45);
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
    const chunkSize = 8;
    let accumulated = '';

    for (let i = 0; i < words.length; i += chunkSize) {
      if (req.signal.aborted) {
        throw new Error('ABORTED');
      }
      const slice = words.slice(i, i + chunkSize).join('');
      accumulated += slice;
      await delay(28, req.signal);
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
