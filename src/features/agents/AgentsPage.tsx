import { useState } from 'react';
import { Bot, Cpu, MessageSquarePlus, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import type { IntegrationType } from '../../types/nexus';
import { useNexus } from '../../stores/useNexusStore';
import { PERMISSION_LABELS, t } from '../../utils/i18n';
import { AgentAvatar, StatusText } from '../../components/AgentAvatar';
import { IntegrationIcon } from '../../components/NexusIcons';

const TYPE_FILTERS: Array<'ALL' | IntegrationType> = ['ALL', 'CLI', 'API', 'Extension', 'MCP', 'SDK', 'Custom'];

export function AgentsPage() {
  const { state, activeProject, language, createConversation, setActiveNav } = useNexus();
  const [selectedIds, setSelectedIds] = useState<string[]>(['agent-codex', 'agent-deepseek', 'agent-qwen']);
  const [typeFilter, setTypeFilter] = useState<'ALL' | IntegrationType>('ALL');

  if (!state || !activeProject) return null;

  const filtered = state.agents.filter((a) => typeFilter === 'ALL' || a.integrationType === typeFilter);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const launchRoomWithSelected = async () => {
    if (selectedIds.length === 0) return;
    await createConversation({
      projectId: activeProject.id,
      title: `${t(language, 'Sessão colaborativa', 'Collaborative session')} (${selectedIds.length})`,
      mode: selectedIds.length >= 2 ? 'team' : 'conversation',
      participantIds: selectedIds,
      leaderAgentId: selectedIds[0],
      maxRounds: state.settings.maxRounds,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-border-subtle">
        <div className="flex items-start gap-3.5">
          <span className="w-10 h-10 rounded-xl nexus-icon-box flex items-center justify-center text-accent-light shrink-0 mt-0.5">
            <Bot className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-text-primary">
              {t(language, 'Catálogo de Agentes e IDEs', 'Agents & IDEs Catalog')}
            </h1>
            <p className="text-xs text-text-secondary mt-1 max-w-2xl">
              {t(
                language,
                'Selecione um grupo de agentes para iniciar uma nova sala de colaboração ou adicione adaptadores personalizados sem alterar o núcleo.',
                'Select a group of agents to launch a new collaboration room or add custom adapters without modifying the core.'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveNav('connections')}
            className="h-9 px-3.5 rounded-xl border border-border-subtle bg-bg-secondary text-xs font-medium text-text-primary hover:border-border-strong hover:bg-surface inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(language, 'Adicionar agente', 'Add agent')}</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => void launchRoomWithSelected()}
            className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium hover:bg-accent/90 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>
              {t(language, 'Iniciar sala com selecionados', 'Start room with selected')} ({selectedIds.length})
            </span>
          </button>
        </div>
      </div>

      {/* Type filter */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-bg-secondary border border-border-subtle">
        {TYPE_FILTERS.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => setTypeFilter(type)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              typeFilter === type ? 'bg-surface text-text-primary shadow-xs' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {type !== 'ALL' && <IntegrationIcon type={type} className="w-3.5 h-3.5 opacity-80" />}
            <span>{type === 'ALL' ? t(language, 'Todos', 'All') : type}</span>
          </button>
        ))}
      </div>

      {/* Agent Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((agent) => {
          const isSelected = selectedIds.includes(agent.id);
          return (
            <div
              key={agent.id}
              className={`nexus-card-interactive rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                isSelected ? 'border-accent/70 ring-1 ring-accent/25' : ''
              }`}
            >
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AgentAvatar code={agent.logoCode} color={agent.accentColor} size="md" />
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-text-primary truncate">{agent.name}</h2>
                      <div className="text-xs text-text-secondary flex items-center gap-1.5 mt-0.5">
                        <span className="truncate">{agent.provider}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <IntegrationIcon type={agent.integrationType} className="w-3 h-3" />
                          <span>{agent.integrationType}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                  <StatusText status={agent.status} language={language} />
                </div>

                <p className="text-xs text-text-secondary leading-relaxed">{agent.description}</p>

                <div className="text-[11px] text-text-secondary space-y-1.5 pt-2 border-t border-border-subtle">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-accent-light shrink-0" />
                    <span className="truncate">
                      <span className="text-text-primary font-medium">{t(language, 'Especialidade:', 'Specialty:')}</span>{' '}
                      {agent.specialty}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <Cpu className="w-3.5 h-3.5 text-text-secondary shrink-0" />
                    <span className="truncate">
                      <span className="text-text-primary font-medium">{t(language, 'Modelo:', 'Model:')}</span>{' '}
                      <span className="font-mono">{agent.model}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-status-success shrink-0" />
                    <span className="truncate">
                      <span className="text-text-primary font-medium">{t(language, 'Permissões:', 'Permissions:')}</span>{' '}
                      {agent.permissions.map((p) => PERMISSION_LABELS[language][p]).join(' · ')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-text-secondary">@{agent.slug}</span>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(agent.id)}
                    className="accent-accent rounded"
                  />
                  <span>{t(language, 'Incluir na sala', 'Include in room')}</span>
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
