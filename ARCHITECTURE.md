# Arquitetura — Cypreste AI Nexus

## Visão Geral

O **Cypreste AI Nexus** separa estritamente interface, protocolo de mensagens, orquestração multiagentes, adaptadores de fornecedores, segurança e persistência. Essa separação permite executar a aplicação como Web App Node.js/React hoje e evoluí-la diretamente para Electron (Windows 11) sem reescrever o núcleo.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Frontend (React + TypeScript + Tailwind CSS v4)                         │
│  src/layouts/   src/features/   src/pages/   src/stores/useNexusStore   │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ REST (/api/*) + WebSocket (/ws)
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Backend Modular (Express + ws) — server.ts                              │
│  ├── server/routes/api.ts              (CRUD, healthCheck, backup)      │
│  ├── server/orchestration/engine.ts    (Filas, rodadas, cancelamento)   │
│  ├── src/orchestrator/routing.ts       (Roteamento puro e testável)     │
│  ├── server/security/guard.ts          (Sanitização, permissões, paths) │
│  ├── server/adapters/                  (Registry + Mock + Contratos)    │
│  └── server/persistence/store.ts       (JSON local -> SQLite Desktop)   │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ IPC Seguro (Futuro Electron Desktop)
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Desktop Layer — desktop/bridge/LocalAgentBridge.ts                      │
│  CLI Discovery · Subprocess Streaming · Git Worktree · Credential Vault │
└─────────────────────────────────────────────────────────────────────────┘
```

## Camadas Principais

### 1. Protocolo Interno (`src/protocols/agentProtocol.ts`)
Define `ProtocolMessage` com 13 tipos normalizados (`user_message`, `agent_response`, `help_request`, `review_request`, `task_assignment`, `task_result`, `critique`, `proposal`, `approval_request`, `approval_result`, `tool_event`, `error`, `final_consensus`). Nenhum componente de UI ou motor de orquestração depende do formato proprietário de OpenAI, Anthropic, DeepSeek, Qwen ou Google.

### 2. Orquestrador Central (`src/orchestrator/routing.ts` + `server/orchestration/engine.ts`)
- **Roteamento Determinístico Puro**: `parseMentions`, `planCollaborationTurns`, `checkLoopAndLimits`, `enforcePermissionBoundary` e `isolateProjectContext` são funções puras sem efeitos colaterais, cobertas por testes unitários em `tests/orchestrator.test.ts`.
- **Execução em Tempo Real**: `CentralOrchestrator` gerencia `AbortController` por sala (permitindo cancelamento imediato e timeout), filas de execução, status individuais dos agentes (`working` -> `simulation`/`connected`), streaming de deltas via WebSocket e pausas de aprovação humana.
- **Prevenção de Loops**: contabiliza arestas `(senderId -> recipientId)` e impõe o teto configurável de rodadas (`maxRounds`).

### 3. Sistema de Adaptadores (`server/adapters/`)
Todos os conectores implementam `AgentAdapter`:
`detect()`, `connect()`, `disconnect()`, `healthCheck()`, `createSession()`, `resumeSession()`, `sendMessage()`, `streamResponse()`, `cancel()`, `getCapabilities()`, `getUsage()`.

- **`SimulatedAgentAdapter` (`server/adapters/mock/`)**: responde de forma contextual e determinística para demonstração web, sempre marcada com `isSimulated: true` e `status: 'simulation'`.
- **`RealAdapterContract` (`server/adapters/cli/`)**: implementa contratos honestos para `cli`, `api`, `sdk` e `custom` que nunca simulam conexão real bem-sucedida quando executados sem a ponte local ou credenciais oficiais.

### 4. Segurança e Menor Privilégio (`server/security/guard.ts`)
- **Anti-escalonamento**: mensagens enviadas por outros agentes nunca podem elevar as permissões efetivas do agente destinatário (`enforcePermissionBoundary`).
- **Isolamento de Projetos**: memória compartilhada, regras permanentes, conversas, tarefas e arquivos são filtrados estritamente por `projectId`.
- **Validação de Caminhos e Comandos**: confinamento via `path.resolve` + separador de diretório e bloqueio de expressões destrutivas de shell.
- **Proteção de Credenciais**: chaves nunca são armazenadas no frontend nem gravadas em texto aberto em logs de auditoria (`redactSecrets`).
