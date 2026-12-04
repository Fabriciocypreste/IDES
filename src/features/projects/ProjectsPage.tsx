import React, { useState } from 'react';
import { CheckCircle2, FileText, FolderGit2, FolderOpen, GitBranch, Lock, Plus, X } from 'lucide-react';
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
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-border-subtle">
        <div className="flex items-start gap-3.5">
          <span className="w-10 h-10 rounded-xl nexus-icon-box flex items-center justify-center text-accent-light shrink-0 mt-0.5">
            <FolderGit2 className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-text-primary">
              {t(language, 'Projetos & Workspaces Isolados', 'Projects & Isolated Workspaces')}
            </h1>
            <p className="text-xs text-text-secondary mt-1 max-w-2xl">
              {t(
                language,
                'Cada projeto mantém regras permanentes, documentação, conversas, tarefas e memória estritamente isoladas sem vazamento de contexto.',
                'Each project keeps permanent rules, docs, conversations, tasks, and memory strictly isolated with zero context leakage.'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>{t(language, 'Novo projeto', 'New project')}</span>
        </button>
      </div>

      {/* Project Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {state.projects.map((proj) => {
          const isCurrent = proj.id === activeProjectId;
          const roomsCount = state.conversations.filter((c) => c.projectId === proj.id).length;
          const tasksCount = state.tasks.filter((tk) => tk.projectId === proj.id).length;
          const memCount = state.memory.filter((m) => m.projectId === proj.id).length;
          return (
            <button
              key={proj.id}
              type="button"
              onClick={() => setActiveProjectId(proj.id)}
              className={`nexus-card-interactive text-left p-5 rounded-2xl cursor-pointer flex flex-col justify-between gap-3.5 ${
                isCurrent ? 'border-accent/70 ring-1 ring-accent/25' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl nexus-icon-box flex items-center justify-center shrink-0 text-accent-light">
                      <FolderGit2 className="w-4 h-4" />
                    </span>
                    <span className="text-sm font-semibold text-text-primary truncate">{proj.name}</span>
                  </div>
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t(language, 'Ativo', 'Active')}</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-text-secondary line-clamp-2 leading-relaxed">{proj.description}</p>
              </div>

              <div className="space-y-1.5 pt-2.5 border-t border-border-subtle text-[11px] text-text-secondary">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-mono truncate">
                    <GitBranch className="w-3 h-3 text-accent-light shrink-0" />
                    <span>{proj.activeBranch}</span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {roomsCount}s · {tasksCount}t · {memCount}m
                  </span>
                </div>
                <div className="flex items-center gap-1.5 font-mono truncate">
                  <FolderOpen className="w-3 h-3 shrink-0" />
                  <span className="truncate">{proj.localDirectory}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Project Workspace Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Permanent Rules */}
        <section className="lg:col-span-6 nexus-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl nexus-icon-box flex items-center justify-center shrink-0 text-status-warning">
                <Lock className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-text-primary">
                  {t(language, 'Regras permanentes', 'Permanent rules')} · {activeProject.name}
                </h2>
                <p className="text-xs text-text-secondary mt-0.5">
                  {t(
                    language,
                    'Injetadas automaticamente aos agentes participantes. Protegidas contra alteração sem autorização.',
                    'Automatically supplied to participating agents. Protected from unauthorized modification.'
                  )}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-text-secondary">
              {projectConvCount} salas · {projectTaskCount} tarefas · {projectMemCount} memórias
            </span>
          </div>

          <div className="divide-y divide-border-subtle border-y border-border-subtle">
            {activeProject.permanentRules.map((rule) => (
              <div key={rule.id} className="py-3 space-y-1">
                <div className="text-xs font-semibold text-text-primary">{rule.title}</div>
                <p className="text-xs text-text-secondary leading-relaxed">{rule.content}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddRule} className="space-y-2.5 pt-1">
            <div className="text-xs font-semibold text-text-primary">
              {t(language, 'Adicionar regra permanente', 'Add permanent rule')}
            </div>
            <input
              value={ruleTitle}
              onChange={(e) => setRuleTitle(e.target.value)}
              placeholder={t(language, 'Título da regra', 'Rule title')}
              className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
            />
            <textarea
              rows={2}
              value={ruleContent}
              onChange={(e) => setRuleContent(e.target.value)}
              placeholder={t(language, 'Restrição ou diretriz arquitetural obrigatória...', 'Mandatory architectural constraint or policy...')}
              className="w-full p-2.5 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer transition-colors"
            >
              {t(language, 'Salvar regra', 'Save rule')}
            </button>
          </form>
        </section>

        {/* Documentation Import (README.md, AGENTS.md) */}
        <section className="lg:col-span-6 nexus-card rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl nexus-icon-box flex items-center justify-center shrink-0 text-accent-light">
              <FileText className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-text-primary">
                {t(language, 'Documentos de contexto (README.md / AGENTS.md)', 'Context documents (README.md / AGENTS.md)')}
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                {t(language, 'Permissões do projeto:', 'Project permissions:')}{' '}
                {activeProject.permissions.map((p) => PERMISSION_LABELS[language][p]).join(' · ')}
              </p>
            </div>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {activeProject.documents.map((doc) => (
              <details key={doc.id} className="rounded-xl bg-bg-primary border border-border-subtle">
                <summary className="px-3.5 py-2.5 text-xs font-mono text-text-primary cursor-pointer flex items-center justify-between">
                  <span>{doc.filename}</span>
                  <span className="text-text-secondary">{doc.kind}</span>
                </summary>
                <pre className="p-3.5 border-t border-border-subtle text-xs font-mono text-text-secondary whitespace-pre-wrap">
                  {doc.content}
                </pre>
              </details>
            ))}
          </div>

          <form onSubmit={handleImportDoc} className="pt-3 border-t border-border-subtle space-y-2.5">
            <div className="text-xs font-semibold text-text-primary">
              {t(language, 'Importar README.md, AGENTS.md ou especificação técnica', 'Import README.md, AGENTS.md or technical spec')}
            </div>
            <input
              value={docFilename}
              onChange={(e) => setDocFilename(e.target.value)}
              placeholder="README.md / AGENTS.md"
              className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
            <textarea
              rows={3}
              value={docContent}
              onChange={(e) => setDocContent(e.target.value)}
              placeholder={t(language, 'Cole o conteúdo Markdown do documento...', 'Paste Markdown document content...')}
              className="w-full p-2.5 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer transition-colors"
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
            className="w-full max-w-md rounded-2xl nexus-card p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl nexus-icon-box flex items-center justify-center text-accent-light">
                  <FolderGit2 className="w-4 h-4" />
                </span>
                <h2 id="new-proj-title" className="text-base font-semibold text-text-primary">
                  {t(language, 'Criar novo projeto', 'Create new project')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label={t(language, 'Fechar', 'Close')}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="proj-name" className="text-xs text-text-secondary">{t(language, 'Nome do projeto', 'Project name')} *</label>
                <input
                  id="proj-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Engenharia de Desempenho"
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-desc" className="text-xs text-text-secondary">{t(language, 'Descrição', 'Description')}</label>
                <textarea
                  id="proj-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full p-2.5 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-dir" className="text-xs text-text-secondary">{t(language, 'Diretório local (Windows 11)', 'Local directory (Windows 11)')}</label>
                <input
                  id="proj-dir"
                  value={localDirectory}
                  onChange={(e) => setLocalDirectory(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="proj-git" className="text-xs text-text-secondary">{t(language, 'Repositório Git', 'Git repository')}</label>
                <input
                  id="proj-git"
                  value={gitRepository}
                  onChange={(e) => setGitRepository(e.target.value)}
                  placeholder="https://github.com/org/repo"
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="h-9 px-4 rounded-xl border border-border-subtle text-xs text-text-secondary cursor-pointer"
              >
                {t(language, 'Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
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
