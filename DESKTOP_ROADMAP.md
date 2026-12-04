# Guia de Migração e Empacotamento — Windows 11 + Electron (`DESKTOP_ROADMAP.md`)

O **Cypreste AI Nexus** já está estruturado para exportação em ZIP e continuidade imediata no **Windows 11** como aplicativo desktop nativo com **Electron**, sem depender de Gemini, Firebase ou serviços externos de nuvem.

---

## 1. Arquitetura Desktop Já Implementada no Repositório

Todos os contratos e módulos essenciais da camada desktop já foram criados e validados:

| Camada | Arquivo | O que já está pronto |
|---|---|---|
| Processo Principal Electron | `desktop/main.ts` | Gera token efêmero de 256 bits (`NEXUS_LOCAL_AUTH_TOKEN`), inicia o backend local em `127.0.0.1`, cria `BrowserWindow` com `contextIsolation: true`, `nodeIntegration: false` e `sandbox: true`, bloqueia navegações externas (`will-navigate` / `setWindowOpenHandler`), valida `senderFrame` em cada handler IPC e integra `safeStorage` (DPAPI do Windows 11). |
| Preload Seguro | `desktop/preload.ts` | Expõe somente `window.nexusDesktop` congelado via `contextBridge.exposeInMainWorld`, restrito à allowlist de canais em `desktop/ipc/channels.ts` (zero exposição de `ipcRenderer` ou APIs Node). |
| Validação de Canais IPC | `desktop/ipc/channels.ts` | Allowlist explícita de canais IPC + validação rigorosa de nomes de binários, caminhos, argumentos, permissões, chaves de cofre e worktrees (bloqueando metacaracteres de shell, bytes nulos e path traversal). |
| Descoberta de CLIs | `desktop/bridge/ExecutableDiscovery.ts` | Localização real de executáveis no PATH (`where.exe` no Windows / `which` no POSIX) + sonda `--version` usando `execFile` (`shell: false`). Nunca reporta um CLI ausente como instalado. |
| Gerenciador de Subprocessos | `desktop/bridge/SubprocessManager.ts` | Execução via `spawn(..., { shell: false, windowsHide: true })`, confinamento de diretório aos workspaces autorizados, ambiente mínimo, redação de segredos em `stdout`/`stderr`, sessões concorrentes isoladas, timeout e cancelamento real (`SIGTERM` + escalonamento para `taskkill.exe /PID /T /F` no Windows). |
| Ponte Modular | `desktop/bridge/LocalAgentBridgeImpl.ts` | Integra descoberta, subprocessos, `git worktree` seguro (`execFile('git', ...)`) e abstração de cofre de segredos (`SecretVaultBackend`). |
| Autenticação Ponta a Ponta | `src/services/authSession.ts`, `server/security/auth.ts`, `server.ts` | Token efêmero trafega **apenas em memória** via preload IPC -> `Authorization: Bearer` (REST e SSE via `fetch` streaming) e handshake in-band `auth:hello` (WebSocket). Parâmetros `?token=` em URL são rejeitados com `401` / close `4401`. |
| Persistência Resiliente | `server/persistence/store.ts` | Escrita assíncrona atômica (`.tmp` + `.bak`), detecção explícita de falhas, retentativas com backoff exponencial, limpeza de temporários órfãos, alerta visual no frontend e recuperação automática de `.bak`. |

---

## 2. Pré-requisitos no Windows 11

1. **Node.js 22 LTS** (x64 ou arm64) e **Git for Windows** no `PATH`.
2. Ferramentas CLI oficiais que você desejar conectar (opcionais — cada agente só fica ativo se o executável existir localmente):
   - OpenAI Codex CLI (`codex`)
   - Claude Code CLI (`claude`)
   - Gemini CLI (`gemini`)
   - Qwen Code CLI (`qwen`)
   - GitHub CLI + Copilot (`gh`)
   - Cline (`cline`), Roo Code (`roo`), Amp (`amp`), OpenCode (`opencode`)

---

## 3. Passo a Passo para Rodar no Windows 11 após Exportar o Projeto

### Etapa A — Instalar dependências e validar localmente
```powershell
npm install
npm test
npm run lint
npm run build
```

