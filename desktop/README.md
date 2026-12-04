# Desktop Layer — Electron + Windows 11 (`desktop/`)

Esta pasta contém a arquitetura desktop modular pronta para empacotamento no **Windows 11** com **Electron**:

- `main.ts`: processo principal Electron com geração de token efêmero de 256 bits, inicialização do backend local em `127.0.0.1`, `BrowserWindow` endurecido (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`), bloqueio de navegações externas, validação de `senderFrame` nos handlers IPC e integração com `safeStorage` (DPAPI do Windows).
- `preload.ts`: ponte segura via `contextBridge.exposeInMainWorld('nexusDesktop', ...)` utilizando exclusivamente canais da allowlist em `ipc/channels.ts`.
- `ipc/channels.ts`: catálogo de canais IPC permitidos e validadores de entrada contra injeção de shell, bytes nulos e path traversal.
- `bridge/LocalAgentBridge.ts`: contrato TypeScript compartilhado entre processo principal, preload e renderer (`src/types/desktop.d.ts`).
- `bridge/ExecutableDiscovery.ts`: descoberta real de executáveis locais via `where.exe` (Windows) / `which` (POSIX) e sonda `--version` com `execFile` (`shell: false`). Nunca simula presença de CLIs ausentes.
- `bridge/SubprocessManager.ts`: gerenciador de subprocessos com `spawn(..., { shell: false, windowsHide: true })`, confinamento de diretório, redação de segredos em logs/streams, isolamento de sessões concorrentes, timeout e cancelamento real (`SIGTERM` + `taskkill.exe /PID /T /F` no Windows).
- `bridge/LocalAgentBridgeImpl.ts`: implementação completa do contrato combinando descoberta, subprocessos, `git worktree` seguro e cofre de segredos.

Consulte [`DESKTOP_ROADMAP.md`](../DESKTOP_ROADMAP.md) na raiz do projeto para instruções passo a passo de build, SQLite (`better-sqlite3`) e empacotamento no Windows 11.
