import React, { useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { Language, PermissionKey, ThemeMode } from '../../types/nexus';
import { useNexus } from '../../stores/useNexusStore';
import { PERMISSION_LABELS, t } from '../../utils/i18n';

const ALL_PERMS: PermissionKey[] = [
  'chat_only',
  'read_files',
  'write_files',
  'run_commands',
  'network_access',
  'git',
  'install_deps',
  'publish',
];

export function SettingsPage() {
  const { state, language, updateSettings, resetDemo } = useNexus();
  const [newDir, setNewDir] = useState('');

  if (!state) return null;
  const s = state.settings;

  const handleAddDirectory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDir.trim()) return;
    await updateSettings({
      authorizedDirectories: Array.from(new Set([...s.authorizedDirectories, newDir.trim()])),
    });
    setNewDir('');
  };

  const toggleDefaultPermission = async (perm: PermissionKey) => {
    const next = s.defaultPermissions.includes(perm)
      ? s.defaultPermissions.filter((p) => p !== perm)
      : [...s.defaultPermissions, perm];
    await updateSettings({ defaultPermissions: next });
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl">
      <div className="pb-4 border-b border-border-subtle flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Configurações da Plataforma', 'Platform Settings')}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Gerencie idioma, tema, regras do orquestrador, limites de segurança, diretórios autorizados e backup local.',
              'Configure language, theme, orchestrator limits, security gates, authorized directories, and local backup.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/backup/export"
            download="cypreste-ai-nexus-backup.json"
            className="h-9 px-3.5 rounded-lg border border-border-subtle bg-bg-secondary text-xs font-medium text-text-primary hover:bg-surface inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-accent-light" />
            <span>{t(language, 'Backup JSON', 'Backup JSON')}</span>
          </a>
          <button
            type="button"
            onClick={() => void resetDemo()}
            className="h-9 px-3.5 rounded-lg border border-border-subtle text-xs text-text-secondary hover:text-status-warning inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t(language, 'Restaurar dados iniciais', 'Reset seed data')}</span>
          </button>
        </div>
      </div>

      {/* Appearance & Locale */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-primary">
          {t(language, 'Idioma e Aparência', 'Language & Appearance')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-lang" className="text-xs text-text-secondary">{t(language, 'Idioma', 'Language')}</label>
            <select
              id="set-lang"
              value={s.language}
              onChange={(e) => void updateSettings({ language: e.target.value as Language })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
            >
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en-US">English (US)</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-theme" className="text-xs text-text-secondary">{t(language, 'Tema', 'Theme')}</label>
            <select
              id="set-theme"
              value={s.theme}
              onChange={(e) => void updateSettings({ theme: e.target.value as ThemeMode })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
            >
              <option value="dark">{t(language, 'Escuro corporativo (#0B1018)', 'Corporate Dark (#0B1018)')}</option>
              <option value="light">{t(language, 'Claro minimalista', 'Minimalist Light')}</option>
            </select>
          </div>
        </div>
      </section>

      {/* Orchestrator Limits & Coordinator */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-primary">
          {t(language, 'Orquestrador & Limites de Execução', 'Orchestrator & Execution Limits')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-coord" className="text-xs text-text-secondary">{t(language, 'Agente coordenador padrão', 'Default coordinator agent')}</label>
            <select
              id="set-coord"
              value={s.coordinatorAgentId ?? ''}
              onChange={(e) => void updateSettings({ coordinatorAgentId: e.target.value || null })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
            >
              <option value="">{t(language, 'Regras determinísticas (zero tokens extras)', 'Deterministic rules (zero extra tokens)')}</option>
              {state.agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="set-model" className="text-xs text-text-secondary">{t(language, 'Modelo padrão', 'Default model')}</label>
            <input
              id="set-model"
              value={s.defaultModel}
              onChange={(e) => void updateSettings({ defaultModel: e.target.value })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
          </div>
          <div>
            <label htmlFor="set-rounds" className="text-xs text-text-secondary">{t(language, 'Máximo de rodadas por conversa', 'Max rounds per conversation')}</label>
            <input
              id="set-rounds"
              type="number"
              min={1}
              max={12}
              value={s.maxRounds}
              onChange={(e) => void updateSettings({ maxRounds: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
          </div>
          <div>
            <label htmlFor="set-timeout" className="text-xs text-text-secondary">{t(language, 'Timeout de execução (ms)', 'Execution timeout (ms)')}</label>
            <input
              id="set-timeout"
              type="number"
              min={5000}
              max={120000}
              step={1000}
              value={s.timeoutMs}
              onChange={(e) => void updateSettings({ timeoutMs: Math.max(5000, Number(e.target.value) || 30000) })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
          </div>
          <div>
            <label htmlFor="set-conc" className="text-xs text-text-secondary">{t(language, 'Limite de concorrência', 'Max concurrency')}</label>
            <input
              id="set-conc"
              type="number"
              min={1}
              max={8}
              value={s.maxConcurrency}
              onChange={(e) => void updateSettings({ maxConcurrency: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
          </div>
          <div>
            <label htmlFor="set-budget" className="text-xs text-text-secondary">{t(language, 'Orçamento de tokens / sessão', 'Token budget / session')}</label>
            <input
              id="set-budget"
              type="number"
              min={5000}
              step={5000}
              value={s.tokenBudgetPerSession}
              onChange={(e) => void updateSettings({ tokenBudgetPerSession: Math.max(5000, Number(e.target.value) || 50000) })}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
          </div>
        </div>
      </section>

      {/* Approval Gates & Default Permissions */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-primary">
          {t(language, 'Segurança, Aprovações e Permissões Padrão', 'Security, Approvals & Default Permissions')}
        </h2>
        <div className="space-y-2 text-xs">
          <label className="flex items-center gap-2.5 text-text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={s.requireApprovalForWrite}
              onChange={(e) => void updateSettings({ requireApprovalForWrite: e.target.checked })}
              className="accent-accent"
            />
            <span>{t(language, 'Exigir aprovação humana antes de escrita em arquivos', 'Require human approval before file writes')}</span>
          </label>
          <label className="flex items-center gap-2.5 text-text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={s.requireApprovalForMergeDeploy}
              onChange={(e) => void updateSettings({ requireApprovalForMergeDeploy: e.target.checked })}
              className="accent-accent"
            />
            <span>{t(language, 'Exigir aprovação humana para merge, publicação e deploy', 'Require human approval for merge, publish, and deploy')}</span>
          </label>
          <label className="flex items-center gap-2.5 text-text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={s.requireApprovalForCommands}
              onChange={(e) => void updateSettings({ requireApprovalForCommands: e.target.checked })}
              className="accent-accent"
            />
            <span>{t(language, 'Exigir aprovação humana antes de comandos de terminal', 'Require human approval before terminal commands')}</span>
          </label>
        </div>

        <div className="pt-2 border-t border-border-subtle space-y-2">
          <div className="text-xs font-medium text-text-secondary">
            {t(language, 'Permissões padrão para novos agentes (menor privilégio)', 'Default permissions for new agents (least privilege)')}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ALL_PERMS.map((perm) => (
              <label key={perm} className="flex items-center gap-2 p-2 rounded-lg bg-bg-primary border border-border-subtle text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={s.defaultPermissions.includes(perm)}
                  onChange={() => void toggleDefaultPermission(perm)}
                  className="accent-accent"
                />
                <span className="truncate">{PERMISSION_LABELS[language][perm]}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* Authorized Directories & Retention */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-primary">
          {t(language, 'Diretórios Autorizados (Windows 11) & Retenção', 'Authorized Directories (Windows 11) & Retention')}
        </h2>
        <div className="space-y-1.5">
          {s.authorizedDirectories.map((dir) => (
            <div key={dir} className="flex items-center justify-between px-3 py-2 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono">
              <span className="truncate text-text-primary">{dir}</span>
              <button
                type="button"
                onClick={() =>
                  void updateSettings({
                    authorizedDirectories: s.authorizedDirectories.filter((d) => d !== dir),
                  })
                }
                className="text-text-secondary hover:text-status-error ml-2 cursor-pointer"
              >
                {t(language, 'Remover', 'Remove')}
              </button>
            </div>
          ))}
        </div>
        <form onSubmit={handleAddDirectory} className="flex gap-2">
          <input
            value={newDir}
            onChange={(e) => setNewDir(e.target.value)}
            placeholder="C:\Workspaces\MeuProjeto"
            aria-label={t(language, 'Novo diretório autorizado', 'New authorized directory')}
            className="flex-1 h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
          />
          <button type="submit" className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer">
            {t(language, 'Autorizar', 'Authorize')}
          </button>
        </form>
        <div className="pt-2 flex items-center justify-between text-xs text-text-secondary">
          <label htmlFor="set-retention">{t(language, 'Retenção de histórico (dias)', 'History retention (days)')}</label>
          <input
            id="set-retention"
            type="number"
            min={7}
            max={365}
            value={s.historyRetentionDays}
            onChange={(e) => void updateSettings({ historyRetentionDays: Math.max(7, Number(e.target.value) || 90) })}
            className="w-24 h-8 px-2.5 rounded-lg bg-bg-primary border border-border-subtle font-mono text-text-primary"
          />
        </div>
      </section>
    </div>
  );
}
