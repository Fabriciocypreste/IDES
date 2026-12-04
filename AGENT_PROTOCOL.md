# Protocolo de Comunicação Multiagentes — AGENT_PROTOCOL.md

O **Cypreste AI Nexus** utiliza um protocolo interno neutro de fornecedor definido em `src/protocols/agentProtocol.ts`. Qualquer agente (CLI, API, SDK, MCP ou extensão de IDE) é traduzido por seu adaptador para este formato antes de entrar no barramento do Orquestrador Central.

## Estrutura de Mensagem (`ProtocolMessage`)

```ts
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
  timestamp: string; // ISO-8601
  status: 'queued' | 'streaming' | 'completed' | 'awaiting_approval' | 'cancelled' | 'error';
  metadata: {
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
  };
}
```

## Tipos de Mensagens Suportados

| `messageType` | Finalidade |
| :--- | :--- |
| `user_message` | Instrução enviada pelo usuário humano à sala ou a agentes específicos via `@menção`. |
| `agent_response` | Resposta colaborativa padrão de um agente participante. |
| `help_request` | Solicitação explícita de auxílio direcionada de um agente a outro participante. |
| `review_request` | Entrega de implementação/diff solicitando auditoria crítica de revisores. |
| `task_assignment` | Delegação estruturada de responsabilidades em Team Mode ou Autonomous Mode. |
| `task_result` | Entrega de resultado ou revisão vinculada a uma tarefa ou etapa anterior. |
| `critique` | Análise crítica, apontamento de riscos, vulnerabilidades ou contra-argumento em Debate/Review. |
| `proposal` | Proposta arquitetural ou solução independente em Conversation/Debate/Battle/Consensus. |
| `approval_request` | Pausa de governança solicitando autorização explícita do usuário antes de ação sensível. |
| `approval_result` | Registro auditável da decisão humana (`approved` ou `rejected`). |
| `tool_event` | Evento determinístico emitido pelo orquestrador (ex.: menção ignorada por regra de participantes). |
| `error` | Falha controlada de validação, timeout ou adaptador indisponível. |
| `final_consensus` | Síntese consolidada incluindo acordos, tabela comparativa (Battle) ou divergências registradas. |

## Eventos WebSocket Normalizados (`/ws`)

- `state:init` — Hidratação completa inicial ao conectar.
- `state:sync` — Atualização incremental de coleções alteradas.
- `message:created` — Criação idempotente de mensagem (usuário, agente em streaming ou orquestrador).
- `message:stream` — Delta progressivo de conteúdo (`messageId`, `conversationId`, `delta`, `content`).
- `message:updated` — Finalização da mensagem com latência, anexos, referências e status final.
- `agent:status` — Atualização em tempo real do estado individual de cada agente.
- `conversation:updated` — Estado da sala (`isRunning`, `currentRound`, participantes, modo).
- `queue:updated` — Fila viva de turnos agendados/em execução/concluídos/cancelados.
- `approval:updated` — Criação ou resolução de solicitações de aprovação humana.
- `task:updated` — Sincronização de tarefas no quadro Kanban.
- `audit:created` — Registro imediato de eventos auditáveis com redação automática de segredos.

## Garantias de Roteamento e Segurança

1. **Escopo Estrito de Participantes**: somente agentes marcados na lista `participantIds` da conversa recebem mensagens ou respondem. Menções a agentes fora da sala são sinalizadas sem acionar o agente.
2. **Não-Escalonamento**: `help_request`, `review_request` e `task_assignment` nunca elevam permissões do destinatário.
3. **Cancelamento e Timeout**: toda rodada respeita `AbortSignal`, permitindo interrupção determinística sem corromper o histórico.
