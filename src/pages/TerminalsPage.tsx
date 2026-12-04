import React, { useState } from 'react';
import { CornerDownLeft, ShieldCheck, Terminal } from 'lucide-react';
import { useNexus } from '../stores/useNexusStore';
import { t } from '../utils/i18n';

export function TerminalsPage() {
  const { state, activeProject, language, runTerminalCommand } = useNexus();
  const [command, setCommand] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!state || !activeProject) return null;

  const projectTerminals = state.terminals.filter((term) => term.projectId === activeProject.id);
  const activeTerm = projectTerminals[0] ?? state.terminals[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTerm || !command.trim()) return;
    setError(null);
    try {
      await runTerminalCommand(activeTerm.id, command);
      setCommand('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comando bloqueado pela validação de segurança.');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden p-6 space-y-4">
      <div className="pb-4 border-b border-border-subtle flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Terminais & Local Agent Bridge', 'Terminals & Local Agent Bridge')}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Validação estrita de comandos antes da execução. Subprocessos reais rodam exclusivamente via Electron Local Agent Bridge no Windows 11.',
              'Strict command validation before execution. Real local subprocesses run exclusively via the Electron Local Agent Bridge on Windows 11.'
            )}
          </p>
        </div>
        <span className="text-xs font-mono text-status-warning">
          {t(language, 'Preview Web Sandbox · Sem execução direta no SO', 'Web Sandbox Preview · No host OS execution')}
        </span>
      </div>

      {activeTerm && (
        <div className="flex-1 min-h-0 flex flex-col rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border-subtle flex items-center justify-between text-xs">
            <span className="font-mono text-text-primary flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-accent-light" />
              <span>{activeTerm.title}</span>
            </span>
            <span className="font-mono text-text-secondary">{activeTerm.cwd}</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 bg-bg-primary font-mono text-xs space-y-2">
            {activeTerm.lines.map((line) => (
              <div
                key={line.id}
                className={`whitespace-pre-wrap leading-relaxed ${
                  line.stream === 'stderr'
                    ? 'text-status-error'
                    : line.stream === 'system'
                      ? 'text-accent-light'
                      : 'text-text-primary'
                }`}
              >
                {line.text}
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="p-3 border-t border-border-subtle bg-bg-secondary space-y-2">
            {error && <p className="text-xs text-status-error">{error}</p>}
            <div className="flex items-center gap-2">
              <label htmlFor="terminal-command-input" className="sr-only">
                {t(language, 'Comando de validação', 'Validation command')}
              </label>
              <input
                id="terminal-command-input"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={t(language, 'Teste comandos seguros (ex: git status, npm test) ou teste bloqueio de segurança...', 'Try safe commands (e.g. git status, npm test) or test security guard...')}
                className="flex-1 h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
              />
              <button
                type="submit"
                className="h-9 px-3.5 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                <span>{t(language, 'Validar', 'Validate')}</span>
              </button>
            </div>
            <div className="text-[11px] text-text-secondary flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
              <span>
                {t(
                  language,
                  'Security Guard bloqueia expressões destrutivas (ex: rm -rf, sudo, pipes arbitrários) e mascara credenciais.',
                  'Security Guard blocks destructive expressions (e.g. rm -rf, sudo, arbitrary shell pipes) and redacts credentials.'
                )}
              </span>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
