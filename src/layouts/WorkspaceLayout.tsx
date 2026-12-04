import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  CheckCircle2,
  FolderGit2,
  FileCode2,
  FileText,
  Kanban,
  LayoutDashboard,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  Settings,
  ShieldAlert,
  Sun,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { NavSection } from '../types/nexus';
import { useNexus } from '../stores/useNexusStore';
import { NAV_LABELS, t } from '../utils/i18n';
import { AgentAvatar, StatusText } from '../components/AgentAvatar';

const NAV_ITEMS: Array<{ id: NavSection; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'chat', icon: MessageSquare },
  { id: 'projects', icon: FolderGit2 },
  { id: 'agents', icon: Bot },
  { id: 'connections', icon: Plug },
  { id: 'tasks', icon: Kanban },
  { id: 'memory', icon: Brain },
  { id: 'files', icon: FileCode2 },
  { id: 'terminals', icon: Terminal },
  { id: 'reports', icon: FileText },
  { id: 'settings', icon: Settings },
];

export function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const {
    state,
    activeNav,
    setActiveNav,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    activeConversation,
    language,
    theme,
    setLanguage,
    setTheme,
    decideApproval,
    toast,
  } = useNexus();

  const [leftOpen, setLeftOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 900 : true));
  const [rightOpen, setRightOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1280 : true));

  if (!state) return null;

  const projectAgents = activeConversation
    ? state.agents.filter((a) => activeConversation.participantIds.includes(a.id))
    : state.agents.filter((a) => activeProject?.availableAgentIds.includes(a.id));

  const pendingApprovals = state.approvals.filter(
    (a) => a.status === 'pending' && (!activeProject || a.projectId === activeProject.id)
  );
  const activeTasks = state.tasks.filter(
    (task) =>
      (!activeProject || task.projectId === activeProject.id) &&
      task.column !== 'done'
  );
  const projectMemory = state.memory.filter((m) => !activeProject || m.projectId === activeProject.id);
  const recentAudit = state.auditLogs
    .filter((l) => !activeProject || !l.projectId || l.projectId === activeProject.id)
    .slice(0, 6);

  const totalDemoTokens = projectAgents.reduce((sum, a) => sum + a.usage.estimatedTokens, 0);

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-bg-primary text-text-primary">
      {/* Top Bar — 3 clean zones */}
      <header className="h-14 shrink-0 border-b border-border-subtle bg-bg-secondary/90 backdrop-blur-md px-4 flex items-center justify-between gap-6 z-20">
        {/* Zone 1: Brand & Sidebar toggle */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
            aria-label={leftOpen ? t(language, 'Recolher menu lateral', 'Collapse left sidebar') : t(language, 'Expandir menu lateral', 'Expand left sidebar')}
          >
            {leftOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <span className="text-[15px] font-semibold tracking-tight text-text-primary whitespace-nowrap shrink-0">
            Cypreste AI Nexus
          </span>
        </div>

        {/* Zone 2: Active workspace selector */}
        <div className="flex items-center gap-4 min-w-0">
          <label htmlFor="workspace-project-select" className="sr-only">
            {t(language, 'Projeto ativo', 'Active project')}
          </label>
          <select
            id="workspace-project-select"
            value={activeProjectId}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/50 max-w-[220px]"
          >
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span className="hidden lg:inline text-xs text-text-secondary whitespace-nowrap">
            {t(language, 'Modo Web Demo · Adaptadores simulados sinalizados', 'Web Demo Mode · Simulated adapters labeled')}
          </span>
        </div>

        {/* Zone 3: Primary Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}
            className="h-9 px-3 rounded-lg border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-surface transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={t(language, 'Alternar idioma', 'Switch language')}
          >
            {language === 'pt-BR' ? 'PT-BR' : 'EN-US'}
          </button>
          <button
            type="button"
            onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="h-9 w-9 rounded-lg border border-border-subtle flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface transition-colors shrink-0 cursor-pointer"
            aria-label={theme === 'dark' ? t(language, 'Ativar modo claro', 'Switch to light mode') : t(language, 'Ativar modo escuro', 'Switch to dark mode')}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="h-9 w-9 rounded-lg border border-border-subtle flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface transition-colors shrink-0 cursor-pointer"
            aria-label={rightOpen ? t(language, 'Recolher painel direito', 'Collapse right panel') : t(language, 'Expandir painel direito', 'Expand right panel')}
          >
            {rightOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* 3-Column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Navigation Sidebar */}
        {leftOpen && (
          <aside
            aria-label={t(language, 'Navegação principal', 'Primary navigation')}
            className="w-56 shrink-0 border-r border-border-subtle bg-bg-secondary flex flex-col overflow-y-auto z-30 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl"
          >
            <nav className="p-3 space-y-0.5 flex-1">
              {NAV_ITEMS.map(({ id, icon: Icon }) => {
                const isActive = activeNav === id;
                const badgeCount =
                  id === 'tasks'
                    ? activeTasks.length
                    : id === 'connections'
                      ? state.agents.length
                      : null;

                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveNav(id);
                      if (window.innerWidth < 768) setLeftOpen(false);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-surface text-text-primary font-medium'
                        : 'text-text-secondary hover:text-text-primary hover:bg-surface/50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-accent-light' : 'text-text-secondary'}`} />
                      <span className="truncate">{NAV_LABELS[language][id]}</span>
                    </span>
                    {badgeCount !== null && (
                      <span className="text-xs font-mono tabular-nums text-text-secondary">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-border-subtle text-xs text-text-secondary space-y-1">
              <div className="font-medium text-text-primary">Many intelligences.</div>
              <div>One mission.</div>
            </div>
          </aside>
        )}

        {/* Center Main Content Area */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-bg-primary">
          {children}
        </main>

        {/* Right Context Panel (inline on xl+, slide-over drawer on < xl so toggle button always works) */}
        {rightOpen && (
          <aside
            aria-label={t(language, 'Painel de contexto e orquestração', 'Orchestration and context panel')}
            className="flex w-80 shrink-0 border-l border-border-subtle bg-bg-secondary flex-col overflow-y-auto divide-y divide-border-subtle z-30 max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:shadow-2xl"
          >
            {/* Pending Human Approvals */}
            <section className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-text-primary flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-status-warning" />
                  <span>{t(language, 'Aprovações pendentes', 'Pending approvals')}</span>
                </h2>
                <span className="text-xs font-mono tabular-nums text-text-secondary">{pendingApprovals.length}</span>
              </div>
              {pendingApprovals.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  {t(language, 'Nenhuma operação aguardando autorização humana.', 'No operations awaiting human authorization.')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingApprovals.map((item) => (
                    <div key={item.id} className="p-3 rounded-lg bg-surface border border-border-subtle space-y-2">
                      <div className="text-xs font-medium text-text-primary">{item.title}</div>
                      <div className="text-[11px] text-text-secondary leading-relaxed">
                        {item.requestedByAgentName} · {item.actionType}
                      </div>
                      <p className="text-xs text-text-secondary">{item.description}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void decideApproval(item.id, 'approved')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md bg-accent text-white text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t(language, 'Aprovar', 'Approve')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideApproval(item.id, 'rejected')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-border-subtle text-text-secondary hover:text-status-error hover:border-status-error/50 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{t(language, 'Rejeitar', 'Reject')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Participating Agents & Individual Status */}
            <section className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-text-primary">
                  {t(language, 'Agentes participantes', 'Participating agents')}
                </h2>
                <span className="text-xs font-mono tabular-nums text-text-secondary">{projectAgents.length}</span>
              </div>
              {projectAgents.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  {t(language, 'Selecione agentes para participar da conversa.', 'Select agents to participate in the conversation.')}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {projectAgents.map((agent) => (
                    <li key={agent.id} className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AgentAvatar code={agent.logoCode} color={agent.accentColor} size="sm" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-text-primary truncate">{agent.name}</div>
                          <div className="text-[11px] text-text-secondary truncate font-mono">{agent.model}</div>
                        </div>
                      </div>
                      <StatusText status={agent.status} language={language} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Message Queue (independent per conversation) */}
            <section className="p-4 space-y-2.5">
              {(() => {
                const roomQueue = activeConversation
                  ? state.queue.filter((q) => q.conversationId === activeConversation.id)
                  : state.queue;
                const otherRunningRooms = new Set(
                  state.queue
                    .filter((q) => q.conversationId !== activeConversation?.id && (q.status === 'running' || q.status === 'queued'))
                    .map((q) => q.conversationId)
                ).size;
                return (
                  <>
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold text-text-primary">
                        {t(language, 'Fila da sala ativa', 'Active room queue')}
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-text-secondary">{roomQueue.length}</span>
                    </div>
                    {activeConversation?.pausedForApprovalId && (
                      <div className="text-[11px] text-status-warning font-medium">
                        {t(
                          language,
                          'Execução pausada em checkpoint aguardando aprovação humana.',
                          'Execution paused at checkpoint awaiting human approval.'
                        )}
                      </div>
                    )}
                    {roomQueue.length === 0 ? (
                      <p className="text-xs text-text-secondary">
                        {t(language, 'Fila ociosa. Pronta para orquestrar.', 'Queue idle. Ready to orchestrate.')}
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {roomQueue.map((q) => (
                          <li key={q.id} className="flex items-center justify-between text-xs py-1">
                            <span className="text-text-primary truncate">{q.agentName} · {q.taskLabel}</span>
                            <span
                              className={`font-mono text-[11px] ml-2 shrink-0 ${
                                q.status === 'paused'
                                  ? 'text-status-warning'
                                  : q.status === 'running'
                                    ? 'text-accent-light'
                                    : q.status === 'error'
                                      ? 'text-status-error'
                                      : 'text-text-secondary'
                              }`}
                            >
                              {q.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {otherRunningRooms > 0 && (
                      <p className="text-[11px] text-text-secondary">
                        {t(
                          language,
                          `+${otherRunningRooms} outra(s) sala(s) em execução simultânea com fila isolada.`,
                          `+${otherRunningRooms} other room(s) running concurrently with isolated queues.`
                        )}
                      </p>
                    )}
                  </>
                );
              })()}
            </section>

            {/* Active Tasks & Shared Context */}
            <section className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-text-primary">
                  {t(language, 'Contexto compartilhado', 'Shared context')}
                </h2>
                <span className="text-xs font-mono tabular-nums text-text-secondary">
                  {(activeProject?.permanentRules.length ?? 0) + projectMemory.length}
                </span>
              </div>
              <div className="space-y-1.5 text-xs text-text-secondary">
                {activeProject?.permanentRules.slice(0, 2).map((rule) => (
                  <div key={rule.id} className="truncate">
                    <span className="text-text-primary font-medium">{t(language, 'Regra:', 'Rule:')}</span> {rule.title}
                  </div>
                ))}
                {projectMemory.slice(0, 2).map((mem) => (
                  <div key={mem.id} className="truncate">
                    <span className="text-accent-light">{t(language, 'Memória:', 'Memory:')}</span> {mem.title}
                  </div>
                ))}
              </div>
            </section>

            {/* Consumption & Recent Activity */}
            <section className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-text-secondary" />
                  <span>{t(language, 'Consumo & Atividade', 'Usage & Activity')}</span>
                </h2>
              </div>
              <div className="text-xs text-text-secondary flex items-center justify-between">
                <span>{t(language, 'Tokens estimados (demo)', 'Estimated tokens (demo)')}</span>
                <span className="font-mono tabular-nums text-text-primary">
                  {totalDemoTokens.toLocaleString()} / {state.settings.tokenBudgetPerSession.toLocaleString()}
                </span>
              </div>
              <ul className="space-y-2 pt-1">
                {recentAudit.slice(0, 4).map((log) => (
                  <li key={log.id} className="text-[11px] leading-snug text-text-secondary">
                    <span className="text-text-primary font-medium">{log.actor}</span> · {log.details}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        )}
      </div>

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg bg-surface border border-border-subtle text-xs font-medium text-text-primary shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
