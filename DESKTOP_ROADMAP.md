# Desktop Roadmap (Windows 11 + Electron) — DESKTOP_ROADMAP.md

Esta aplicação web já está estruturada para exportação em ZIP e evolução direta para um aplicativo desktop nativo no **Windows 11** usando **Electron**, mantendo o mesmo frontend React e o mesmo motor de orquestração TypeScript.

## Fase 1 — Empacotamento Electron & IPC Seguro

1. Adicionar `electron`, `electron-builder` e `preload.ts` em `desktop/`.
2. Configurar `BrowserWindow` com `contextIsolation: true`, `nodeIntegration: false` e `sandbox: true`.
3. Expor exclusivamente a ponte tipada definida em `desktop/bridge/LocalAgentBridge.ts` via `contextBridge.exposeInMainWorld('nexusDesktop', ...)`, incluindo `getLocalServiceAuth()` para entregar o token efêmero ao renderer.
4. Iniciar o backend com `NEXUS_RUNTIME=desktop` — `server/security/localConfig.ts` e `server/security/auth.ts` já vinculam automaticamente o servidor em `127.0.0.1`, geram token efêmero por instância e validam `Origin` de loopback em REST, SSE e WebSocket.

## Fase 2 — Persistência SQLite Local

1. Substituir a implementação interna de `server/persistence/store.ts` (que hoje utiliza escrita assíncrona atômica com debounce + `.tmp`/`.bak` e `flush()` no shutdown) mantendo a mesma interface pública por `better-sqlite3` armazenado em `%APPDATA%\CypresteAINexus\nexus.db`.
2. Habilitar `WAL` mode (`PRAGMA journal_mode = WAL;`) e tabelas indexadas para `projects`, `agents`, `conversations`, `messages`, `tasks`, `memory_entries`, `approvals` e `audit_logs`.
3. Utilizar queries exclusivamente parametrizadas (`db.prepare(...).run(...)`).

## Fase 3 — Descoberta Automática e Execução Real de CLIs (Local Agent Bridge)

1. Implementar `discoverInstalledAgents()` usando resolução segura (`where.exe` / verificação de caminhos conhecidos sem `shell: true`) para:
   - `codex` (OpenAI Codex CLI)
   - `claude` (Claude Code CLI)
   - `gemini` (Gemini CLI)
   - `qwen` (Qwen Code CLI)
   - `gh copilot` (GitHub Copilot CLI)
   - `amp`, `opencode`, `antigravity`
2. Validar versão instalada (`--version`) e consultar documentação oficial antes de passar qualquer flag. Nunca inventar argumentos não documentados.
3. Executar subprocessos com `child_process.spawn(execPath, validatedArgs, { shell: false, cwd: authorizedDir })`, consumindo streams JSON / JSONL / SSE e traduzindo para `AdapterStreamChunk`.
4. Respeitar autenticação oficial existente do fornecedor (OAuth CLI / assinatura ativa), sem acessar cookies privados ou tokens internos de IDEs por métodos não autorizados.

## Fase 4 — Windows Credential Manager & Permissões

1. Integrar `keytar` ou API nativa `safeStorage` do Electron (DPAPI do Windows 11) para guardar credenciais opcionais de API.
2. Nunca gravar segredos em `nexus.db`, no frontend ou em logs.

## Fase 5 — Git Worktree & Colaboração Real em Código

1. Para cada agente com permissão `write_files`, criar uma worktree isolada:
   `git worktree add .nexus-worktrees/<agent-slug>-<task-id> -b nexus/<agent-slug>/<task-id>`
2. Manter bloqueio exclusivo de escrita por arquivo no orquestrador; revisores recebem acesso somente leitura ao diff gerado.
3. Exigir aprovação humana via modal nativo/painel de aprovações antes de `git merge`, `git push`, `npm install` ou deploy.

## Fase 6 — Instalador Windows 11

Configurar `electron-builder` com alvo `nsis` (x64/arm64), assinatura de código e atualizações verificadas.
