import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentConnection,
  ConversationRoom,
  KanbanTask,
  Language,
  MemoryEntry,
  NavSection,
  OrchestratorSettings,
  PersistenceHealth,
  ProjectWorkspace,
  SendMessagePayload,
  ThemeMode,
  WorkspaceSnapshot,
  WsEvent,
} from '../types/nexus';
import { apiClient, type SendMessageResponse } from '../services/apiClient';
import { bootstrapAuthSession, getApiUrl, getAuthHeaders, getAuthToken, getWsUrl } from '../services/authSession';

interface NexusContextValue {
  state: WorkspaceSnapshot | null;
  loading: boolean;
  error: string | null;
  wsConnected: boolean;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  activeConversationId: string;
  setActiveConversationId: (id: string) => void;
  activeProject: ProjectWorkspace | null;
  activeConversation: ConversationRoom | null;
  language: Language;
  theme: ThemeMode;
  setLanguage: (lang: Language) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  refreshState: () => Promise<void>;
  retryPersistence: () => Promise<PersistenceHealth>;
  sendMessage: (payload: SendMessagePayload) => Promise<SendMessageResponse>;
  cancelConversation: (conversationId: string) => Promise<void>;
  createConversation: (payload: Partial<ConversationRoom>) => Promise<ConversationRoom>;
  updateConversation: (id: string, payload: Partial<ConversationRoom>) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  createAgent: (payload: Partial<AgentConnection>) => Promise<AgentConnection>;
  updateAgent: (id: string, payload: Partial<AgentConnection>) => Promise<void>;
  deleteAgent: (id: string) => Promise<void>;
  testAgent: (id: string) => Promise<{ status: string; latencyMs: number; message: string; isSimulated: boolean }>;
  createProject: (payload: Partial<ProjectWorkspace>) => Promise<ProjectWorkspace>;
  addProjectRule: (projectId: string, title: string, content: string) => Promise<void>;
  importProjectDocument: (projectId: string, filename: string, content: string) => Promise<void>;
  createTask: (payload: Partial<KanbanTask>) => Promise<void>;
  updateTask: (id: string, payload: Partial<KanbanTask>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  createMemory: (payload: Partial<MemoryEntry>) => Promise<void>;
  deleteMemory: (id: string, force?: boolean) => Promise<void>;
  decideApproval: (id: string, decision: 'approved' | 'rejected') => Promise<void>;
  revertFile: (id: string) => Promise<void>;
  setFileLock: (id: string, agentId: string | null) => Promise<void>;
  saveFile: (id: string, content: string) => Promise<void>;
  createFile: (projectId: string, path: string, content: string) => Promise<void>;
  runTerminalCommand: (id: string, command: string) => Promise<void>;
  updateSettings: (patch: Partial<OrchestratorSettings>) => Promise<void>;
  resetDemo: () => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const NexusContext = createContext<NexusContextValue | null>(null);

export function NexusProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('chat');
  const [activeProjectId, setActiveProjectIdState] = useState<string>('proj-uniplus');
  const [activeConversationId, setActiveConversationId] = useState<string>('conv-uniplus-arch');
  const [toast, setToast] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const syncHtmlTheme = useCallback((theme: ThemeMode, lang: Language) => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = lang;
  }, []);

