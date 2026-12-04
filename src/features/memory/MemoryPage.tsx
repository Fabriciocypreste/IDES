import React, { useState } from 'react';
import { Lock, Plus, Trash2, X } from 'lucide-react';
import type { MemoryCategory } from '../../types/nexus';
import { useNexus } from '../../stores/useNexusStore';
import { MEMORY_CATEGORY_LABELS, t } from '../../utils/i18n';

const CATEGORIES: MemoryCategory[] = [
  'technical_decision',
  'constraint',
  'architecture',
  'test_result',
  'approved_solution',
  'identified_issue',
  'pending_task',
  'change_history',
  'document',
  'report',
  'preference',
];

export function MemoryPage() {
  const { state, activeProject, language, createMemory, deleteMemory } = useNexus();
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MemoryCategory>('ALL');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('technical_decision');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [protectedRule, setProtectedRule] = useState(false);

  if (!state || !activeProject) return null;

  const projectMemory = state.memory.filter((m) => m.projectId === activeProject.id);
  const filtered = projectMemory.filter((m) => {
    if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await createMemory({
      projectId: activeProject.id,
      title: title.trim(),
      category,
      summary: summary.trim() || title.trim(),
      content: content.trim() || summary.trim(),
      sourceRef: sourceRef.trim() || 'Workspace Manual',
      protectedRule,
    });
    setTitle('');
    setSummary('');
    setContent('');
    setSourceRef('');
    setProtectedRule(false);
    setShowModal(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-border-subtle">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Memória Compartilhada', 'Shared Memory')} · {activeProject.name}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Conhecimento estruturado e isolado por projeto. Agentes consultam resumos e referências sem carregar todo o histórico em cada turno.',
              'Structured knowledge isolated per project. Agents query relevant summaries and references without loading full transcripts on every turn.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t(language, 'Nova entrada', 'New entry')}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          aria-label={t(language, 'Filtrar categoria de memória', 'Filter memory category')}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | MemoryCategory)}
          className="h-9 px-3 rounded-lg bg-bg-secondary border border-border-subtle text-xs text-text-primary"
        >
          <option value="ALL">{t(language, 'Todas as categorias', 'All categories')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {MEMORY_CATEGORY_LABELS[language][c]}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t(language, 'Buscar decisões, restrições ou relatórios...', 'Search decisions, constraints, or reports...')}
          aria-label={t(language, 'Buscar na memória', 'Search memory')}
          className="h-9 w-full sm:w-72 px-3 rounded-lg bg-bg-secondary border border-border-subtle text-xs text-text-primary"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 rounded-xl bg-bg-secondary border border-border-subtle text-center space-y-2">
          <p className="text-sm font-medium text-text-primary">
            {t(language, 'Nenhum registro encontrado neste workspace.', 'No memory records found in this workspace.')}
          </p>
          <p className="text-xs text-text-secondary">
            {t(language, 'Adicione decisões técnicas ou restrições arquiteturais para os agentes consultarem.', 'Add technical decisions or architectural constraints for participating agents to query.')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <article key={item.id} className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                    <span className="font-medium text-accent-light">
                      {MEMORY_CATEGORY_LABELS[language][item.category]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{item.sourceRef}</span>
                    {item.protectedRule && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-status-warning font-medium">
                          <Lock className="w-3 h-3" />
                          <span>{t(language, 'Regra protegida', 'Protected rule')}</span>
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="text-sm font-semibold text-text-primary mt-1">{item.title}</h2>
                </div>
                {!item.protectedRule && (
                  <button
                    type="button"
                    onClick={() => void deleteMemory(item.id)}
                    aria-label={`${t(language, 'Remover entrada', 'Remove entry')} ${item.title}`}
                    className="text-text-secondary hover:text-status-error cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <p className="text-xs text-text-primary leading-relaxed">{item.summary}</p>
              {item.content !== item.summary && (
                <p className="text-xs text-text-secondary leading-relaxed pt-1 border-t border-border-subtle">
                  {item.content}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-mem-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-mem-title" className="text-base font-semibold text-text-primary">
                {t(language, 'Adicionar conhecimento compartilhado', 'Add shared knowledge')}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label={t(language, 'Fechar', 'Close')}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="mem-title" className="text-xs text-text-secondary">{t(language, 'Título', 'Title')} *</label>
                <input
                  id="mem-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mem-cat" className="text-xs text-text-secondary">{t(language, 'Categoria', 'Category')}</label>
                  <select
                    id="mem-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                    className="mt-1 w-full h-9 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {MEMORY_CATEGORY_LABELS[language][c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="mem-src" className="text-xs text-text-secondary">{t(language, 'Referência documental', 'Source reference')}</label>
                  <input
                    id="mem-src"
                    value={sourceRef}
                    onChange={(e) => setSourceRef(e.target.value)}
                    placeholder="ARCHITECTURE.md"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="mem-sum" className="text-xs text-text-secondary">{t(language, 'Resumo conciso', 'Concise summary')}</label>
                <input
                  id="mem-sum"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="mem-body" className="text-xs text-text-secondary">{t(language, 'Detalhes', 'Details')}</label>
                <textarea
                  id="mem-body"
                  rows={3}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="mt-1 w-full p-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={protectedRule}
                  onChange={(e) => setProtectedRule(e.target.checked)}
                  className="accent-accent"
                />
                <span>{t(language, 'Proteger contra alteração por agentes sem autorização', 'Protect from unauthorized agent mutation')}</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="h-9 px-4 rounded-lg border border-border-subtle text-xs text-text-secondary cursor-pointer"
              >
                {t(language, 'Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
              >
                {t(language, 'Salvar na memória', 'Save to memory')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
