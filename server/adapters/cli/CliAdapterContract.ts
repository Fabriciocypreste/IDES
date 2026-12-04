import type { AgentConnection } from '../../../src/types/nexus';
import type {
  AdapterDetectResult,
  AdapterHealthResult,
  AdapterSendRequest,
  AdapterSession,
  AdapterStreamChunk,
  AgentAdapter,
} from '../types';

/**
 * Contract for real local CLI / API / SDK / Custom integrations.
 * In Web Cloud preview mode, these adapters NEVER fake a successful real connection.
 * They honestly report environment availability and hand off execution to the
 * Electron Local Agent Bridge on Windows 11 desktop builds.
 */
export class RealAdapterContract implements AgentAdapter {
  readonly adapterType: 'cli' | 'api' | 'sdk' | 'custom';

  constructor(adapterType: 'cli' | 'api' | 'sdk' | 'custom') {
    this.adapterType = adapterType;
  }

  async detect(agent: AgentConnection): Promise<AdapterDetectResult> {
    return {
      installed: false,
      detectedPath: null,
      version: null,
      environmentNote:
        this.adapterType === 'cli'
          ? `Executável '${agent.executablePath || agent.slug}' não acessível no ambiente web cloud. Requer Desktop Local Agent Bridge (Windows 11).`
          : `Conector ${this.adapterType.toUpperCase()} aguarda credencial ou bridge local configurada.`,
    };
  }

  async connect(agent: AgentConnection) {
    const status = this.adapterType === 'cli' ? ('not_installed' as const) : ('auth_required' as const);
    return {
      connected: false,
      status,
      note:
        this.adapterType === 'cli'
          ? `CLI local indisponível no navegador/cloud. Exporte o projeto para Desktop Electron ou habilite o modo Simulação para testar o fluxo.`
          : `Autenticação oficial do fornecedor (${agent.provider}) necessária no servidor local.`,
    };
  }

  async disconnect(_agent: AgentConnection) {
    return { disconnected: true, status: 'disconnected' as const };
  }

  async healthCheck(agent: AgentConnection): Promise<AdapterHealthResult> {
    const status = this.adapterType === 'cli' ? 'not_installed' : 'auth_required';
    return {
      status,
      latencyMs: 12,
      message:
        this.adapterType === 'cli'
          ? `Não instalado neste ambiente cloud (executável esperado: ${agent.executablePath || 'não definido'}). Conexões simuladas nunca são exibidas como reais.`
          : `Autenticação pendente para ${agent.provider} (${agent.authMethod}). Configure via cofre local no Desktop.`,
      isSimulated: false,
      checkedAt: new Date().toISOString(),
    };
  }

  async createSession(agent: AgentConnection, conversationId: string): Promise<AdapterSession> {
    return {
      sessionId: `${this.adapterType}-${agent.slug}-${Date.now()}`,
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
    return {
      content: `**[${req.agent.name} — Conector ${this.adapterType.toUpperCase()} Real]** Não foi possível executar neste ambiente web cloud porque o executável local ou autenticação oficial do fornecedor não está conectado. Alterne o adaptador para **Simulação** em Conexões ou execute via Desktop Local Agent Bridge no Windows 11.`,
      attachments: [],
      estimatedTokens: 0,
    };
  }

  async *streamResponse(req: AdapterSendRequest): AsyncGenerator<AdapterStreamChunk, void, unknown> {
    const res = await this.sendMessage(req);
    yield {
      delta: res.content,
      fullText: res.content,
      done: true,
      attachments: [],
      estimatedTokens: 0,
    };
  }

  async cancel(_sessionId: string): Promise<boolean> {
    return true;
  }

  getCapabilities(agent: AgentConnection) {
    return { ...agent.capabilities };
  }

  getUsage(agent: AgentConnection) {
    return { ...agent.usage, isDemoMetric: false };
  }
}
