import React, { useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FolderOpen,
  Play,
  PlugZap,
  Plus,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentConnection, AuthMethod, IntegrationType, PermissionKey } from '../../types/nexus';
import { useNexus } from '../../stores/useNexusStore';
import { PERMISSION_LABELS, t } from '../../utils/i18n';
import { AgentAvatar, StatusText } from '../../components/AgentAvatar';
import { IntegrationIcon } from '../../components/NexusIcons';

const INTEGRATION_TYPES: IntegrationType[] = ['CLI', 'API', 'SDK', 'MCP', 'Extension', 'Custom'];
const AUTH_METHODS: Array<{ value: AuthMethod; pt: string; en: string }> = [
  { value: 'existing_subscription', pt: 'Assinatura existente do fornecedor', en: 'Existing vendor subscription' },
  { value: 'cli_oauth', pt: 'OAuth oficial da CLI', en: 'Official CLI OAuth' },
  { value: 'ide_extension_bridge', pt: 'Bridge de extensão oficial da IDE', en: 'Official IDE extension bridge' },
  { value: 'local_socket', pt: 'Socket / IPC local', en: 'Local socket / IPC' },
  { value: 'api_key_env', pt: 'Chave de API no cofre local (env)', en: 'API key in local vault (env)' },
  { value: 'simulation_demo', pt: 'Modo Simulação (Web Demo)', en: 'Simulation Mode (Web Demo)' },
];

const ALL_PERMISSIONS: PermissionKey[] = [
  'chat_only',
  'read_files',
  'write_files',
  'run_commands',
  'network_access',
  'git',
  'install_deps',
  'publish',
];

const EMPTY_FORM = {
  id: '',
  name: '',
  slug: '',
  logoCode: '',
  provider: '',
  model: '',
  integrationType: 'CLI' as IntegrationType,
  executablePath: '',
  customArgs: '',
  workingDirectory: 'C:\\Workspaces\\UniPlus',
  authMethod: 'existing_subscription' as AuthMethod,
  permissions: ['chat_only', 'read_files'] as PermissionKey[],
  specialty: '',
  description: '',
  isSimulated: true,
  enabled: true,
};

