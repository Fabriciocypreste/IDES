import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { useNexus } from '../stores/useNexusStore';
import { MODE_LABELS, TASK_COLUMN_LABELS, t } from '../utils/i18n';
import { AgentAvatar, StatusText } from '../components/AgentAvatar';

export function DashboardPage() {
  const {
    state,
    language,
    setActiveNav,
    setActiveProjectId,
    setActiveConversationId,
    decideApproval,
  } = useNexus();

  if (!state) return null;

  const realConnectedCount = state.agents.filter((a) => a.status === 'connected').length;
  const simulatedActiveCount = state.agents.filter((a) => a.status === 'simulation' && a.enabled).length;
  const activeTasks = state.tasks.filter((task) => task.column !== 'done');
  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');
  const errorConnections = state.agents.filter((a) => a.status === 'error' || a.status === 'not_installed' || a.status === 'auth_required');

  const measuredLatencies = state.agents
    .map((a) => a.lastLatencyMs)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgLatencyMs =
    measuredLatencies.length > 0
      ? Math.round(measuredLatencies.reduce((acc, v) => acc + v, 0) / measuredLatencies.length)
      : null;

  // Usage grouped by provider (honestly marked as demo if simulated)
  const providerMap = new Map<string, { requests: number; tokens: number; isDemo: boolean }>();
  for (const agent of state.agents) {
    const prev = providerMap.get(agent.provider) ?? { requests: 0, tokens: 0, isDemo: true };
    providerMap.set(agent.provider, {
      requests: prev.requests + agent.usage.requestsCount,
      tokens: prev.tokens + agent.usage.estimatedTokens,
      isDemo: prev.isDemo && agent.usage.isDemoMetric,
    });
  }
  const providerRows = Array.from(providerMap.entries()).sort((a, b) => b[1].tokens - a[1].tokens);

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-border-subtle">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight text-text-primary">
            {t(language, 'Visão Geral do Orquestrador', 'Orchestrator Overview')}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Dados reais da sessão atual. Métricas de adaptadores simulados são explicitamente marcadas como Demonstração.',
              'Live session data only. Metrics from simulated adapters are explicitly marked as Demonstration.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveNav('chat')}
          className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-2 hover:bg-accent/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{t(language, 'Abrir Chat Colaborativo', 'Open Collaborative Chat')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Primary KPI Strip */}
      <section aria-label={t(language, 'Indicadores da sessão', 'Session indicators')} className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1">
          <div className="text-xs text-text-secondary">{t(language, 'Conexões reais / Simulação', 'Real / Simulation connections')}</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-primary">
            {realConnectedCount} <span className="text-sm font-normal text-status-warning">/ {simulatedActiveCount} sim</span>
          </div>
          <div className="text-[11px] text-text-secondary">
            {state.agents.length} {t(language, 'adaptadores cadastrados', 'registered adapters')}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1">
          <div className="text-xs text-text-secondary">{t(language, 'Projetos ativos', 'Active projects')}</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-primary">{state.projects.length}</div>
          <div className="text-[11px] text-text-secondary">
            {state.conversations.length} {t(language, 'salas independentes', 'independent rooms')}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1">
          <div className="text-xs text-text-secondary">{t(language, 'Tarefas em andamento', 'Tasks in progress')}</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-primary">{activeTasks.length}</div>
          <div className="text-[11px] text-text-secondary">
            {pendingApprovals.length} {t(language, 'aprovações pendentes', 'pending approvals')}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1">
          <div className="text-xs text-text-secondary">{t(language, 'Latência média (demo)', 'Avg latency (demo)')}</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-text-primary">
            {avgLatencyMs !== null ? `${avgLatencyMs}ms` : '—'}
          </div>
          <div className="text-[11px] text-text-secondary">
            {errorConnections.length} {t(language, 'requerem bridge ou auth', 'require bridge or auth')}
          </div>
        </div>
      </section>

      {/* Two-Column Main Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Conversations & Projects */}
        <section className="lg:col-span-7 rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text-primary">
              {t(language, 'Conversas recentes', 'Recent conversations')}
            </h2>
            <button
              type="button"
              onClick={() => setActiveNav('chat')}
              className="text-xs text-accent-light hover:underline cursor-pointer"
            >
              {t(language, 'Ver todas', 'View all')}
            </button>
          </div>
          <div className="divide-y divide-border-subtle">
            {state.conversations.map((conv) => {
              const proj = state.projects.find((p) => p.id === conv.projectId);
              const msgCount = state.messages.filter((m) => m.conversationId === conv.id).length;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    setActiveProjectId(conv.projectId);
                    setActiveConversationId(conv.id);
                    setActiveNav('chat');
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-surface/60 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-text-primary truncate">{conv.title}</div>
                    <div className="text-xs text-text-secondary mt-0.5 truncate">
                      {proj?.name} · {MODE_LABELS[language][conv.mode].name} · {conv.participantIds.length}{' '}
                      {t(language, 'participantes', 'participants')}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums text-xs text-text-secondary">
                    <div>{msgCount} msgs</div>
                    <div className="text-[11px]">R{conv.currentRound}/{conv.maxRounds}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Pending Approvals & Active Tasks */}
        <section className="lg:col-span-5 rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text-primary">
              {t(language, 'Aprovações & Tarefas prioritárias', 'Approvals & Priority tasks')}
            </h2>
            <button
              type="button"
              onClick={() => setActiveNav('tasks')}
              className="text-xs text-accent-light hover:underline cursor-pointer"
            >
              {t(language, 'Kanban', 'Kanban')}
            </button>
          </div>
          <div className="p-4 space-y-3">
            {pendingApprovals.map((item) => (
              <div key={item.id} className="p-3 rounded-lg bg-surface border border-border-subtle space-y-2">
                <div className="text-xs font-semibold text-text-primary">{item.title}</div>
                <div className="text-xs text-text-secondary">{item.requestedByAgentName} · {item.targetPath}</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void decideApproval(item.id, 'approved')}
                    className="h-7 px-3 rounded bg-accent text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t(language, 'Aprovar', 'Approve')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void decideApproval(item.id, 'rejected')}
                    className="h-7 px-3 rounded border border-border-subtle text-xs text-text-secondary hover:text-status-error inline-flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{t(language, 'Rejeitar', 'Reject')}</span>
                  </button>
                </div>
              </div>
            ))}

            <div className="divide-y divide-border-subtle">
              {activeTasks.slice(0, 4).map((task) => {
                const assignee = state.agents.find((a) => a.id === task.assigneeAgentId);
                return (
                  <div key={task.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-text-primary truncate">{task.title}</div>
                      <div className="text-[11px] text-text-secondary">
                        {TASK_COLUMN_LABELS[language][task.column]} · {assignee?.name ?? t(language, 'Não atribuída', 'Unassigned')}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-text-secondary">{task.progress}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Consumption by Provider + Connection Status Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text-primary">
              {t(language, 'Consumo por fornecedor (Demonstração)', 'Usage by provider (Demonstration)')}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-bg-primary text-text-secondary border-b border-border-subtle">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t(language, 'Fornecedor', 'Provider')}</th>
                  <th className="px-4 py-2.5 font-medium text-right">{t(language, 'Requisições', 'Requests')}</th>
                  <th className="px-4 py-2.5 font-medium text-right">{t(language, 'Tokens est.', 'Est. tokens')}</th>
                  <th className="px-4 py-2.5 font-medium text-right">{t(language, 'Origem', 'Source')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {providerRows.map(([provider, metrics]) => (
                  <tr key={provider} className="hover:bg-surface/40">
                    <td className="px-4 py-2.5 font-medium text-text-primary">{provider}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-text-secondary">{metrics.requests}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-text-primary">
                      {metrics.tokens.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right text-text-secondary">
                      {metrics.requests === 0
                        ? t(language, 'Sem uso', 'No usage')
                        : metrics.isDemo
                          ? t(language, 'Demonstração', 'Demonstration')
                          : t(language, 'Real', 'Real')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
          <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-text-primary">
              {t(language, 'Status dos adaptadores e histórico', 'Adapter status & activity')}
            </h2>
            <button
              type="button"
              onClick={() => setActiveNav('connections')}
              className="text-xs text-accent-light hover:underline cursor-pointer"
            >
              {t(language, 'Gerenciar conexões', 'Manage connections')}
            </button>
          </div>
          <div className="divide-y divide-border-subtle max-h-72 overflow-y-auto">
            {state.agents.slice(0, 7).map((agent) => (
              <div key={agent.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AgentAvatar code={agent.logoCode} color={agent.accentColor} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-text-primary truncate">{agent.name}</div>
                    <div className="text-[11px] text-text-secondary truncate">
                      {agent.provider} · {agent.integrationType} · {agent.model}
                    </div>
                  </div>
                </div>
                <StatusText status={agent.status} language={language} />
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Explicit Transparency Matrix: Real vs Simulated vs Desktop Windows 11 Planned */}
      <section
        aria-label={t(language, 'Escopo técnico da plataforma', 'Platform technical scope')}
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1.5">
          <div className="text-xs font-semibold text-status-success">
            {t(language, 'Real · Ativo nesta versão', 'Real · Active in this build')}
          </div>
          <p className="text-xs text-text-secondary leading-relaxed">
            {t(
              language,
              'Orquestrador orientado a eventos, filas independentes por sala, roteamento dinâmico entre agentes, controle de concorrência, pausa/retomada de aprovações, validação REST/WS e persistência atômica.',
              'Event-driven orchestrator, independent per-room queues, dynamic agent handoffs, concurrency control, pause/resume approvals, REST/WS schema validation, and atomic persistence.'
            )}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1.5">
          <div className="text-xs font-semibold text-status-warning">
            {t(language, 'Simulado · Web Demo', 'Simulated · Web Demo')}
          </div>
          <p className="text-xs text-text-secondary leading-relaxed">
            {t(
              language,
              'Adaptadores de demonstração no navegador (sem APIs pagas nem acesso a executáveis locais), métricas de consumo demo e validação de comandos em terminal sandbox.',
              'Browser demonstration adapters (no paid APIs or local binary access), demo usage counters, and sandboxed terminal command validation.'
            )}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-bg-secondary border border-border-subtle space-y-1.5">
          <div className="text-xs font-semibold text-accent-light">
            {t(language, 'Previsto · Desktop Windows 11', 'Planned · Windows 11 Desktop')}
          </div>
          <p className="text-xs text-text-secondary leading-relaxed">
            {t(
              language,
              'Descoberta e execução real de CLIs locais, Electron Local Agent Bridge (127.0.0.1 + token efêmero), SQLite nativo, Windows Credential Manager e Git Worktree no disco.',
              'Local CLI discovery & execution, Electron Local Agent Bridge (127.0.0.1 + ephemeral token), native SQLite, Windows Credential Manager, and on-disk Git Worktrees.'
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
