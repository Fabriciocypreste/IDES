import React, { useState } from 'react';
import { FileText, FolderGit2, Lock, Plus, X } from 'lucide-react';
import { useNexus } from '../../stores/useNexusStore';
import { PERMISSION_LABELS, t } from '../../utils/i18n';

export function ProjectsPage() {
  const {
    state,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    language,
    createProject,
    addProjectRule,
    importProjectDocument,
  } = useNexus();

  const [showNewModal, setShowNewModal] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localDirectory, setLocalDirectory] = useState('C:\\Workspaces\\NovoProjeto');
  const [gitRepository, setGitRepository] = useState('');

  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleContent, setRuleContent] = useState('');

  const [docFilename, setDocFilename] = useState('AGENTS.md');
  const [docContent, setDocContent] = useState('');

  if (!state || !activeProject) return null;

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createProject({ name, description, localDirectory, gitRepository });
    setName('');
    setDescription('');
    setGitRepository('');
    setShowNewModal(false);
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleTitle.trim() || !ruleContent.trim()) return;
    await addProjectRule(activeProject.id, ruleTitle, ruleContent);
    setRuleTitle('');
    setRuleContent('');
  };

  const handleImportDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFilename.trim() || !docContent.trim()) return;
    await importProjectDocument(activeProject.id, docFilename, docContent);
    setDocContent('');
  };

  const projectConvCount = state.conversations.filter((c) => c.projectId === activeProject.id).length;
  const projectTaskCount = state.tasks.filter((task) => task.projectId === activeProject.id).length;
  const projectMemCount = state.memory.filter((m) => m.projectId === activeProject.id).length;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-border-subtle">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Projetos & Workspaces Isolados', 'Projects & Isolated Workspaces')}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Cada projeto mantém regras permanentes, documentação, conversas, tarefas e memória estritamente isoladas sem vazamento de contexto.',
              'Each project keeps permanent rules, docs, conversations, tasks, and memory strictly isolated with zero context leakage.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t(language, 'Novo projeto', 'New project')}</span>
        </button>
      </div>

      {/* Project Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {state.projects.map((proj) => {
          const isCurrent = proj.id === activeProjectId;
          return (
            <button
              key={proj.id}
              type="button"
              onClick={() => setActiveProjectId(proj.id)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                isCurrent ? 'bg-surface border-accent' : 'bg-bg-secondary border-border-subtle hover:bg-surface/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-text-primary flex items-center gap-2">
                  <FolderGit2 className="w-4 h-4 text-accent-light" />
                  <span>{proj.name}</span>
                </span>
                <span className="text-[11px] font-mono text-text-secondary">{proj.activeBranch}</span>
              </div>
              <p className="text-xs text-text-secondary line-clamp-2">{proj.description}</p>
              <div className="text-[11px] font-mono text-text-secondary truncate">{proj.localDirectory}</div>
            </button>
          );
        })}
      </div>

      {/* Selected Project Workspace Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Permanent Rules */}
        <section className="lg:col-span-6 rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                <Lock className="w-4 h-4 text-status-warning" />
                <span>{t(language, 'Regras permanentes', 'Permanent rules')} · {activeProject.name}</span>
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                {t(
                  language,
                  'Injetadas automaticamente aos agentes participantes. Protegidas contra alteração sem autorização.',
                  'Automatically supplied to participating agents. Protected from unauthorized modification.'
                )}
              </p>
            </div>
            <span className="text-xs font-mono text-text-secondary">
              {projectConvCount} salas · {projectTaskCount} tarefas · {projectMemCount} memórias
            </span>
          </div>

          <div className="space-y-2.5">
            {activeProject.permanentRules.map((rule) => (
              <div key={rule.id} className="p-3 rounded-lg bg-bg-primary border border-border-subtle space-y-1">
                <div className="text-xs font-semibold text-text-primary">{rule.title}</div>
                <p className="text-xs text-text-secondary leading-relaxed">{rule.content}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddRule} className="pt-3 border-t border-border-subtle space-y-2">
            <div className="text-xs font-medium text-text-primary">
              {t(language, 'Adicionar regra permanente', 'Add permanent rule')}
            </div>
            <input
              value={ruleTitle}
              onChange={(e) => setRuleTitle(e.target.value)}
              placeholder={t(language, 'Título da regra', 'Rule title')}
              className="w-full h-8 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
            />
            <textarea
              rows={2}
              value={ruleContent}
              onChange={(e) => setRuleContent(e.target.value)}
              placeholder={t(language, 'Restrição ou diretriz arquitetural obrigatória...', 'Mandatory architectural constraint or policy...')}
              className="w-full p-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
            />
            <button
              type="submit"
              className="h-8 px-3.5 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer"
            >
              {t(language, 'Salvar regra', 'Save rule')}
            </button>
          </form>
        </section>

        {/* Documentation Import (README.md, AGENTS.md) */}
        <section className="lg:col-span-6 rounded-xl bg-bg-secondary border border-border-subtle p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <FileText className="w-4 h-4 text-accent-light" />
              <span>{t(language, 'Documentos de contexto (README.md / AGENTS.md)', 'Context documents (README.md / AGENTS.md)')}</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              {t(language, 'Permissões do projeto:', 'Project permissions:')}{' '}
              {activeProject.permissions.map((p) => PERMISSION_LABELS[language][p]).join(' · ')}
            </p>
          </div>

          <div className="space-y-2.5 max-h-56 overflow-y-auto">
            {activeProject.documents.map((doc) => (
              <details key={doc.id} className="rounded-lg bg-bg-primary border border-border-subtle">
                <summary className="px-3 py-2 text-xs font-mono text-text-primary cursor-pointer flex items-center justify-between">
                  <span>{doc.filename}</span>
                  <span className="text-text-secondary">{doc.kind}</span>
                </summary>
                <pre className="p-3 border-t border-border-subtle text-xs font-mono text-text-secondary whitespace-pre-wrap">
                  {doc.content}
                </pre>
              </details>
            ))}
          </div>

          <form onSubmit={handleImportDoc} className="pt-3 border-t border-border-subtle space-y-2">
            <div className="text-xs font-medium text-text-primary">
              {t(language, 'Importar README.md, AGENTS.md ou especificação técnica', 'Import README.md, AGENTS.md or technical spec')}
            </div>
            <input
              value={docFilename}
              onChange={(e) => setDocFilename(e.target.value)}
              placeholder="README.md / AGENTS.md"
              className="w-full h-8 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
            <textarea
              rows={3}
              value={docContent}
              onChange={(e) => setDocContent(e.target.value)}
              placeholder={t(language, 'Cole o conteúdo Markdown do documento...', 'Paste Markdown document content...')}
              className="w-full p-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
            <button
              type="submit"
              className="h-8 px-3.5 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer"
            >
              {t(language, 'Importar documento', 'Import document')}
            </button>
          </form>
        </section>
      </div>

      {/* Create Project Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-proj-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-md rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-proj-title" className="text-base font-semibold text-text-primary">
                {t(language, 'Criar novo projeto', 'Create new project')}
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label={t(language, 'Fechar', 'Close')}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              <div>
                <label htmlFor="proj-name" className="text-xs text-text-secondary">{t(language, 'Nome do projeto', 'Project name')} *</label>
                <input
                  id="proj-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Engenharia de Desempenho"
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-desc" className="text-xs text-text-secondary">{t(language, 'Descrição', 'Description')}</label>
                <textarea
                  id="proj-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full p-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-dir" className="text-xs text-text-secondary">{t(language, 'Diretório local (Windows 11)', 'Local directory (Windows 11)')}</label>
                <input
                  id="proj-dir"
                  value={localDirectory}
                  onChange={(e) => setLocalDirectory(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-git" className="text-xs text-text-secondary">{t(language, 'Repositório Git', 'Git repository')}</label>
                <input
                  id="proj-git"
                  value={gitRepository}
                  onChange={(e) => setGitRepository(e.target.value)}
                  placeholder="https://github.com/org/repo"
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="h-9 px-4 rounded-lg border border-border-subtle text-xs text-text-secondary cursor-pointer"
              >
                {t(language, 'Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
              >
                {t(language, 'Criar projeto', 'Create project')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