  const applyWsEvent = useCallback(
    (event: WsEvent) => {
      if (event.type === 'auth:ok') {
        setWsConnected(true);
        return;
      }
      if (event.type === 'ws:error') {
        showToast(event.payload.message);
        return;
      }
      if (event.type === 'persistence:status') {
        setState((prev) => (prev ? { ...prev, persistenceHealth: event.payload } : prev));
        if (event.payload.status === 'degraded') {
          showToast(
            `Falha de persistência: ${event.payload.lastError ?? 'verifique permissões de gravação.'}`
          );
        } else if (event.payload.status === 'healthy' && event.payload.consecutiveFailures === 0) {
          showToast('Persistência sincronizada com sucesso.');
        }
        return;
      }

      setState((prev) => {
        if (event.type === 'state:init') {
          return event.payload;
        }
        if (!prev) return prev;

        switch (event.type) {
          case 'state:sync':
            return { ...prev, ...event.payload };
          case 'message:created': {
            const exists = prev.messages.some((m) => m.messageId === event.payload.messageId);
            if (exists) return prev;
            return { ...prev, messages: [...prev.messages, event.payload] };
          }
          case 'message:stream': {
            return {
              ...prev,
              messages: prev.messages.map((m) =>
                m.messageId === event.payload.messageId
                  ? { ...m, content: event.payload.content, status: 'streaming' }
                  : m
              ),
            };
          }
          case 'message:updated': {
            const exists = prev.messages.some((m) => m.messageId === event.payload.messageId);
            return {
              ...prev,
              messages: exists
                ? prev.messages.map((m) => (m.messageId === event.payload.messageId ? event.payload : m))
                : [...prev.messages, event.payload],
            };
          }
          case 'agent:status':
            return {
              ...prev,
              agents: prev.agents.map((a) =>
                a.id === event.payload.agentId
                  ? { ...a, status: event.payload.status, lastLatencyMs: event.payload.lastLatencyMs ?? a.lastLatencyMs }
                  : a
              ),
            };
          case 'conversation:updated': {
            const exists = prev.conversations.some((c) => c.id === event.payload.id);
            return {
              ...prev,
              conversations: exists
                ? prev.conversations.map((c) => (c.id === event.payload.id ? event.payload : c))
                : [event.payload, ...prev.conversations],
            };
          }
          case 'queue:updated': {
            const byConv: Record<string, typeof event.payload> = {};
            for (const item of event.payload) {
              if (!byConv[item.conversationId]) byConv[item.conversationId] = [];
              byConv[item.conversationId].push(item);
            }
            return { ...prev, queue: event.payload, queuesByConversation: byConv };
          }
          case 'approval:updated': {
            const exists = prev.approvals.some((a) => a.id === event.payload.id);
            return {
              ...prev,
              approvals: exists
                ? prev.approvals.map((a) => (a.id === event.payload.id ? event.payload : a))
                : [event.payload, ...prev.approvals],
            };
          }
          case 'task:updated': {
            const exists = prev.tasks.some((t) => t.id === event.payload.id);
            return {
              ...prev,
              tasks: exists
                ? prev.tasks.map((t) => (t.id === event.payload.id ? event.payload : t))
                : [event.payload, ...prev.tasks],
            };
          }
          case 'audit:created': {
            const exists = prev.auditLogs.some((l) => l.id === event.payload.id);
            if (exists) return prev;
            return { ...prev, auditLogs: [event.payload, ...prev.auditLogs].slice(0, 250) };
          }
          default:
            return prev;
        }
      });
    },
    [showToast]
  );

