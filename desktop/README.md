# Desktop Layer (Electron + Windows 11 Ready)

Este diretório concentra os contratos de integração preparados para a evolução desktop do **Cypreste AI Nexus**:

- `bridge/LocalAgentBridge.ts`: contrato TypeScript para descoberta de executáveis CLI no Windows 11, gerenciamento seguro de subprocessos (`spawn` sem `shell: true`), streaming JSONL/SSE, gerenciamento de Git Worktree e armazenamento de segredos via DPAPI / Windows Credential Manager.

Consulte `DESKTOP_ROADMAP.md` na raiz do repositório para o roteiro completo de empacotamento com Electron e SQLite.
