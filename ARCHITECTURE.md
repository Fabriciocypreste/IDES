# Arquitetura — Cypreste AI Nexus

## Visão Geral

O **Cypreste AI Nexus** separa estritamente interface, protocolo de mensagens, orquestração orientada a eventos, adaptadores isolados por conexão/fornecedor, validação/segurança e persistência atômica. Essa separação permite executar a aplicação como Web App Node.js/React hoje e evoluí-la diretamente para Electron (Windows 11) sem reescrever o núcleo.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Frontend (React + TypeScript + Tailwind CSS v4)                         │
│  src/layouts/   src/features/   src/pages/   src/stores/useNexusStore   │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ REST (/api/*) + WebSocket (/ws) + SSE (/api/events)
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Backend Modular (Express + ws) — server.ts                              │
│  ├── server/security/localConfig.ts    (127.0.0.1 Desktop vs Cloud)     │
│  ├── server/security/auth.ts           (Token local + Origin guard)     │
│  ├── server/security/schemas.ts        (Validação REST e frames WS)     │
│  ├── server/security/guard.ts          (Sanitização, permissões, paths) │
│  ├── server/routes/api.ts              (CRUD validado, /capabilities)   │
│  ├── server/orchestration/engine.ts    (EventEmitter, filas, checkpoints)│
│  ├── src/orchestrator/routing.ts       (Roteamento puro & handoffs)     │
│  ├── server/adapters/                  (Multi-instância por conexão)    │
│  └── server/persistence/store.ts       (Atômico assíncrono .tmp + .bak) │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ IPC Seguro + Token Efêmero (Desktop Win11)
┌──────────────────────────────▼──────────────────────────────────────────┐
│ Desktop Layer — desktop/bridge/LocalAgentBridge.ts                      │
│  CLI Discovery · Subprocess Streaming · Git Worktree · Credential Vault │
└─────────────────────────────────────────────────────────────────────────┘
```

## Camadas Principais

### 1. Protocolo Interno (`src/protocols/agentProtocol.ts`)
Define `ProtocolMessage` com 13 tipos normalizados (`user_message`, `agent_response`, `help_request`, `review_request`, `task_assignment`, `task_result`, `critique`, `proposal`, `approval_request`, `approval_result`, `tool_event`, `error`, `final_consensus`). Nenhum componente de UI ou motor de orquestração depende do formato proprietário de fornecedores externos.

### 2. Orquestrador Central Orientado a Eventos (`src/orchestrator/routing.ts` + `server/orchestration/engine.ts`)
- **Barramento de Eventos**: `CentralOrchestrator` emite eventos tipados (`prompt:received`, `turn:enqueued`, `turn:started`, `turn:completed`, `handoff:requested`, `approval:paused`, `approval:resumed`, `approval:rejected`, `conversation:cancelled`, `conversation:error`, `conversation:completed`).
- **Roteamento Dinâmico entre Agentes**: `extractAgentRoutingIntents` analisa `@menções` e intenções de revisão, crítica ou pedido de ajuda emitidas por agentes participantes e enfileira novos turnos dinamicamente respeitando `maxRounds`, prevenção de loops (`checkLoopAndLimits`) e fronteira de permissões (`enforcePermissionBoundary`).
- **Filas Independentes por Conversa & Controle de Concorrência**: cada conversa possui sua própria fila (`queuesByConversation`) e `AbortController`. Um semáforo assíncrono (`ConcurrencySemaphore`) aplica o limite global `maxConcurrency` entre conversas simultâneas com suporte a cancelamento imediato.
- **Pausa e Retomada Verificável de Aprovações**: ao atingir um gate `approval_request`, o orquestrador salva um `PausedExecutionCheckpoint`, marca as etapas restantes como `paused` e interrompe a execução. Ao aprovar (`approved`), retoma efetivamente as etapas restantes; ao rejeitar (`rejected`), descarta o checkpoint e cancela as etapas pendentes sem executá-las.

### 3. Registro Multi-Instância de Adaptadores (`server/adapters/`)
- **`AdapterRegistry` + `ProviderAdapterFactory`**: indexados por `agent.id` (ID da conexão), permitindo múltiplas conexões e modelos simultâneos do mesmo fornecedor (ex.: dois adaptadores OpenAI com modelos e permissões distintas) com sessões e ciclos de vida totalmente isolados.
- **`SimulatedAgentAdapter` (`server/adapters/mock/`)**: adaptador de demonstração web sempre marcado com `isSimulated: true` e `status: 'simulation'`.
- **`RealAdapterContract` (`server/adapters/cli/`)**: contratos honestos para `cli`, `api`, `sdk` e `custom` que nunca simulam conexão real bem-sucedida quando executados sem a ponte local no Windows 11.

### 4. Persistência Atômica Assíncrona (`server/persistence/store.ts`)
- Substitui gravações síncronas a cada mutação por escrita assíncrona com debounce (`debounceMs`), fila serializada (`writeChain`), gravação em arquivo temporário (`.tmp`), backup da última versão válida (`.bak`) e `rename` atômico, além de `flush()` no encerramento gracioso (`SIGINT`/`SIGTERM`).
- Contrato de repositório preparado para substituição transparente por SQLite (`better-sqlite3` em WAL mode) na versão Desktop.

### 5. Segurança, Schemas e Preparação Localhost (`server/security/`)
- **Validação Runtime**: todos os endpoints REST (`server/routes/api.ts`) e frames WebSocket (`server.ts`) são validados contra schemas explícitos (`server/security/schemas.ts`).
- **Autenticação Local Desktop**: quando `NEXUS_RUNTIME=desktop`, o serviço vincula exclusivamente em `127.0.0.1`, exige token efêmero de sessão (`Authorization: Bearer` ou `x-nexus-token`) em timing-safe comparison e valida cabeçalho `Origin` restrito a loopback.
- **Menor Privilégio e Isolamento**: mensagens entre agentes jamais elevam permissões do destinatário; memória e regras são estritamente filtradas por `projectId`; segredos são mascarados (`redactSecrets`).

## Matriz de Escopo e Limitações Restantes (Web Cloud vs Desktop Windows 11)

| Capacidade | Estado Atual (Web Cloud) | Próxima Etapa (Desktop Windows 11) |
| :--- | :--- | :--- |
| Orquestrador orientado a eventos, filas por sala, roteamento dinâmico, concorrência, cancelamento, timeout e pausa/retomada de aprovações | **Real (implementado e testado)** | Mantido integralmente no núcleo |
| Validação de schemas REST/WS, isolamento de projetos e autenticação local (`127.0.0.1`) | **Real (implementado e testado)** | Ativado automaticamente com `NEXUS_RUNTIME=desktop` |
| Persistência atômica com debounce e backup `.bak` | **Real (JSON atômico)** | Migração para SQLite (`better-sqlite3` em `%APPDATA%`) |
| Execução de agentes no navegador sem chaves pagas | **Simulado (`SimulatedAgentAdapter`)** | Substituído por CLIs/SDKs/MCP oficiais via Local Agent Bridge |
| Descoberta automática de executáveis CLI (`codex`, `claude`, `qwen`, `gemini`, etc.) | **Não implementado no cloud (proibido acessar SO local)** | Implementado via Electron Main Process (`where.exe` + `spawn(..., { shell: false })`) |
| Terminal e Git Worktree reais no repositório do usuário | **Simulado / sandbox de validação** | Execução real em worktrees isoladas com write-lock de disco |
| Cofre de credenciais do sistema operacional | **Não aplicável no cloud** | Windows Credential Manager / Electron `safeStorage` (DPAPI) |
