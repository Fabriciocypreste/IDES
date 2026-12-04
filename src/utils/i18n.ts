import type {
  CollaborationMode,
  ConnectionStatus,
  Language,
  MemoryCategory,
  NavSection,
  PermissionKey,
  TaskColumn,
} from '../types/nexus';

export const NAV_LABELS: Record<Language, Record<NavSection, string>> = {
  'pt-BR': {
    dashboard: 'Dashboard',
    chat: 'Conversas',
    projects: 'Projetos',
    agents: 'Agentes',
    connections: 'Conexões',
    tasks: 'Tarefas',
    memory: 'Memória',
    files: 'Arquivos',
    terminals: 'Terminais',
    reports: 'Relatórios',
    settings: 'Configurações',
  },
  'en-US': {
    dashboard: 'Dashboard',
    chat: 'Conversations',
    projects: 'Projects',
    agents: 'Agents',
    connections: 'Connections',
    tasks: 'Tasks',
    memory: 'Memory',
    files: 'Files',
    terminals: 'Terminals',
    reports: 'Reports',
    settings: 'Settings',
  },
};

export const MODE_LABELS: Record<Language, Record<CollaborationMode, { name: string; desc: string }>> = {
  'pt-BR': {
    conversation: { name: 'Conversation Mode', desc: 'Conversa compartilhada entre os agentes selecionados.' },
    team: { name: 'Team Mode', desc: 'Distribuição de responsabilidades por especialidade.' },
    debate: { name: 'Debate Mode', desc: 'Propostas, contestação técnica e síntese argumentada.' },
    review: { name: 'Review Mode', desc: 'Um agente implementa e outros auditam em modo crítico.' },
    battle: { name: 'Battle Mode', desc: 'Soluções independentes comparadas por um avaliador.' },
    consensus: { name: 'Consensus Mode', desc: 'Recomendação consolidada registrando divergências.' },
    autonomous: { name: 'Autonomous Mode', desc: 'Execução em múltiplas etapas com aprovação humana.' },
    meeting: { name: 'Meeting Mode', desc: 'Reunião técnica em modo somente leitura.' },
  },
  'en-US': {
    conversation: { name: 'Conversation Mode', desc: 'Shared discussion among selected agents.' },
    team: { name: 'Team Mode', desc: 'Role-based responsibility delegation across specialists.' },
    debate: { name: 'Debate Mode', desc: 'Proposals, structured critiques, and synthesized conclusion.' },
    review: { name: 'Review Mode', desc: 'One agent implements while peers audit critically.' },
    battle: { name: 'Battle Mode', desc: 'Independent solutions evaluated side by side.' },
    consensus: { name: 'Consensus Mode', desc: 'Consolidated recommendation documenting divergences.' },
    autonomous: { name: 'Autonomous Mode', desc: 'Multi-step execution with human approval gates.' },
    meeting: { name: 'Meeting Mode', desc: 'Technical architecture meeting in read-only mode.' },
  },
};

export const STATUS_LABELS: Record<Language, Record<ConnectionStatus, string>> = {
  'pt-BR': {
    connected: 'Conectado',
    disconnected: 'Desconectado',
    working: 'Trabalhando',
    awaiting_response: 'Aguardando resposta',
    error: 'Erro',
    auth_required: 'Autenticação necessária',
    not_installed: 'Não instalado',
    simulation: 'Simulação',
  },
  'en-US': {
    connected: 'Connected',
    disconnected: 'Disconnected',
    working: 'Working',
    awaiting_response: 'Awaiting response',
    error: 'Error',
    auth_required: 'Auth required',
    not_installed: 'Not installed',
    simulation: 'Simulation',
  },
};

export const PERMISSION_LABELS: Record<Language, Record<PermissionKey, string>> = {
  'pt-BR': {
    chat_only: 'Somente conversa',
    read_files: 'Leitura de arquivos',
    write_files: 'Escrita de arquivos',
    run_commands: 'Execução de comandos',
    network_access: 'Acesso à rede',
    git: 'Git',
    install_deps: 'Instalação de dependências',
    publish: 'Publicação',
  },
  'en-US': {
    chat_only: 'Chat only',
    read_files: 'Read files',
    write_files: 'Write files',
    run_commands: 'Run commands',
    network_access: 'Network access',
    git: 'Git',
    install_deps: 'Install dependencies',
    publish: 'Publish',
  },
};

export const TASK_COLUMN_LABELS: Record<Language, Record<TaskColumn, string>> = {
  'pt-BR': {
    pending: 'Pendente',
    planning: 'Planejamento',
    in_progress: 'Em execução',
    in_review: 'Em revisão',
    testing: 'Em testes',
    awaiting_approval: 'Aguardando aprovação',
    done: 'Concluído',
    blocked: 'Bloqueado',
  },
  'en-US': {
    pending: 'Pending',
    planning: 'Planning',
    in_progress: 'In Progress',
    in_review: 'In Review',
    testing: 'Testing',
    awaiting_approval: 'Awaiting Approval',
    done: 'Done',
    blocked: 'Blocked',
  },
};

export const MEMORY_CATEGORY_LABELS: Record<Language, Record<MemoryCategory, string>> = {
  'pt-BR': {
    technical_decision: 'Decisão técnica',
    constraint: 'Restrição',
    architecture: 'Arquitetura',
    test_result: 'Resultado de teste',
    approved_solution: 'Solução aprovada',
    identified_issue: 'Problema identificado',
    pending_task: 'Tarefa pendente',
    change_history: 'Histórico de alterações',
    document: 'Documento',
    report: 'Relatório',
    preference: 'Preferência',
  },
  'en-US': {
    technical_decision: 'Technical decision',
    constraint: 'Constraint',
    architecture: 'Architecture',
    test_result: 'Test result',
    approved_solution: 'Approved solution',
    identified_issue: 'Identified issue',
    pending_task: 'Pending task',
    change_history: 'Change history',
    document: 'Document',
    report: 'Report',
    preference: 'Preference',
  },
};

export function t(lang: Language, pt: string, en: string): string {
  return lang === 'pt-BR' ? pt : en;
}