  const refreshState = useCallback(async () => {
    try {
      await bootstrapAuthSession();
      const snap = await apiClient.getState();
      setState(snap);
      syncHtmlTheme(snap.settings.theme, snap.settings.language);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar estado do servidor.');
    } finally {
      setLoading(false);
    }
  }, [syncHtmlTheme]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (state?.settings) {
      syncHtmlTheme(state.settings.theme, state.settings.language);
    }
  }, [state?.settings, syncHtmlTheme]);

  // Authenticated WebSocket (in-band auth:hello) + Authenticated SSE (header Bearer via fetch stream)
  // Zero credentials are ever placed in URLs, cookies, or localStorage.
  useEffect(() => {
    let closed = false;
    let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sseAbortController: AbortController | null = null;

    const connectAuthenticatedSse = async () => {
      if (closed) return;
      sseAbortController = new AbortController();
      try {
        const res = await fetch(getApiUrl('/api/events'), {
          headers: {
            Accept: 'text/event-stream',
            ...getAuthHeaders(),
          },
          signal: sseAbortController.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE stream status ${res.status}`);
        }
        setWsConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim())
              .join('\n');
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine) as WsEvent;
              applyWsEvent(parsed);
            } catch {
              // Ignore malformed SSE event payload
            }
          }
        }
      } catch {
        // Reconnect with controlled backoff if not intentionally closed
      } finally {
        if (!closed) {
          sseReconnectTimer = setTimeout(() => {
            void connectAuthenticatedSse();
          }, 3000);
        }
      }
    };

    const connectWs = () => {
      if (closed) return;
      try {
        const socket = new WebSocket(getWsUrl());
        wsRef.current = socket;

        socket.onopen = () => {
          const token = getAuthToken();
          if (token) {
            // In-band handshake: token never touches URL query string
            socket.send(JSON.stringify({ type: 'auth:hello', token }));
          } else {
            setWsConnected(true);
          }
        };

        socket.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data) as WsEvent;
            applyWsEvent(parsed);
          } catch {
            // Ignore malformed payloads
          }
        };

        socket.onclose = () => {
          if (!closed) {
            wsReconnectTimer = setTimeout(connectWs, 3000);
          }
        };

        socket.onerror = () => {
          socket.close();
        };
      } catch {
        // Authenticated SSE continues providing real-time streaming
      }
    };

    void bootstrapAuthSession().then(() => {
      if (closed) return;
      void connectAuthenticatedSse();
      connectWs();
    });

    return () => {
      closed = true;
      if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
      if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
      sseAbortController?.abort();
      wsRef.current?.close();
    };
  }, [applyWsEvent]);

  // Safety-net sync while any conversation is actively running
  const hasRunningConversation = Boolean(state?.conversations.some((c) => c.isRunning));
  useEffect(() => {
    if (!hasRunningConversation) return;
    const interval = setInterval(() => {
      void refreshState();
    }, 1500);
    return () => clearInterval(interval);
  }, [hasRunningConversation, refreshState]);

  const setActiveProjectId = useCallback(
    (projectId: string) => {
      setActiveProjectIdState(projectId);
      if (!state) return;
      const projectConvs = state.conversations.filter((c) => c.projectId === projectId);
      if (projectConvs.length > 0 && !projectConvs.some((c) => c.id === activeConversationId)) {
        setActiveConversationId(projectConvs[0].id);
      } else if (projectConvs.length === 0) {
        setActiveConversationId('');
      }
    },
    [state, activeConversationId]
  );

  // Ensure activeProjectId & activeConversationId remain valid when state loads
  useEffect(() => {
    if (!state) return;
    const projectExists = state.projects.some((p) => p.id === activeProjectId);
    const resolvedProjectId = projectExists ? activeProjectId : state.projects[0]?.id ?? '';
    if (resolvedProjectId !== activeProjectId) {
      setActiveProjectIdState(resolvedProjectId);
    }
    const projectConvs = state.conversations.filter((c) => c.projectId === resolvedProjectId);
    if (projectConvs.length > 0 && !projectConvs.some((c) => c.id === activeConversationId)) {
      setActiveConversationId(projectConvs[0].id);
    }
  }, [state, activeProjectId, activeConversationId]);

  const activeProject = useMemo(
    () => state?.projects.find((p) => p.id === activeProjectId) ?? state?.projects[0] ?? null,
    [state, activeProjectId]
  );

  const activeConversation = useMemo(
    () => state?.conversations.find((c) => c.id === activeConversationId && c.projectId === activeProject?.id) ?? null,
    [state, activeConversationId, activeProject]
  );

  const language: Language = state?.settings.language ?? 'pt-BR';
  const theme: ThemeMode = state?.settings.theme ?? 'dark';

  const value: NexusContextValue = {
    state,
    loading,
    error,
    wsConnected,
    activeNav,
    setActiveNav,
    activeProjectId,
    setActiveProjectId,
    activeConversationId,
    setActiveConversationId,
    activeProject,
    activeConversation,
    language,
    theme,
    setLanguage: async (lang) => {
      await apiClient.updateSettings({ language: lang });
      setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, language: lang } } : prev));
    },
    setTheme: async (nextTheme) => {
      syncHtmlTheme(nextTheme, language);
      await apiClient.updateSettings({ theme: nextTheme });
      setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, theme: nextTheme } } : prev));
    },
    refreshState,
    retryPersistence: async () => {
      const health = await apiClient.retryPersistence();
      setState((prev) => (prev ? { ...prev, persistenceHealth: health } : prev));
      showToast(
        health.status === 'healthy'
          ? language === 'pt-BR'
            ? 'Persistência recuperada com sucesso.'
            : 'Persistence recovered successfully.'
          : language === 'pt-BR'
            ? `Persistência ainda com falha: ${health.lastError ?? 'erro de E/S'}`
            : `Persistence still failing: ${health.lastError ?? 'I/O error'}`
      );
      return health;
    },
    sendMessage: async (payload) => {
      const res = await apiClient.sendMessage(payload);
      if (res?.userMessage) {
        applyWsEvent({ type: 'message:created', payload: res.userMessage });
      }
      if (res?.disposition === 'queued') {
        showToast(
          language === 'pt-BR'
            ? `Mensagem enfileirada (#${res.queuePosition ?? 1}). A execução atual continuará normalmente.`
            : `Message queued (#${res.queuePosition ?? 1}). Current execution continues uninterrupted.`
        );
      } else if (res?.plannedCount > 0) {
        setState((prev) =>
          prev
            ? {
                ...prev,
                conversations: prev.conversations.map((c) =>
                  c.id === payload.conversationId ? { ...c, isRunning: true } : c
                ),
              }
            : prev
        );
      }
      return res;
    },
    cancelConversation: async (conversationId) => {
      await apiClient.cancelConversation(conversationId);
      showToast(language === 'pt-BR' ? 'Execução interrompida.' : 'Execution stopped.');
    },
    createConversation: async (payload) => {
      const conv = await apiClient.createConversation(payload);
      setActiveConversationId(conv.id);
      setActiveNav('chat');
      showToast(language === 'pt-BR' ? 'Nova sala criada.' : 'New room created.');
      return conv;
    },
    updateConversation: async (id, payload) => {
      const updated = await apiClient.updateConversation(id, payload);
      setState((prev) =>
        prev
          ? { ...prev, conversations: prev.conversations.map((c) => (c.id === id ? updated : c)) }
          : prev
      );
    },
    deleteConversation: async (id) => {
      await apiClient.deleteConversation(id);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Conversa removida.' : 'Conversation removed.');
    },
    createAgent: async (payload) => {
      const created = await apiClient.createAgent(payload);
      await refreshState();
      showToast(language === 'pt-BR' ? `Agente "${created.name}" salvo.` : `Agent "${created.name}" saved.`);
      return created;
    },
    updateAgent: async (id, payload) => {
      await apiClient.updateAgent(id, payload);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Conexão atualizada.' : 'Connection updated.');
    },
    deleteAgent: async (id) => {
      await apiClient.deleteAgent(id);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Conexão removida.' : 'Connection removed.');
    },
    testAgent: async (id) => {
      const { result } = await apiClient.testAgent(id);
      await refreshState();
      return result;
    },
    createProject: async (payload) => {
      const proj = await apiClient.createProject(payload);
      await refreshState();
      setActiveProjectIdState(proj.id);
      showToast(language === 'pt-BR' ? `Projeto "${proj.name}" criado.` : `Project "${proj.name}" created.`);
      return proj;
    },
    addProjectRule: async (projectId, title, content) => {
      await apiClient.addProjectRule(projectId, title, content);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Regra permanente adicionada.' : 'Permanent rule added.');
    },
    importProjectDocument: async (projectId, filename, content) => {
      await apiClient.importProjectDocument(projectId, filename, content);
      await refreshState();
      showToast(language === 'pt-BR' ? `Documento "${filename}" importado.` : `Document "${filename}" imported.`);
    },
    createTask: async (payload) => {
      await apiClient.createTask(payload);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Tarefa criada.' : 'Task created.');
    },
    updateTask: async (id, payload) => {
      await apiClient.updateTask(id, payload);
      await refreshState();
    },
    deleteTask: async (id) => {
      await apiClient.deleteTask(id);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Tarefa removida.' : 'Task removed.');
    },
    createMemory: async (payload) => {
      await apiClient.createMemory(payload);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Entrada adicionada à memória compartilhada.' : 'Entry added to shared memory.');
    },
    deleteMemory: async (id, force) => {
      await apiClient.deleteMemory(id, force);
      await refreshState();
    },
    decideApproval: async (id, decision) => {
      await apiClient.decideApproval(id, decision);
      await refreshState();
      showToast(
        decision === 'approved'
          ? language === 'pt-BR'
            ? 'Ação aprovada pelo usuário.'
            : 'Action approved.'
          : language === 'pt-BR'
            ? 'Ação rejeitada.'
            : 'Action rejected.'
      );
    },
    revertFile: async (id) => {
      await apiClient.revertFile(id);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Arquivo revertido para o estado anterior.' : 'File reverted to previous snapshot.');
    },
    setFileLock: async (id, agentId) => {
      await apiClient.setFileLock(id, agentId);
      await refreshState();
    },
    saveFile: async (id, content) => {
      await apiClient.saveFile(id, content);
      await refreshState();
      showToast(language === 'pt-BR' ? 'Arquivo salvo e diff atualizado.' : 'File saved and diff updated.');
    },
    createFile: async (projectId, path, content) => {
      await apiClient.createFile(projectId, path, content);
      await refreshState();
      showToast(language === 'pt-BR' ? `Arquivo "${path}" criado.` : `File "${path}" created.`);
    },
    runTerminalCommand: async (id, command) => {
      await apiClient.runTerminalCommand(id, command);
      await refreshState();
    },
    updateSettings: async (patch) => {
      const updated = await apiClient.updateSettings(patch);
      setState((prev) => (prev ? { ...prev, settings: updated } : prev));
      showToast(language === 'pt-BR' ? 'Configurações salvas.' : 'Settings saved.');
    },
    resetDemo: async () => {
      const snap = await apiClient.resetState();
      setState(snap);
      setActiveProjectIdState(snap.projects[0]?.id ?? '');
      setActiveConversationId(snap.conversations[0]?.id ?? '');
      showToast(language === 'pt-BR' ? 'Ambiente restaurado para dados iniciais.' : 'Workspace restored to seed data.');
    },
    toast,
    showToast,
  };

  return <NexusContext.Provider value={value}>{children}</NexusContext.Provider>;
}

export function useNexus() {
  const ctx = useContext(NexusContext);
  if (!ctx) throw new Error('useNexus must be used within NexusProvider');
  return ctx;
}
