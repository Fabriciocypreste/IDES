import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { CollaborationMode } from '../../types/nexus';
import type { MessageAttachment } from '../../protocols/agentProtocol';
import { useNexus } from '../../stores/useNexusStore';
import { MODE_LABELS, t } from '../../utils/i18n';
import { AgentAvatar, StatusText } from '../../components/AgentAvatar';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';

const ALL_MODES: CollaborationMode[] = [
  'conversation',
  'team',
  'debate',
  'review',
  'battle',
  'consensus',
  'autonomous',
  'meeting',
];

const MESSAGE_TYPE_LABELS: Record<string, string> = {
  user_message: 'Mensagem',
  agent_response: 'Resposta',
  help_request: 'Pedido de ajuda',
  review_request: 'Solicitação de revisão',
  task_assignment: 'Atribuição de tarefa',
  task_result: 'Resultado de tarefa',
  critique: 'Crítica / Auditoria',
  proposal: 'Proposta',
  approval_request: 'Aprovação humana',
  approval_result: 'Decisão de aprovação',
  tool_event: 'Evento do orquestrador',
  error: 'Erro',
  final_consensus: 'Consenso final',
};

export function ChatWorkspace() {
  const {
    state,
    activeProject,
    activeConversation,
    activeConversationId,
    setActiveConversationId,
    language,
    sendMessage,
    cancelConversation,
    createConversation,
    updateConversation,
    deleteConversation,
  } = useNexus();

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showParticipantsPanel, setShowParticipantsPanel] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [attachName, setAttachName] = useState('');
  const [attachContent, setAttachContent] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  // New conversation modal state
  const [newTitle, setNewTitle] = useState('');
  const [newMode, setNewMode] = useState<CollaborationMode>('conversation');
  const [newParticipants, setNewParticipants] = useState<string[]>([
    'agent-codex',
    'agent-deepseek',
    'agent-qwen',
  ]);
  const [newMaxRounds, setNewMaxRounds] = useState(4);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const projectConversations = useMemo(
    () => (state && activeProject ? state.conversations.filter((c) => c.projectId === activeProject.id) : []),
    [state, activeProject]
  );

  const roomMessages = useMemo(
    () => (state && activeConversation ? state.messages.filter((m) => m.conversationId === activeConversation.id) : []),
    [state, activeConversation]
  );

  const participatingAgents = useMemo(() => {
    if (!state || !activeConversation) return [];
    return activeConversation.participantIds
      .map((id) => state.agents.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
  }, [state, activeConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomMessages.length, roomMessages[roomMessages.length - 1]?.content]);

  if (!state || !activeProject) return null;

  const toggleParticipantInRoom = async (agentId: string) => {
    if (!activeConversation) return;
    const exists = activeConversation.participantIds.includes(agentId);
    const nextIds = exists
      ? activeConversation.participantIds.filter((id) => id !== agentId)
      : [...activeConversation.participantIds, agentId];
    await updateConversation(activeConversation.id, {
      participantIds: nextIds,
      leaderAgentId:
        activeConversation.leaderAgentId && nextIds.includes(activeConversation.leaderAgentId)
          ? activeConversation.leaderAgentId
          : nextIds[0] ?? null,
    });
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const match = value.match(/@([a-zA-Z0-9À-ÿ_-]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  };

  const insertMention = (slug: string) => {
    setDraft((prev) => prev.replace(/@([a-zA-Z0-9À-ÿ_-]*)$/, `@${slug} `));
    setMentionQuery(null);
  };

  const handleAddAttachment = () => {
    if (!attachName.trim() || !attachContent.trim()) return;
    setAttachments((prev) => [
      ...prev,
      {
        id: `att-${Date.now()}`,
        name: attachName.trim(),
        kind: attachName.endsWith('.diff') ? 'diff' : 'code',
        language: attachName.endsWith('.diff') ? 'diff' : 'typescript',
        content: attachContent,
      },
    ]);
    setAttachName('');
    setAttachContent('');
    setShowAttachForm(false);
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeConversation) return;
    if (!draft.trim()) {
      setSendError(t(language, 'Digite uma mensagem antes de enviar.', 'Enter a message before sending.'));
      return;
    }
    setSendError(null);
    setSending(true);
    try {
      const content = draft;
      const toSendAttachments = [...attachments];
      setDraft('');
      setAttachments([]);
      setMentionQuery(null);
      await sendMessage({
        conversationId: activeConversation.id,
        content,
        attachments: toSendAttachments,
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createConversation({
      projectId: activeProject.id,
      title: newTitle.trim(),
      mode: newMode,
      participantIds: newParticipants,
      leaderAgentId: newParticipants[0] ?? null,
      maxRounds: newMaxRounds,
    });
    setNewTitle('');
    setShowNewModal(false);
  };

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const base = [
      { id: 'all', slug: 'todos', label: t(language, 'Todos os participantes', 'All participants') },
      ...participatingAgents.map((a) => ({ id: a.id, slug: a.slug, label: `${a.name} · ${a.specialty}` })),
    ];
    return base.filter(
      (item) =>
        item.slug.toLowerCase().includes(mentionQuery) || item.label.toLowerCase().includes(mentionQuery)
    );
  }, [mentionQuery, participatingAgents, language]);

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Room List Sub-Column */}
      <div className="hidden md:flex w-64 shrink-0 border-r border-border-subtle bg-bg-secondary/60 flex-col">
        <div className="p-3.5 border-b border-border-subtle flex items-center justify-between">
          <div>
            <h1 className="text-xs font-semibold text-text-primary">
              {t(language, 'Salas do projeto', 'Project rooms')}
            </h1>
            <p className="text-[11px] text-text-secondary truncate">{activeProject.name}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="h-8 px-2.5 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1 hover:bg-accent/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(language, 'Nova', 'New')}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {projectConversations.length === 0 ? (
            <div className="p-4 text-center space-y-2">
              <p className="text-xs text-text-secondary">
                {t(language, 'Nenhuma sala neste projeto.', 'No rooms in this project.')}
              </p>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="text-xs font-medium text-accent-light hover:underline cursor-pointer"
              >
                {t(language, 'Criar primeira conversa', 'Create first conversation')}
              </button>
            </div>
          ) : (
            projectConversations.map((room) => {
              const isSelected = room.id === activeConversationId;
              return (
                <div
                  key={room.id}
                  className={`group rounded-lg transition-colors ${
                    isSelected ? 'bg-surface' : 'hover:bg-surface/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1 p-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveConversationId(room.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-medium text-text-primary truncate">{room.title}</div>
                      <div className="text-[11px] text-text-secondary mt-0.5 truncate">
                        {MODE_LABELS[language][room.mode].name} · {room.participantIds.length}{' '}
                        {t(language, 'agentes', 'agents')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteConversation(room.id)}
                      aria-label={`${t(language, 'Excluir conversa', 'Delete conversation')} ${room.title}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-text-secondary hover:text-status-error transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Collaborative Thread */}
      <div className="flex-1 flex flex-col min-w-0">
        {!activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">
              {t(language, 'Inicie uma sala de colaboração multiagentes', 'Start a multi-agent collaboration room')}
            </h2>
            <p className="text-sm text-text-secondary max-w-md">
              {t(
                language,
                'Selecione exatamente quais agentes e IDEs participarão, escolha o modo de colaboração e defina o limite de rodadas.',
                'Choose exactly which agents and IDEs participate, pick the collaboration mode, and configure round limits.'
              )}
            </p>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="h-10 px-4 rounded-lg bg-accent text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-accent/90 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t(language, 'Criar sala colaborativa', 'Create collaborative room')}</span>
            </button>
          </div>
        ) : (
          <>
            {/* Conversation Control Header */}
            <div className="shrink-0 border-b border-border-subtle bg-bg-secondary/75 backdrop-blur-md px-5 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2">
                  <select
                    aria-label={t(language, 'Selecionar sala', 'Select room')}
                    value={activeConversation.id}
                    onChange={(e) => setActiveConversationId(e.target.value)}
                    className="md:hidden h-8 px-2 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary max-w-[180px]"
                  >
                    {projectConversations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-text-primary truncate">{activeConversation.title}</h2>
                    <p className="text-xs text-text-secondary truncate">
                      {activeProject.name} · {MODE_LABELS[language][activeConversation.mode].desc}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="room-mode-select" className="sr-only">
                    {t(language, 'Modo de colaboração', 'Collaboration mode')}
                  </label>
                  <select
                    id="room-mode-select"
                    value={activeConversation.mode}
                    onChange={(e) =>
                      void updateConversation(activeConversation.id, { mode: e.target.value as CollaborationMode })
                    }
                    className="h-8 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    {ALL_MODES.map((m) => (
                      <option key={m} value={m}>
                        {MODE_LABELS[language][m].name}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="room-leader-select" className="sr-only">
                    {t(language, 'Agente líder', 'Leader agent')}
                  </label>
                  <select
                    id="room-leader-select"
                    value={activeConversation.leaderAgentId ?? ''}
                    onChange={(e) =>
                      void updateConversation(activeConversation.id, {
                        leaderAgentId: e.target.value || null,
                      })
                    }
                    className="h-8 px-2.5 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                  >
                    <option value="">{t(language, 'Orquestrador determinístico', 'Deterministic orchestrator')}</option>
                    {participatingAgents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {t(language, 'Líder:', 'Leader:')} {a.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowParticipantsPanel((v) => !v)}
                    aria-expanded={showParticipantsPanel}
                    className="h-8 px-3 rounded-lg border border-border-subtle bg-bg-primary text-xs font-medium text-text-primary hover:bg-surface inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-accent-light" />
                    <span>
                      {t(language, 'Participantes', 'Participants')} ({activeConversation.participantIds.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowNewModal(true)}
                    className="md:hidden h-8 px-2.5 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t(language, 'Nova', 'New')}</span>
                  </button>
                </div>
              </div>

              {/* Expandable Live Participant Selector */}
              {showParticipantsPanel && (
                <div className="pt-2.5 border-t border-border-subtle space-y-2">
                  <div className="flex items-center justify-between text-xs text-text-secondary">
                    <span>
                      {t(
                        language,
                        'Somente os agentes marcados abaixo participam desta sala:',
                        'Only checked agents below participate in this room:'
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="max-rounds-input" className="text-xs">
                        {t(language, 'Máx. rodadas:', 'Max rounds:')}
                      </label>
                      <input
                        id="max-rounds-input"
                        type="number"
                        min={1}
                        max={10}
                        value={activeConversation.maxRounds}
                        onChange={(e) =>
                          void updateConversation(activeConversation.id, {
                            maxRounds: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                          })
                        }
                        className="w-14 h-7 px-2 rounded bg-bg-primary border border-border-subtle text-xs font-mono tabular-nums text-text-primary"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                    {state.agents.map((agent) => {
                      const checked = activeConversation.participantIds.includes(agent.id);
                      return (
                        <label
                          key={agent.id}
                          className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-accent/60 bg-surface text-text-primary'
                              : 'border-border-subtle bg-bg-primary/60 text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => void toggleParticipantInRoom(agent.id)}
                            className="accent-accent rounded"
                          />
                          <span className="truncate font-medium">{agent.name}</span>
                          <span className="ml-auto text-[10px] text-text-secondary shrink-0">
                            {agent.isSimulated ? 'Sim' : agent.integrationType}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5" data-testid="chat-timeline">
              {roomMessages.length === 0 ? (
                <div className="max-w-xl mx-auto py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-text-primary">
                    {t(language, 'Sala pronta para colaboração', 'Room ready for collaboration')}
                  </p>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {t(
                      language,
                      'Use @Codex, @DeepSeek, @Qwen, @Copilot ou @todos para direcionar mensagens e iniciar revisões, debates ou tarefas coordenadas.',
                      'Use @Codex, @DeepSeek, @Qwen, @Copilot or @all to address agents and launch reviews, debates, or coordinated tasks.'
                    )}
                  </p>
                </div>
              ) : (
                roomMessages.map((msg) => {
                  const senderAgent = state.agents.find((a) => a.id === msg.senderId);
                  const recipientNames = msg.recipientIds
                    .map((rid) =>
                      rid === 'user'
                        ? t(language, 'Você', 'You')
                        : state.agents.find((a) => a.id === rid)?.name ?? rid
                    )
                    .join(', ');

                  const isUser = msg.senderRole === 'user';
                  const isOrch = msg.senderRole === 'orchestrator';

                  return (
                    <article
                      key={msg.messageId}
                      data-testid="chat-message"
                      className={`max-w-4xl rounded-xl border p-4 transition-colors ${
                        isUser
                          ? 'ml-auto bg-surface border-accent/35 max-w-3xl'
                          : isOrch
                            ? 'bg-bg-secondary/70 border-border-subtle'
                            : 'bg-bg-secondary border-border-subtle'
                      }`}
                    >
                      {/* Message Metadata Header (unboxed clean typography) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border-subtle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {senderAgent ? (
                            <AgentAvatar code={senderAgent.logoCode} color={senderAgent.accentColor} size="sm" />
                          ) : (
                            <AgentAvatar
                              code={isUser ? 'VC' : 'NX'}
                              color={isUser ? '#83B8EF' : '#92A2B6'}
                              size="sm"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-semibold text-text-primary">{msg.senderName}</span>
                              <span className="text-text-secondary font-mono">{msg.metadata.modelUsed}</span>
                              <span aria-hidden="true" className="text-border-subtle">·</span>
                              <span className="text-text-secondary">
                                {MESSAGE_TYPE_LABELS[msg.messageType] ?? msg.messageType}
                              </span>
                              {msg.metadata.isSimulated && (
                                <>
                                  <span aria-hidden="true" className="text-border-subtle">·</span>
                                  <span className="text-status-warning font-medium">
                                    {t(language, 'Simulação', 'Simulation')}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="text-[11px] text-text-secondary truncate">
                              {t(language, 'Para:', 'To:')} {recipientNames || t(language, 'Sala', 'Room')}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-text-secondary">
                          {typeof msg.metadata.latencyMs === 'number' && <span>{msg.metadata.latencyMs}ms</span>}
                          <span>
                            {new Date(msg.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </span>
                          <span
                            className={
                              msg.status === 'streaming'
                                ? 'text-accent-light'
                                : msg.status === 'error'
                                  ? 'text-status-error'
                                  : msg.status === 'awaiting_approval'
                                    ? 'text-status-warning'
                                    : 'text-status-success'
                            }
                          >
                            {msg.status}
                          </span>
                        </div>
                      </div>

                      {/* Body */}
                      <MarkdownRenderer content={msg.content || '...'} />

                      {/* Attachments */}
                      {msg.attachments.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-border-subtle space-y-2">
                          {msg.attachments.map((att) => (
                            <details key={att.id} className="rounded-lg border border-border-subtle bg-bg-primary">
                              <summary className="px-3 py-2 text-xs font-mono text-text-primary cursor-pointer flex items-center gap-2">
                                <FileCode2 className="w-3.5 h-3.5 text-accent-light" />
                                <span>{att.name}</span>
                                {att.path && <span className="text-text-secondary">({att.path})</span>}
                              </summary>
                              <pre className="p-3 border-t border-border-subtle overflow-x-auto text-xs font-mono text-text-secondary">
                                {att.content}
                              </pre>
                            </details>
                          ))}
                        </div>
                      )}

                      {/* References */}
                      {msg.metadata.references && msg.metadata.references.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-border-subtle text-[11px] text-text-secondary flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="font-medium text-text-primary">{t(language, 'Referências:', 'References:')}</span>
                          {msg.metadata.references.map((ref) => (
                            <span key={ref.id}>
                              {ref.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="shrink-0 border-t border-border-subtle bg-bg-secondary/90 p-4">
              <div className="max-w-4xl mx-auto relative space-y-2">
                {/* @mention Autocomplete Popover */}
                {mentionQuery !== null && mentionSuggestions.length > 0 && (
                  <div
                    role="listbox"
                    aria-label={t(language, 'Sugestões de menção', 'Mention suggestions')}
                    className="absolute bottom-full left-0 mb-2 w-72 rounded-lg border border-border-subtle bg-bg-secondary shadow-xl overflow-hidden z-30"
                  >
                    {mentionSuggestions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => insertMention(item.slug)}
                        className="w-full px-3 py-2 text-left text-xs hover:bg-surface flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-mono font-medium text-accent-light">@{item.slug}</span>
                        <span className="text-text-secondary truncate">{item.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Pending Attachments Preview */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
                    {attachments.map((a) => (
                      <span key={a.id} className="inline-flex items-center gap-1.5 font-mono text-text-primary">
                        <FileCode2 className="w-3.5 h-3.5 text-accent-light" />
                        <span>{a.name}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== a.id))}
                          aria-label={`Remover anexo ${a.name}`}
                          className="text-text-secondary hover:text-status-error cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Inline Attachment Form */}
                {showAttachForm && (
                  <div className="p-3 rounded-lg border border-border-subtle bg-bg-primary space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-text-primary">
                        {t(language, 'Anexar trecho de código ou diff', 'Attach code snippet or diff')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAttachForm(false)}
                        className="text-text-secondary hover:text-text-primary cursor-pointer"
                        aria-label={t(language, 'Fechar anexo', 'Close attachment form')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={attachName}
                      onChange={(e) => setAttachName(e.target.value)}
                      placeholder="ex: cacheService.ts ou patch.diff"
                      className="w-full h-8 px-2.5 rounded bg-bg-secondary border border-border-subtle text-xs text-text-primary"
                    />
                    <textarea
                      rows={3}
                      value={attachContent}
                      onChange={(e) => setAttachContent(e.target.value)}
                      placeholder={t(language, 'Cole o código, diff ou relatório aqui...', 'Paste code, diff, or report here...')}
                      className="w-full p-2.5 rounded bg-bg-secondary border border-border-subtle text-xs font-mono text-text-primary"
                    />
                    <button
                      type="button"
                      onClick={handleAddAttachment}
                      className="h-8 px-3 rounded bg-accent text-white text-xs font-medium cursor-pointer"
                    >
                      {t(language, 'Adicionar anexo', 'Add attachment')}
                    </button>
                  </div>
                )}

                {sendError && <p className="text-xs text-status-error">{sendError}</p>}

                {/* Quick mention shortcuts & collaboration templates */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>{t(language, 'Mencionar:', 'Mention:')}</span>
                    {participatingAgents.slice(0, 5).map((ag) => (
                      <button
                        key={ag.id}
                        type="button"
                        onClick={() => setDraft((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${ag.slug} `)}
                        className="font-mono text-accent-light hover:underline cursor-pointer"
                      >
                        @{ag.slug}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@todos `)}
                      className="font-mono text-text-secondary hover:text-text-primary hover:underline cursor-pointer"
                    >
                      @todos
                    </button>
                  </div>

                  <div className="hidden sm:flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateConversation(activeConversation.id, { mode: 'debate' });
                        setDraft('@todos debatam SQLite local vs persistência distribuída para o Desktop Windows 11.');
                      }}
                      className="text-text-secondary hover:text-text-primary underline-offset-2 hover:underline cursor-pointer"
                    >
                      {t(language, 'Testar Debate', 'Try Debate')}
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateConversation(activeConversation.id, { mode: 'autonomous' });
                        setDraft('@todos preparem patch seguro com aprovação humana para validação de permissões.');
                      }}
                      className="text-text-secondary hover:text-text-primary underline-offset-2 hover:underline cursor-pointer"
                    >
                      {t(language, 'Testar Autônomo', 'Try Autonomous')}
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSend} className="flex items-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowAttachForm((v) => !v)}
                    className="h-10 w-10 shrink-0 rounded-lg border border-border-subtle bg-bg-primary flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
                    aria-label={t(language, 'Anexar arquivo ou diff', 'Attach file or diff')}
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <div className="flex-1 min-w-0">
                    <label htmlFor="nexus-chat-input" className="sr-only">
                      {t(language, 'Mensagem para os agentes', 'Message to agents')}
                    </label>
                    <textarea
                      id="nexus-chat-input"
                      rows={2}
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={t(
                        language,
                        'Envie instruções aos agentes selecionados (use @Codex, @DeepSeek, @Qwen ou @todos)...',
                        'Send instructions to selected agents (use @Codex, @DeepSeek, @Qwen or @all)...'
                      )}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-bg-primary border border-border-subtle text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/50 resize-none"
                    />
                  </div>

                  {activeConversation.isRunning ? (
                    <button
                      type="button"
                      onClick={() => void cancelConversation(activeConversation.id)}
                      className="h-10 px-4 shrink-0 rounded-lg bg-status-error text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-status-error/90 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>{t(language, 'Interromper', 'Stop')}</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={sending}
                      className="h-10 px-4 shrink-0 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{t(language, 'Enviar', 'Send')}</span>
                    </button>
                  )}
                </form>
              </div>
            </div>
          </>
        )}
      </div>

      {/* New Collaborative Room Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-room-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateRoom}
            className="w-full max-w-lg rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-room-title" className="text-base font-semibold text-text-primary">
                {t(language, 'Nova sala colaborativa', 'New collaborative room')}
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label={t(language, 'Fechar modal', 'Close modal')}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-room-name" className="text-xs font-medium text-text-secondary">
                {t(language, 'Nome da conversa', 'Conversation name')}
              </label>
              <input
                id="new-room-name"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t(language, 'Ex: Revisão da fila de eventos', 'e.g. Event queue architecture review')}
                className="w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-sm text-text-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="new-room-mode" className="text-xs font-medium text-text-secondary">
                  {t(language, 'Modo de colaboração', 'Collaboration mode')}
                </label>
                <select
                  id="new-room-mode"
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as CollaborationMode)}
                  className="w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs text-text-primary"
                >
                  {ALL_MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[language][m].name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="new-room-rounds" className="text-xs font-medium text-text-secondary">
                  {t(language, 'Limite de rodadas', 'Max rounds')}
                </label>
                <input
                  id="new-room-rounds"
                  type="number"
                  min={1}
                  max={10}
                  value={newMaxRounds}
                  onChange={(e) => setNewMaxRounds(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="w-full h-9 px-3 rounded-lg bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-text-secondary">
                {t(language, 'Selecione os agentes participantes:', 'Select participating agents:')}
              </div>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {state.agents.map((ag) => {
                  const selected = newParticipants.includes(ag.id);
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      onClick={() =>
                        setNewParticipants((prev) =>
                          selected ? prev.filter((id) => id !== ag.id) : [...prev, ag.id]
                        )
                      }
                      className={`p-2 rounded-lg border text-left flex items-center gap-2 text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'border-accent bg-surface text-text-primary'
                          : 'border-border-subtle bg-bg-primary text-text-secondary'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          selected ? 'bg-accent border-accent text-white' : 'border-border-subtle'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                      <span className="truncate font-medium">{ag.name}</span>
                      <StatusText status={ag.status} language={language} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="h-9 px-4 rounded-lg border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
              >
                {t(language, 'Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer"
              >
                {t(language, 'Criar sala', 'Create room')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
