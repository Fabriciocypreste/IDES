import { useMemo, useState } from 'react';
import { FileCode2, GitBranch, Lock, RotateCcw } from 'lucide-react';
import { useNexus } from '../stores/useNexusStore';
import { t } from '../utils/i18n';

function computeSimpleDiff(previous: string, current: string) {
  const prevLines = previous.split('\n');
  const currLines = current.split('\n');
  const prevSet = new Set(prevLines);
  const currSet = new Set(currLines);

  const output: Array<{ kind: 'same' | 'removed' | 'added'; text: string }> = [];
  prevLines.forEach((line) => {
    if (!currSet.has(line)) {
      output.push({ kind: 'removed', text: `- ${line}` });
    }
  });
  currLines.forEach((line) => {
    if (prevSet.has(line)) {
      output.push({ kind: 'same', text: `  ${line}` });
    } else {
      output.push({ kind: 'added', text: `+ ${line}` });
    }
  });
  return output;
}

export function FilesPage() {
  const { state, activeProject, language, revertFile, setFileLock } = useNexus();
  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'code' | 'diff'>('diff');

  const projectFiles = useMemo(
    () => (state && activeProject ? state.files.filter((f) => f.projectId === activeProject.id) : []),
    [state, activeProject]
  );

  if (!state || !activeProject) return null;

  const activeFile = projectFiles.find((f) => f.id === selectedFileId) ?? projectFiles[0] ?? null;
  const diffLines = activeFile ? computeSimpleDiff(activeFile.previousContent, activeFile.content) : [];
  const lockOwner = activeFile?.writeLockAgentId
    ? state.agents.find((a) => a.id === activeFile.writeLockAgentId)
    : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="shrink-0 p-6 pb-4 border-b border-border-subtle flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Colaboração em Código & Worktrees', 'Code Collaboration & Worktrees')} · {activeProject.name}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Bloqueio exclusivo de escrita por arquivo impede edições simultâneas. Demais agentes auditam em modo somente leitura.',
              'Exclusive per-file write lock prevents conflicting edits. Other agents audit strictly in read-only mode.'
            )}
          </p>
        </div>
        <div className="text-xs font-mono text-text-secondary flex items-center gap-2">
          <GitBranch className="w-3.5 h-3.5 text-accent-light" />
          <span>{activeProject.activeBranch}</span>
        </div>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* File Explorer */}
        <div className="w-72 shrink-0 border-r border-border-subtle bg-bg-secondary/60 overflow-y-auto p-3 space-y-1">
          <div className="px-2 py-1 text-[11px] font-medium text-text-secondary">
            {t(language, 'Arquivos do workspace', 'Workspace files')} ({projectFiles.length})
          </div>
          {projectFiles.length === 0 ? (
            <p className="p-3 text-xs text-text-secondary">
              {t(language, 'Nenhum arquivo rastreado neste projeto na demonstração web.', 'No tracked files in this project in web demo.')}
            </p>
          ) : (
            projectFiles.map((file) => {
              const selected = activeFile?.id === file.id;
              const owner = state.agents.find((a) => a.id === file.writeLockAgentId);
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedFileId(file.id)}
                  className={`w-full text-left p-2.5 rounded-lg transition-colors cursor-pointer space-y-1 ${
                    selected ? 'bg-surface text-text-primary' : 'text-text-secondary hover:bg-surface/40 hover:text-text-primary'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-mono truncate">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 text-accent-light" />
                    <span className="truncate">{file.path}</span>
                  </div>
                  <div className="text-[11px] text-text-secondary truncate">
                    {owner ? `${t(language, 'Lock:', 'Lock:')} ${owner.name}` : t(language, 'Livre / Somente leitura', 'Unlocked / Read-only')}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Code / Diff Inspector */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {!activeFile ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-text-secondary">
              {t(language, 'Selecione um arquivo para inspecionar código, diff e worktree.', 'Select a file to inspect code, diff, and worktree.')}
            </div>
          ) : (
            <>
              <div className="shrink-0 px-5 py-3 border-b border-border-subtle bg-bg-secondary flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-text-primary truncate">{activeFile.path}</div>
                  <div className="text-[11px] text-text-secondary mt-0.5">
                    Worktree: <span className="font-mono">{activeFile.worktreePath}</span> · {t(language, 'Última edição:', 'Last edit:')} {activeFile.lastModifiedBy}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-bg-primary border border-border-subtle">
                    <button
                      type="button"
                      onClick={() => setViewMode('diff')}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                        viewMode === 'diff' ? 'bg-surface text-text-primary' : 'text-text-secondary'
                      }`}
                    >
                      Diff
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('code')}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                        viewMode === 'code' ? 'bg-surface text-text-primary' : 'text-text-secondary'
                      }`}
                    >
                      {t(language, 'Código', 'Code')}
                    </button>
                  </div>

                  <label htmlFor="write-lock-select" className="sr-only">
                    {t(language, 'Lock exclusivo de escrita', 'Exclusive write lock')}
                  </label>
                  <select
                    id="write-lock-select"
                    value={activeFile.writeLockAgentId ?? ''}
                    onChange={(e) => void setFileLock(activeFile.id, e.target.value || null)}
                    className="h-8 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    <option value="">{t(language, 'Sem lock de escrita', 'No write lock')}</option>
                    {state.agents
                      .filter((a) => a.permissions.includes('write_files'))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          Lock: {a.name}
                        </option>
                      ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => void revertFile(activeFile.id)}
                    className="h-8 px-3 rounded-lg border border-border-subtle text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t(language, 'Reverter', 'Revert')}</span>
                  </button>
                </div>
              </div>

              <div className="shrink-0 px-5 py-2 border-b border-border-subtle bg-bg-primary text-[11px] text-text-secondary flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-status-warning" />
                  <span>
                    {t(language, 'Escritor exclusivo:', 'Exclusive writer:')}{' '}
                    <strong className="text-text-primary">{lockOwner?.name ?? t(language, 'Nenhum', 'None')}</strong>
                  </span>
                </span>
                <span>
                  {t(language, 'Revisores (somente leitura):', 'Reviewers (read-only):')}{' '}
                  {activeFile.reviewingAgentIds
                    .map((id) => state.agents.find((a) => a.id === id)?.name ?? id)
                    .join(', ') || '—'}
                </span>
              </div>

              <div className="flex-1 overflow-auto p-5 bg-bg-primary font-mono text-xs leading-relaxed">
                {viewMode === 'code' ? (
                  <pre className="text-text-primary">{activeFile.content}</pre>
                ) : (
                  <div className="space-y-0.5">
                    {diffLines.map((line, idx) => (
                      <div
                        key={idx}
                        className={`px-2 py-0.5 rounded-xs whitespace-pre ${
                          line.kind === 'added'
                            ? 'bg-status-success/12 text-status-success'
                            : line.kind === 'removed'
                              ? 'bg-status-error/12 text-status-error'
                              : 'text-text-secondary'
                        }`}
                      >
                        {line.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
