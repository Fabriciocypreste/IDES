import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { KanbanTask, TaskColumn } from '../../types/nexus';
import { useNexus } from '../../stores/useNexusStore';
import { TASK_COLUMN_LABELS, t } from '../../utils/i18n';

const COLUMNS: TaskColumn[] = [
  'pending',
  'planning',
  'in_progress',
  'in_review',
  'testing',
  'awaiting_approval',
  'done',
  'blocked',
];

export function TasksKanbanPage() {
  const { state, activeProject, language, createTask, updateTask, deleteTask } = useNexus();
  const [showModal, setShowModal] = useState(false);
  const [onlyActiveCols, setOnlyActiveCols] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [column, setColumn] = useState<TaskColumn>('pending');
  const [assigneeAgentId, setAssigneeAgentId] = useState<string>('agent-codex');
  const [priority, setPriority] = useState<KanbanTask['priority']>('medium');

  if (!state || !activeProject) return null;

  const projectTasks = state.tasks.filter((task) => task.projectId === activeProject.id);
  const visibleColumns = onlyActiveCols
    ? COLUMNS.filter((c) => projectTasks.some((task) => task.column === c))
    : COLUMNS;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await createTask({
      projectId: activeProject.id,
      title: title.trim(),
      description: description.trim(),
      column,
      assigneeAgentId: assigneeAgentId || null,
      participantAgentIds: assigneeAgentId ? [assigneeAgentId] : [],
      priority,
      progress: column === 'done' ? 100 : column === 'pending' ? 0 : 25,
    });
    setTitle('');
    setDescription('');
    setShowModal(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="shrink-0 p-6 pb-4 border-b border-border-subtle flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Quadro Kanban de Tarefas', 'Task Kanban Board')} · {activeProject.name}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Acompanhe responsabilidades, participantes, evidências, arquivos modificados e progresso em 8 estágios.',
              'Track assignees, participants, evidence, modified files, and progress across 8 stages.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-bg-secondary border border-border-subtle">
            <button
              type="button"
              onClick={() => setOnlyActiveCols(false)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                !onlyActiveCols ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t(language, 'Todas (8)', 'All (8)')}
            </button>
            <button
              type="button"
              onClick={() => setOnlyActiveCols(true)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                onlyActiveCols ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t(language, 'Com tarefas', 'With tasks')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t(language, 'Nova tarefa', 'New task')}</span>
          </button>
        </div>
      </div>

      {/* Horizontal 8-Column Kanban Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-5">
        <div className="h-full flex gap-3.5 min-w-max">
          {visibleColumns.map((col) => {
            const colTasks = projectTasks.filter((task) => task.column === col);
            return (
              <section
                key={col}
                aria-label={TASK_COLUMN_LABELS[language][col]}
                className="w-64 shrink-0 flex flex-col rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden"
              >
                <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-text-primary">{TASK_COLUMN_LABELS[language][col]}</h2>
                  <span className="text-xs font-mono tabular-nums text-text-secondary">{colTasks.length}</span>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {colTasks.length === 0 ? (
                    <div className="py-6 text-center text-[11px] text-text-secondary">
                      {t(language, 'Sem tarefas nesta etapa', 'No tasks in this stage')}
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const assignee = state.agents.find((a) => a.id === task.assigneeAgentId);
                      return (
                        <article
                          key={task.id}
                          className="p-3 rounded-lg bg-bg-primary border border-border-subtle space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-xs font-semibold text-text-primary leading-snug">{task.title}</h3>
                            <button
                              type="button"
                              onClick={() => void deleteTask(task.id)}
                              aria-label={`${t(language, 'Excluir tarefa', 'Delete task')} ${task.title}`}
                              className="text-text-secondary hover:text-status-error shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {task.description && (
                            <p className="text-[11px] text-text-secondary leading-relaxed">{task.description}</p>
                          )}

                          <div className="text-[11px] text-text-secondary space-y-0.5">
                            <div>
                              <span className="text-text-primary">{assignee?.name ?? t(language, 'Sem responsável', 'Unassigned')}</span>
                              {' · '}
                              <span className="font-mono tabular-nums">{task.progress}%</span>
                              {' · '}
                              <span>{task.priority}</span>
                            </div>
                            {task.modifiedFiles.length > 0 && (
                              <div className="font-mono truncate">{task.modifiedFiles.join(', ')}</div>
                            )}
                            {task.evidence.length > 0 && (
                              <div className="truncate">{task.evidence[0]}</div>
                            )}
                          </div>

                          {/* Column Move Selector */}
                          <div className="pt-1.5 border-t border-border-subtle">
                            <label htmlFor={`move-${task.id}`} className="sr-only">
                              {t(language, 'Mover etapa de', 'Move stage for')} {task.title}
                            </label>
                            <select
                              id={`move-${task.id}`}
                              value={task.column}
                              onChange={(e) => {
                                const nextCol = e.target.value as TaskColumn;
                                void updateTask(task.id, {
                                  column: nextCol,
                                  progress: nextCol === 'done' ? 100 : task.progress,
                                });
                              }}
                              className="w-full h-7 px-2 rounded bg-bg-secondary border border-border-subtle text-[11px] text-text-primary"
                            >
                              {COLUMNS.map((c) => (
                                <option key={c} value={c}>
                                  {TASK_COLUMN_LABELS[language][c]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Create Task Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-task-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-task-title" className="text-base font-semibold text-text-primary">
                {t(language, 'Atribuir nova tarefa', 'Assign new task')}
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
                <label htmlFor="task-title" className="text-xs text-text-secondary">{t(language, 'Título', 'Title')} *</label>
                <input
                  id="task-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div>
                <label htmlFor="task-desc" className="text-xs text-text-secondary">{t(language, 'Descrição', 'Description')}</label>
                <textarea
                  id="task-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full p-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="task-col" className="text-xs text-text-secondary">{t(language, 'Coluna', 'Column')}</label>
                  <select
                    id="task-col"
                    value={column}
                    onChange={(e) => setColumn(e.target.value as TaskColumn)}
                    className="mt-1 w-full h-9 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c} value={c}>
                        {TASK_COLUMN_LABELS[language][c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="task-priority" className="text-xs text-text-secondary">{t(language, 'Prioridade', 'Priority')}</label>
                  <select
                    id="task-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as KanbanTask['priority'])}
                    className="mt-1 w-full h-9 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="task-agent" className="text-xs text-text-secondary">{t(language, 'Agente responsável', 'Assignee agent')}</label>
                <select
                  id="task-agent"
                  value={assigneeAgentId}
                  onChange={(e) => setAssigneeAgentId(e.target.value)}
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                >
                  <option value="">{t(language, 'Sem atribuição', 'Unassigned')}</option>
                  {state.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.specialty})
                    </option>
                  ))}
                </select>
              </div>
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
                {t(language, 'Criar tarefa', 'Create task')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
