import React, { useState } from 'react';
import {
  Activity,
  BookMarked,
  Bot,
  Brain,
  CheckCircle2,
  FolderGit2,
  FileCode2,
  FileText,
  Kanban,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
  Terminal,
  Users,
  XCircle,
} from 'lucide-react';
import type { NavSection } from '../types/nexus';
import { useNexus } from '../stores/useNexusStore';
import { NAV_LABELS, t } from '../utils/i18n';
import { AgentAvatar, StatusText } from '../components/AgentAvatar';
import { NexusBrandMark } from '../components/NexusIcons';

interface NavGroup {
  id: string;
  labelPt: string;
  labelEn: string;
  items: Array<{ id: NavSection; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'core',
    labelPt: 'Operação',
    labelEn: 'Workspace',
    items: [
      { id: 'dashboard', icon: LayoutDashboard },
      { id: 'chat', icon: MessageSquare },
      { id: 'tasks', icon: Kanban },
    ],
  },
  {
    id: 'platform',
    labelPt: 'Orquestração',
    labelEn: 'Orchestration',
    items: [
      { id: 'agents', icon: Bot },
      { id: 'connections', icon: Plug },
      { id: 'projects', icon: FolderGit2 },
      { id: 'memory', icon: Brain },
    ],
  },
  {
    id: 'engineering',
    labelPt: 'Engenharia',
    labelEn: 'Engineering',
    items: [
      { id: 'files', icon: FileCode2 },
      { id: 'terminals', icon: Terminal },
      { id: 'reports', icon: FileText },
      { id: 'settings', icon: Settings },
    ],
  },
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
    retryPersistence,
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
    (task) => (!activeProject || task.projectId === activeProject.id) && task.column !== 'done'
  );
  const projectMemory = state.memory.filter((m) => !activeProject || m.projectId === activeProject.id);
  const recentAudit = state.auditLogs
    .filter((l) => !activeProject || !l.projectId || l.projectId === activeProject.id)
    .slice(0, 6);

  const totalDemoTokens = projectAgents.reduce((sum, a) => sum + a.usage.estimatedTokens, 0);

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-bg-primary text-text-primary">
      {/* Top Bar — clean 3-zone executive shell */}
      <header className="h-14 shrink-0 border-b border-border-subtle nexus-glass px-4 flex items-center justify-between gap-6 z-20">
        {/* Zone 1: Brand & Sidebar toggle */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setLeftOpen((v) => !v)}
            className="h-9 w-9 rounded-xl flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer shrink-0"
            aria-label={leftOpen ? t(language, 'Recolher menu lateral', 'Collapse left sidebar') : t(language, 'Expandir menu lateral', 'Expand left sidebar')}
          >
            {leftOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <NexusBrandMark className="w-7 h-7" />
          <span className="text-[15px] font-semibold tracking-tight text-text-primary whitespace-nowrap shrink-0">
            Cypreste AI Nexus
          </span>
        </div>

        {/* Zone 2: Active workspace selector */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex items-center">
            <FolderGit2 className="w-3.5 h-3.5 text-accent-light absolute left-3 pointer-events-none" />
            <label htmlFor="workspace-project-select" className="sr-only">
              {t(language, 'Projeto ativo', 'Active project')}
            </label>
            <select
              id="workspace-project-select"
              value={activeProjectId}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="h-9 pl-8 pr-3 rounded-xl bg-bg-secondary border border-border-subtle hover:border-border-strong text-xs font-medium text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40 max-w-[220px] transition-colors cursor-pointer"
            >
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <span className="hidden lg:inline text-xs text-text-secondary whitespace-nowrap">
            {t(language, 'Modo Web Demo · Adaptadores simulados sinalizados', 'Web Demo Mode · Simulated adapters labeled')}
          </span>
        </div>

        {/* Zone 3: Primary Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}
            className="h-9 px-3 rounded-xl border border-border-subtle bg-bg-secondary text-xs font-medium text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={t(language, 'Alternar idioma', 'Switch language')}
          >
            {language === 'pt-BR' ? 'PT-BR' : 'EN-US'}
          </button>
          <button
            type="button"
            onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="h-9 w-9 rounded-xl border border-border-subtle bg-bg-secondary flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors shrink-0 cursor-pointer"
            aria-label={theme === 'dark' ? t(language, 'Ativar modo claro', 'Switch to light mode') : t(language, 'Ativar modo escuro', 'Switch to dark mode')}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="h-9 w-9 rounded-xl border border-border-subtle bg-bg-secondary flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors shrink-0 cursor-pointer"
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
            className="w-60 shrink-0 border-r border-border-subtle bg-bg-secondary flex flex-col overflow-y-auto z-30 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl"
          >
            <nav className="p-3 space-y-5 flex-1">
              {NAV_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <div className="px-3 pb-1 text-[11px] font-medium text-text-secondary/80">
                    {language === 'pt-BR' ? group.labelPt : group.labelEn}
                  </div>
                  {group.items.map(({ id, icon: Icon }) => {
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
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all duration-150 cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'bg-surface text-text-primary font-semibold border border-border-strong/60 shadow-xs'
                            : 'text-text-secondary hover:text-text-primary hover:bg-surface/60 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                              isActive ? 'nexus-icon-box text-accent-light' : 'text-text-secondary'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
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
                </div>
              ))}
            </nav>

            <div className="p-4 border-t border-border-subtle text-xs text-text-secondary space-y-0.5">
              <div className="font-semibold text-text-primary">Many intelligences.</div>
              <div>One mission.</div>
            </div>
          </aside>
        )}

        {/* Center Main Content Area */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-bg-primary">
          {state.persistenceHealth && state.persistenceHealth.status !== 'healthy' && (
            <div
              role="alert"
              className="shrink-0 px-5 py-2.5 border-b border-status-warning/40 bg-status-warning/10 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2 text-text-primary min-w-0">
                <ShieldAlert className="w-4 h-4 text-status-warning shrink-0" />
                <span className="truncate">
                  {state.persistenceHealth.status === 'retrying'
                    ? t(
                        language,
                        `Persistência em nova tentativa automática (${state.persistenceHealth.consecutiveFailures}/${state.persistenceHealth.maxRetries}): ${state.persistenceHealth.lastError ?? 'erro temporário de gravação'}`,
                        `Persistence retrying automatically (${state.persistenceHealth.consecutiveFailures}/${state.persistenceHealth.maxRetries}): ${state.persistenceHealth.lastError ?? 'temporary write error'}`
                      )
                    : t(
                        language,
                        `Falha ao salvar estado em disco: ${state.persistenceHealth.lastError ?? 'verifique permissões de gravação.'}`,
                        `Failed to persist workspace state: ${state.persistenceHealth.lastError ?? 'check write permissions.'}`
                      )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void retryPersistence()}
                className="h-7 px-3 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t(language, 'Tentar salvar novamente', 'Retry save')}</span>
              </button>
            </div>
          )}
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
                  <span className="w-6 h-6 rounded-lg bg-status-warning/15 border border-status-warning/25 flex items-center justify-center text-status-warning">
                    <ShieldAlert className="w-3.5 h-3.5" />
                  </span>
                  <span>{t(language, 'Aprovações pendentes', 'Pending approvals')}</span>
                </h2>
                <span className="text-xs font-mono tabular-nums text-text-secondary">{pendingApprovals.length}</span>
              </div>
              {pendingApprovals.length === 0 ? (
                <p className="text-xs text-text-secondary leading-relaxed">
                  {t(language, 'Nenhuma operação aguardando autorização humana.', 'No operations awaiting human authorization.')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingApprovals.map((item) => (
                    <div key={item.id} className="p-3.5 rounded-xl bg-surface/90 border border-border-strong/70 space-y-2.5">
                      <div className="text-xs font-semibold text-text-primary leading-snug">{item.title}</div>
                      <div className="text-[11px] font-mono text-text-secondary leading-relaxed">
                        {item.requestedByAgentName} · {item.actionType}
                      </div>
                      <p className="text-xs text-text-secondary leading-relaxed">{item.description}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void decideApproval(item.id, 'approved')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t(language, 'Aprovar', 'Approve')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideApproval(item.id, 'rejected')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-border-subtle bg-bg-secondary text-text-secondary hover:text-status-error hover:border-status-error/50 text-xs font-medium transition-colors cursor-pointer"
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
                <h2 className="text-xs font-semibold text-text-primary flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg nexus-icon-box flex items-center justify-center text-accent-light">
                    <Users className="w-3.5 h-3.5" />
                  </span>
                  <span>{t(language, 'Agentes participantes', 'Participating agents')}</span>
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
                      <h2 className="text-xs font-semibold text-text-primary flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-surface border border-border-subtle flex items-center justify-center text-text-secondary">
                          <ListChecks className="w-3.5 h-3.5" />
                        </span>
                        <span>{t(language, 'Fila da sala ativa', 'Active room queue')}</span>
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-text-secondary">{roomQueue.length}</span>
                    </div>
                    {activeConversation?.pausedForApprovalId && (
                      <div className="text-[11px] text-status-warning font-medium leading-snug">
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

            {/* Shared Context */}
            <section className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-text-primary flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-surface border border-border-subtle flex items-center justify-center text-text-secondary">
                    <BookMarked className="w-3.5 h-3.5" />
                  </span>
                  <span>{t(language, 'Contexto compartilhado', 'Shared context')}</span>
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
                <h2 className="text-xs font-semibold text-text-primary flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-surface border border-border-subtle flex items-center justify-center text-text-secondary">
                    <Activity className="w-3.5 h-3.5" />
                  </span>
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
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-surface border border-border-strong text-xs font-medium text-text-primary shadow-xl whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
