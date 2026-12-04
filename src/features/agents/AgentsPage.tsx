import { useState } from 'react';
import { MessageSquarePlus, Plus } from 'lucide-react';
import { useNexus } from '../../stores/useNexusStore';
import { PERMISSION_LABELS, t } from '../../utils/i18n';
import { AgentAvatar, StatusText } from '../../components/AgentAvatar';

export function AgentsPage() {
  const { state, activeProject, language, createConversation, setActiveNav } = useNexus();
  const [selectedIds, setSelectedIds] = useState<string[]>(['agent-codex', 'agent-deepseek', 'agent-qwen']);
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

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
    <div className="flex-1 overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-border-subtle">
        <div>
          <h1 className="text-xl font-semibold text-text-primary">
            {t(language, 'Catálogo de Agentes e IDEs', 'Agents & IDEs Catalog')}
          </h1>
          <p className="text-xs text-text-secondary mt-1">
            {t(
              language,
              'Selecione um grupo de agentes para iniciar uma nova sala de colaboração ou adicione adaptadores personalizados sem alterar o núcleo.',
              'Select a group of agents to launch a new collaboration room or add custom adapters without modifying the core.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveNav('connections')}
            className="h-9 px-3.5 rounded-lg border border-border-subtle text-xs font-medium text-text-primary hover:bg-surface inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(language, 'Adicionar agente', 'Add agent')}</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => void launchRoomWithSelected()}
            className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>
              {t(language, 'Iniciar sala com selecionados', 'Start room with selected')} ({selectedIds.length})
            </span>
          </button>
        </div>
      </div>

      {/* Type filter */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-bg-secondary border border-border-subtle">
        {['ALL', 'CLI', 'API', 'Extension', 'MCP', 'SDK', 'Custom'].map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => setTypeFilter(type)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              typeFilter === type ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {type === 'ALL' ? t(language, 'Todos', 'All') : type}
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
              className={`rounded-xl p-4 border transition-colors flex flex-col justify-between gap-3 ${
                isSelected ? 'bg-surface border-accent/60' : 'bg-bg-secondary border-border-subtle'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AgentAvatar code={agent.logoCode} color={agent.accentColor} />
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-text-primary truncate">{agent.name}</h2>
                      <div className="text-xs text-text-secondary truncate">
                        {agent.provider} · {agent.integrationType}
                      </div>
                    </div>
                  </div>
                  <StatusText status={agent.status} language={language} />
                </div>

                <p className="text-xs text-text-secondary leading-relaxed">{agent.description}</p>

                <div className="text-[11px] text-text-secondary space-y-1 pt-1">
                  <div>
                    <span className="text-text-primary font-medium">{t(language, 'Especialidade:', 'Specialty:')}</span>{' '}
                    {agent.specialty}
                  </div>
                  <div>
                    <span className="text-text-primary font-medium">{t(language, 'Modelo:', 'Model:')}</span>{' '}
                    <span className="font-mono">{agent.model}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-text-primary font-medium">{t(language, 'Permissões:', 'Permissions:')}</span>{' '}
                    {agent.permissions.map((p) => PERMISSION_LABELS[language][p]).join(' · ')}
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-border-subtle flex items-center justify-between">
                <span className="text-[11px] font-mono text-text-secondary">@{agent.slug}</span>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(agent.id)}
                    className="accent-accent"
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