### Etapa B — Adicionar Electron e Empacotador (somente no ambiente local Windows)
```powershell
npm install -D electron electron-builder tsx
```

Adicione os scripts de desktop no `package.json`:
```json
{
  "main": "dist-desktop/main.js",
  "scripts": {
    "desktop:dev": "electron .",
    "desktop:build": "npm run build && esbuild desktop/main.ts --bundle --platform=node --format=esm --external:electron --outfile=dist-desktop/main.js && esbuild desktop/preload.ts --bundle --platform=node --format=cjs --external:electron --outfile=dist-desktop/preload.cjs"
  }
}
```

> **Nota sobre o Preload:** Em Electron com `sandbox: true`, recomenda-se compilar `desktop/preload.ts` em CommonJS (`.cjs`) e apontar `preload` em `desktop/main.ts` para o arquivo compilado.

### Etapa C — Executar em modo Desktop Local
```powershell
$env:NEXUS_RUNTIME="desktop"
$env:NEXUS_BACKEND_PORT="3471"
npm run desktop:dev
```

O processo principal (`desktop/main.ts`) iniciará automaticamente o servidor local em `http://127.0.0.1:3471`, injetará o token efêmero na memória do renderer via `window.nexusDesktop.getLocalServiceAuth()` e encerrará todos os subprocessos filhos ao fechar o aplicativo.

---

## 4. Migração da Persistência para SQLite Nativo (Windows 11)

A interface pública de `server/persistence/store.ts` foi mantida desacoplada para substituição direta por **SQLite**:

1. Instalar `better-sqlite3` no Windows:
   ```powershell
   npm install better-sqlite3
   npm install -D @types/better-sqlite3
   ```
2. Armazenar o banco em `%APPDATA%\CypresteAINexus\nexus.db` com:
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA foreign_keys = ON;`
   - Queries exclusivamente parametrizadas (`db.prepare(...).run(...)`).
3. Manter a mesma emissão de `PersistenceHealth` (`healthy` / `retrying` / `degraded`) para preservar os avisos de recuperação na UI.

---

## 5. Integração Real com CLIs e Adaptadores por Fornecedor

- Cada fornecedor possui arquitetura modular em `server/adapters/` (ex.: `SimulatedAgentAdapter`, `OpenAICompatibleAdapter`, `CliBridgeAdapter`).
- Para ativar um CLI local real no Windows 11, utilize `LocalAgentBridgeImpl.discoverInstalledClis()` e conecte a saída de `SubprocessManager` (`onStream`) ao `AdapterStreamChunk` do adaptador correspondente.
- **Princípio de Transparência:** Nunca mascarar adaptadores simulados como integrações reais. Conexões sem executável detectado permanecem explicitamente como `Não instalado`, `Desconectado` ou `Simulação`.
- **Autenticação Oficial:** Priorizar sessões oficiais autenticadas pela própria CLI ou credenciais armazenadas via Windows DPAPI (`electron.safeStorage`). Nunca extrair tokens privados ou cookies internos de IDEs de terceiros.

---

## 6. Empacotamento do Instalador Windows 11 (`electron-builder`)

Exemplo mínimo de configuração `electron-builder.yml`:
```yaml
appId: com.cypreste.ainexus
productName: Cypreste AI Nexus
directories:
  output: release
files:
  - dist/**
  - dist-desktop/**
  - server/**
win:
  target:
    - target: nsis
      arch: [x64, arm64]
nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
```

---

## 7. Limitações Atuais no Ambiente Cloud / Web Preview

1. **Executáveis locais Windows (`codex`, `claude`, `gh`, etc.):** Não são executados a partir do preview em nuvem. A descoberta real e o gerenciamento de subprocessos atuam quando empacotado/executado localmente no Windows 11.
2. **Persistência Web Preview:** Utiliza armazenamento atômico em arquivo JSON (`data/nexus-state.json` + `.bak`) pronto para troca por `better-sqlite3` no desktop.
3. **Adaptadores de Rede/API:** Funcionam imediatamente com endpoints compatíveis (OpenAI/Ollama/local) quando configurados com credencial válida; os agentes de demonstração operam com o selo explícito de **Simulação**.
