# Cypreste AI Nexus

**Many intelligences. One mission.**

Plataforma corporativa de colaboração e orquestração multiagentes de inteligência artificial para conectar IDEs, CLIs, SDKs, APIs e servidores MCP em salas de trabalho compartilhadas com isolamento de projetos, memória estruturada, quadro Kanban e governança de permissões.

## Principais Recursos

- **Chat Colaborativo Multiagentes**: seleção livre de participantes antes e durante cada sala, menções `@Agente` e `@todos`, respostas progressivas via WebSocket, Markdown completo (tabelas, código, diffs, anexos) e interrupção imediata de execução.
- **8 Modos de Colaboração**: Conversation, Team, Debate, Review, Battle, Consensus, Autonomous (com aprovação humana obrigatória) e Meeting (somente leitura).
- **Orquestrador Central Independente**: filas de execução, controle de rodadas, prevenção de loops, regras determinísticas opcionais (sem consumir tokens adicionais) e bloqueio contra elevação automática de permissões.
- **Gerenciador de Conexões & Adaptadores Modulares**: suporte estruturado para OpenAI Codex, ChatGPT, Cursor, GitHub Copilot, Qwen Code, DeepSeek, Gemini CLI, Google Antigravity, Cline, Roo Code, Claude Code, Windsurf, Amp, OpenCode, GLM e agentes personalizados. Distinção explícita entre **Simulação** e contratos reais.
- **Projetos e Memória Isolada**: múltiplos workspaces (`UniPlus`, `BTV+`, `PlayerFlix`, etc.) com regras permanentes bloqueadas e importação de `README.md` / `AGENTS.md`.
- **Colaboração em Código & Kanban**: explorador de arquivos, visualizador de diffs, bloqueio exclusivo de escrita por arquivo (worktree lock) e quadro Kanban com 8 colunas.
- **Pronto para Desktop Windows 11 (Electron)**: arquitetura preparada para Local Agent Bridge, SQLite e Windows Credential Manager.

## Requisitos

- Node.js 20+
- npm 10+

## Instalação e Execução Local

```bash
# 1. Instalar dependências
npm install

# 2. Executar em modo de desenvolvimento (Express + WebSocket + Vite na porta 3000)
npm run dev

# 3. Executar testes unitários do orquestrador e guardas de segurança
npm test

# 4. Compilar para produção
npm run build
NODE_ENV=production npm start
```

Acesse `http://localhost:3000` no navegador.

> **Modo Demonstração Web**: nenhuma chave de API externa é exigida para testar todos os fluxos de colaboração. Adaptadores simulados são sempre rotulados explicitamente como **Simulação** e nunca exibidos como conexões locais reais.

## Documentação Complementar

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — Arquitetura modular, fluxo WebSocket, segurança e persistência.
- [`AGENT_PROTOCOL.md`](./AGENT_PROTOCOL.md) — Especificação do protocolo interno padronizado de comunicação entre agentes.
- [`DESKTOP_ROADMAP.md`](./DESKTOP_ROADMAP.md) — Guia técnico para evolução desktop Electron no Windows 11 com Local Agent Bridge e SQLite.
- [`desktop/README.md`](./desktop/README.md) — Contratos IPC e ponte de subprocessos locais.