export function ConnectionsPage() {
  const { state, language, createAgent, updateAgent, deleteAgent, testAgent, showToast } = useNexus();
  const [filter, setFilter] = useState<'all' | 'simulation' | 'real'>('all');
  const [search, setSearch] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, string>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  if (!state) return null;

  const filtered = state.agents.filter((a) => {
    if (filter === 'simulation' && !a.isSimulated) return false;
    if (filter === 'real' && a.isSimulated) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        a.name.toLowerCase().includes(q) ||
        a.provider.toLowerCase().includes(q) ||
        a.model.toLowerCase().includes(q) ||
        a.specialty.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (agent: AgentConnection) => {
    setEditingId(agent.id);
    setForm({
      id: agent.id,
      name: agent.name,
      slug: agent.slug,
      logoCode: agent.logoCode,
      provider: agent.provider,
      model: agent.model,
      integrationType: agent.integrationType,
      executablePath: agent.executablePath,
      customArgs: agent.customArgs,
      workingDirectory: agent.workingDirectory,
      authMethod: agent.authMethod,
      permissions: [...agent.permissions],
      specialty: agent.specialty,
      description: agent.description,
      isSimulated: agent.isSimulated,
      enabled: agent.enabled,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError(t(language, 'Informe o nome da conexão.', 'Connection name is required.'));
      return;
    }
    try {
      if (editingId) {
        await updateAgent(editingId, {
          name: form.name,
          slug: form.slug || form.name.replace(/\s+/g, ''),
          logoCode: form.logoCode || form.name.slice(0, 2).toUpperCase(),
          provider: form.provider,
          model: form.model,
          integrationType: form.integrationType,
          executablePath: form.executablePath,
          customArgs: form.customArgs,
          workingDirectory: form.workingDirectory,
          authMethod: form.authMethod,
          permissions: form.permissions,
          specialty: form.specialty,
          description: form.description,
          isSimulated: form.isSimulated,
          enabled: form.enabled,
        });
      } else {
        await createAgent({
          name: form.name,
          slug: form.slug || form.name.replace(/\s+/g, ''),
          logoCode: form.logoCode || form.name.slice(0, 2).toUpperCase(),
          provider: form.provider || 'Personalizado',
          model: form.model || 'custom-model',
          integrationType: form.integrationType,
          executablePath: form.executablePath,
          customArgs: form.customArgs,
          workingDirectory: form.workingDirectory,
          authMethod: form.authMethod,
          permissions: form.permissions,
          specialty: form.specialty || 'Especialista Personalizado',
          description: form.description,
          isSimulated: form.isSimulated,
          enabled: form.enabled,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar conexão.');
    }
  };

  const handleTest = async (agent: AgentConnection) => {
    setTestingId(agent.id);
    try {
      const res = await testAgent(agent.id);
      setTestMessages((prev) => ({ ...prev, [agent.id]: res.message }));
      showToast(`${agent.name}: ${res.status}`);
    } finally {
      setTestingId(null);
    }
  };

  const togglePermission = (perm: PermissionKey) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-border-subtle">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <span className="w-10 h-10 rounded-xl nexus-icon-box flex items-center justify-center text-accent-light shrink-0 mt-0.5">
            <PlugZap className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-text-primary">
              {t(language, 'Gerenciador de Conexões', 'Connections Manager')}
            </h1>
            <p className="text-xs text-text-secondary mt-1 max-w-2xl">
              {t(
                language,
                'Cadastre múltiplas conexões e modelos por fornecedor com adaptadores isolados. Simulações são sempre identificadas; contratos reais de CLI/IDE aguardam o Desktop Bridge Windows 11.',
                'Register multiple connections and models per provider with isolated adapter instances. Simulations are always explicitly labeled; real CLI/IDE contracts await the Windows 11 Desktop Bridge.'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-accent/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t(language, 'Nova conexão / agente', 'New connection / agent')}</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-bg-secondary border border-border-subtle">
          {(
            [
              { id: 'all', label: t(language, `Todas (${state.agents.length})`, `All (${state.agents.length})`) },
              {
                id: 'simulation',
                label: t(
                  language,
                  `Simulação (${state.agents.filter((a) => a.isSimulated).length})`,
                  `Simulation (${state.agents.filter((a) => a.isSimulated).length})`
                ),
              },
              {
                id: 'real',
                label: t(
                  language,
                  `Contratos reais (${state.agents.filter((a) => !a.isSimulated).length})`,
                  `Real contracts (${state.agents.filter((a) => !a.isSimulated).length})`
                ),
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.id ? 'bg-surface text-text-primary shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(language, 'Filtrar por nome, fornecedor ou modelo...', 'Filter by name, provider, or model...')}
            aria-label={t(language, 'Filtrar conexões', 'Filter connections')}
            className="h-9 w-full pl-9 pr-3 rounded-xl bg-bg-secondary border border-border-subtle focus:border-accent/60 focus:outline-none text-xs text-text-primary placeholder:text-text-secondary transition-colors"
          />
        </div>
      </div>

      {/* Responsive 2-Column Connections Card Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {filtered.map((agent) => (
          <div
            key={agent.id}
            className={`nexus-card rounded-2xl p-5 flex flex-col justify-between gap-4 ${
              !agent.enabled ? 'opacity-75' : ''
            }`}
          >
            <div className="space-y-4">
              {/* Top Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <AgentAvatar code={agent.logoCode} color={agent.accentColor} size="lg" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="text-sm font-semibold text-text-primary truncate">{agent.name}</h2>
                      <span className="text-xs font-mono text-text-secondary">@{agent.slug}</span>
                      {!agent.enabled && (
                        <>
                          <span aria-hidden="true" className="text-border-strong">·</span>
                          <span className="text-xs text-text-secondary">{t(language, 'Desativada', 'Disabled')}</span>
                        </>
                      )}
                    </div>
                    <div className="text-xs text-text-secondary flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                      <span>{agent.provider}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-text-primary">{agent.model}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <IntegrationIcon type={agent.integrationType} className="w-3 h-3" />
                        <span>{agent.integrationType}</span>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="shrink-0">
                  <StatusText status={agent.status} language={language} />
                </div>
              </div>

              {/* Technical Specifications */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-border-subtle text-xs">
                <div className="min-w-0">
                  <div className="text-[11px] text-text-secondary inline-flex items-center gap-1.5">
                    <Terminal className="w-3 h-3 text-accent-light shrink-0" />
                    <span>{t(language, 'Executável / Argumentos', 'Executable / Arguments')}</span>
                  </div>
                  <div className="font-mono text-[11px] text-text-primary truncate mt-1">
                    {agent.executablePath || '—'} {agent.customArgs}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-text-secondary inline-flex items-center gap-1.5">
                    <FolderOpen className="w-3 h-3 text-accent-light shrink-0" />
                    <span>{t(language, 'Diretório / Autenticação', 'Working dir / Auth')}</span>
                  </div>
                  <div className="text-[11px] text-text-primary truncate mt-1">
                    {agent.workingDirectory || 'Workspace padrão'} · {agent.authMethod}
                  </div>
                </div>
                <div className="sm:col-span-2 min-w-0">
                  <div className="text-[11px] text-text-secondary inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3 h-3 text-status-success shrink-0" />
                    <span>{t(language, 'Permissões concedidas', 'Granted permissions')}</span>
                  </div>
                  <div className="text-[11px] text-text-primary mt-1">
                    {agent.permissions.map((p) => PERMISSION_LABELS[language][p]).join(' · ')}
                  </div>
                </div>
              </div>

              {(testMessages[agent.id] || agent.lastError) && (
                <div className="text-xs px-3 py-2 rounded-xl bg-bg-primary border border-border-subtle text-text-secondary flex items-center gap-2">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${agent.isSimulated ? 'text-status-warning' : 'text-accent-light'}`}
                  />
                  <span className="leading-relaxed">{testMessages[agent.id] ?? agent.lastError}</span>
                </div>
              )}
            </div>

            {/* Footer Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border-subtle">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTest(agent)}
                  disabled={testingId === agent.id}
                  className="h-8 px-3 rounded-lg border border-border-subtle bg-bg-primary text-xs font-medium text-text-primary hover:border-border-strong hover:bg-surface inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-accent-light" />
                  <span>
                    {testingId === agent.id
                      ? t(language, 'Testando...', 'Testing...')
                      : t(language, 'Testar conexão', 'Test connection')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateAgent(agent.id, {
                      isSimulated: !agent.isSimulated,
                      enabled: true,
                    })
                  }
                  className="h-8 px-3 rounded-lg border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-surface transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {agent.isSimulated
                    ? t(language, 'Mudar p/ contrato real', 'Switch to real contract')
                    : t(language, 'Usar em Simulação', 'Use in Simulation')}
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void updateAgent(agent.id, { enabled: !agent.enabled })}
                  className="h-8 px-2.5 rounded-lg border border-border-subtle text-xs text-text-secondary hover:text-text-primary hover:bg-surface transition-colors whitespace-nowrap cursor-pointer"
                >
                  {agent.enabled ? t(language, 'Desativar', 'Disable') : t(language, 'Ativar', 'Enable')}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(agent)}
                  aria-label={`${t(language, 'Editar', 'Edit')} ${agent.name}`}
                  className="h-8 w-8 rounded-lg border border-border-subtle flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void deleteAgent(agent.id)}
                  aria-label={`${t(language, 'Remover', 'Remove')} ${agent.name}`}
                  className="h-8 w-8 rounded-lg border border-border-subtle flex items-center justify-center text-text-secondary hover:text-status-error hover:bg-surface transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Connection Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="connection-modal-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl nexus-card p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl nexus-icon-box flex items-center justify-center text-accent-light">
                  <PlugZap className="w-4 h-4" />
                </span>
                <h2 id="connection-modal-title" className="text-base font-semibold text-text-primary">
                  {editingId
                    ? t(language, 'Editar conexão de agente', 'Edit agent connection')
                    : t(language, 'Cadastrar nova conexão / agente personalizado', 'Register new connection / custom agent')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={t(language, 'Fechar', 'Close')}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && <p className="text-xs text-status-error">{formError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="conn-name" className="text-xs text-text-secondary">{t(language, 'Nome', 'Name')} *</label>
                <input
                  id="conn-name"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Architect CLI Custom"
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-slug" className="text-xs text-text-secondary">{t(language, 'Menção (@slug)', 'Mention (@slug)')}</label>
                <input
                  id="conn-slug"
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="Ex: Architect"
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-provider" className="text-xs text-text-secondary">{t(language, 'Fornecedor', 'Provider')}</label>
                <input
                  id="conn-provider"
                  value={form.provider}
                  onChange={(e) => setForm({ ...form, provider: e.target.value })}
                  placeholder="OpenAI, Anthropic, Local..."
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-model" className="text-xs text-text-secondary">{t(language, 'Modelo', 'Model')}</label>
                <input
                  id="conn-model"
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder="Ex: qwen3-coder, codex-1"
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-type" className="text-xs text-text-secondary">{t(language, 'Tipo de integração', 'Integration type')}</label>
                <select
                  id="conn-type"
                  value={form.integrationType}
                  onChange={(e) => setForm({ ...form, integrationType: e.target.value as IntegrationType })}
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                >
                  {INTEGRATION_TYPES.map((it) => (
                    <option key={it} value={it}>{it}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-auth" className="text-xs text-text-secondary">{t(language, 'Método de autenticação', 'Auth method')}</label>
                <select
                  id="conn-auth"
                  value={form.authMethod}
                  onChange={(e) => setForm({ ...form, authMethod: e.target.value as AuthMethod })}
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                >
                  {AUTH_METHODS.map((am) => (
                    <option key={am.value} value={am.value}>
                      {language === 'pt-BR' ? am.pt : am.en}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-exec" className="text-xs text-text-secondary">{t(language, 'Caminho do executável', 'Executable path')}</label>
                <input
                  id="conn-exec"
                  value={form.executablePath}
                  onChange={(e) => setForm({ ...form, executablePath: e.target.value })}
                  placeholder="C:\Tools\agent-cli.exe"
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-args" className="text-xs text-text-secondary">{t(language, 'Argumentos personalizados', 'Custom arguments')}</label>
                <input
                  id="conn-args"
                  value={form.customArgs}
                  onChange={(e) => setForm({ ...form, customArgs: e.target.value })}
                  placeholder="--format jsonl"
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-cwd" className="text-xs text-text-secondary">{t(language, 'Diretório de trabalho', 'Working directory')}</label>
                <input
                  id="conn-cwd"
                  value={form.workingDirectory}
                  onChange={(e) => setForm({ ...form, workingDirectory: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs font-mono text-text-primary"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="conn-spec" className="text-xs text-text-secondary">{t(language, 'Especialidade', 'Specialty')}</label>
                <input
                  id="conn-spec"
                  value={form.specialty}
                  onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                  placeholder={t(language, 'Ex: Auditoria de Segurança e Testes', 'e.g. Security Audit & Testing')}
                  className="w-full h-9 px-3 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary"
                />
              </div>
            </div>

            {/* Real vs Simulation explicit mode selector */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-bg-primary border border-border-subtle cursor-pointer">
              <input
                type="checkbox"
                checked={form.isSimulated}
                onChange={(e) => setForm({ ...form, isSimulated: e.target.checked })}
                className="mt-0.5 accent-accent"
              />
              <div className="text-xs">
                <div className="font-medium text-text-primary">
                  {t(language, 'Executar com adaptador de Simulação (modo Web Demo)', 'Run with Simulation adapter (Web Demo mode)')}
                </div>
                <div className="text-text-secondary mt-0.5">
                  {t(
                    language,
                    'Quando desmarcado, o sistema usa o contrato real (CLI/API/SDK) e nunca simula sucesso sem conexão real.',
                    'When unchecked, the system uses the real adapter contract and never fakes success without a real connection.'
                  )}
                </div>
              </div>
            </label>

            {/* Granular Permissions */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-text-secondary">
                {t(language, 'Permissões granulares (menor privilégio)', 'Granular permissions (least privilege)')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ALL_PERMISSIONS.map((perm) => (
                  <label
                    key={perm}
                    className="flex items-center gap-2 p-2 rounded-xl bg-bg-primary border border-border-subtle text-xs text-text-primary cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.permissions.includes(perm)}
                      onChange={() => togglePermission(perm)}
                      className="accent-accent"
                    />
                    <span className="truncate">{PERMISSION_LABELS[language][perm]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
              >
                {t(language, 'Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-accent text-white text-xs font-medium hover:bg-accent/90 cursor-pointer"
              >
                {t(language, 'Salvar conexão', 'Save connection')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
