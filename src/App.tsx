import { NexusProvider, useNexus } from './stores/useNexusStore';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { DashboardPage } from './pages/DashboardPage';
import { ChatWorkspace } from './features/chat/ChatWorkspace';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { AgentsPage } from './features/agents/AgentsPage';
import { ConnectionsPage } from './features/connections/ConnectionsPage';
import { TasksKanbanPage } from './features/tasks/TasksKanbanPage';
import { MemoryPage } from './features/memory/MemoryPage';
import { FilesPage } from './pages/FilesPage';
import { TerminalsPage } from './pages/TerminalsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';

function ActiveScreen() {
  const { loading, error, activeNav, refreshState } = useNexus();

  if (loading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-bg-primary text-text-primary gap-2">
        <div className="text-sm font-semibold tracking-tight">Cypreste AI Nexus</div>
        <div className="text-xs text-text-secondary">Carregando workspace e orquestrador...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-bg-primary text-text-primary p-6 text-center space-y-3">
        <div className="text-sm font-semibold text-status-error">{error}</div>
        <button
          type="button"
          onClick={() => void refreshState()}
          className="h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <WorkspaceLayout>
      {activeNav === 'dashboard' && <DashboardPage />}
      {activeNav === 'chat' && <ChatWorkspace />}
      {activeNav === 'projects' && <ProjectsPage />}
      {activeNav === 'agents' && <AgentsPage />}
      {activeNav === 'connections' && <ConnectionsPage />}
      {activeNav === 'tasks' && <TasksKanbanPage />}
      {activeNav === 'memory' && <MemoryPage />}
      {activeNav === 'files' && <FilesPage />}
      {activeNav === 'terminals' && <TerminalsPage />}
      {activeNav === 'reports' && <ReportsPage />}
      {activeNav === 'settings' && <SettingsPage />}
    </WorkspaceLayout>
  );
}

export default function App() {
  return (
    <NexusProvider>
      <ActiveScreen />
    </NexusProvider>
  );
}
