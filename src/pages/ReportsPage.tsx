import { Download } from 'lucide-react';
import { useNexus } from '../stores/useNexusStore';
import { MODE_LABELS, t } from '../utils/i18n';

export function ReportsPage() {
  const { state, activeProject, language, showToast } = useNexus();

  if (!state || !activeProject) return null;

  const projectConversations = state.conversations.filter((c) => c.projectId === activeProject.id);
  const projectApprovals = state.approvals.filter((a) => a.projectId === activeProject.id);
  const projectLogs = state.auditLogs.filter((l) => !l.projectId || l.projectId === activeProject.id);

  const exportConversationMarkdown = (conversationId: string) => {
    const conv = state.conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const msgs = state.messages.filter((m) => m.conversationId === conversationId);
    const md = [
      `# ${conv.title}`,
      `- Projeto: ${activeProject.name}`,
      `- Modo: ${conv.mode}`,
      `- Exportado em: ${new Date().toISOString()}`,
      '',
      ...msgs.map(
        (m) =>
          `## ${m.senderName} (${m.metadata.modelUsed}) · ${m.messageType} · ${m.timestamp}\n\n${m.content}\n`
      ),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t(language, 'Relatório Markdown exportado.', 'Markdown report exported.'));
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      <div className="pb-4 border-b border-border-subtle">
        <h1 className="text-xl font-semibold text-text-primary">
          {t(language, 'Relatórios & Auditoria', 'Reports & Audit Trail')} · {activeProject.name}
        </h1>
        <p className="text-xs text-text-secondary mt-1">
          {t(
            language,
            'Exporte transcrições colaborativas em Markdown, revise decisões de aprovação e inspecione o registro de auditoria.',
            'Export collaborative Markdown transcripts, review approval decisions, and inspect the audit trail.'
          )}
        </p>
      </div>

      {/* Exportable Conversation Reports */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
        <div className="px-4 py-3 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-text-primary">
            {t(language, 'Relatórios de Conversas', 'Conversation Reports')}
          </h2>
        </div>
        <div className="divide-y divide-border-subtle">
          {projectConversations.map((conv) => {
            const count = state.messages.filter((m) => m.conversationId === conv.id).length;
            return (
              <div key={conv.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-text-primary truncate">{conv.title}</div>
                  <div className="text-xs text-text-secondary">
                    {MODE_LABELS[language][conv.mode].name} · {count} mensagens · Rodada {conv.currentRound}/{conv.maxRounds}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => exportConversationMarkdown(conv.id)}
                  className="h-8 px-3 rounded-lg border border-border-subtle bg-bg-primary text-xs font-medium text-text-primary hover:bg-surface inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-accent-light" />
                  <span>{t(language, 'Exportar .md', 'Export .md')}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Approvals History */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
        <div className="px-4 py-3 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-text-primary">
            {t(language, 'Histórico de Aprovações Humanas', 'Human Approval History')}
          </h2>
        </div>
        <div className="divide-y divide-border-subtle">
          {projectApprovals.length === 0 ? (
            <div className="p-4 text-xs text-text-secondary">
              {t(language, 'Nenhuma aprovação registrada neste projeto.', 'No approvals recorded in this project.')}
            </div>
          ) : (
            projectApprovals.map((a) => (
              <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-medium text-text-primary">{a.title}</div>
                  <div className="text-text-secondary">
                    {a.requestedByAgentName} · {a.actionType} · {a.targetPath || 'workspace'}
                  </div>
                </div>
                <span
                  className={`font-mono font-medium ${
                    a.status === 'approved'
                      ? 'text-status-success'
                      : a.status === 'rejected'
                        ? 'text-status-error'
                        : 'text-status-warning'
                  }`}
                >
                  {a.status}
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Audit Trail */}
      <section className="rounded-xl bg-bg-secondary border border-border-subtle overflow-hidden">
        <div className="px-4 py-3 border-b border-border-subtle">
          <h2 className="text-sm font-semibold text-text-primary">
            {t(language, 'Logs de Auditoria (credenciais ocultadas)', 'Audit Logs (credentials redacted)')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-primary text-text-secondary border-b border-border-subtle">
              <tr>
                <th className="px-4 py-2 font-medium">{t(language, 'Horário', 'Time')}</th>
                <th className="px-4 py-2 font-medium">{t(language, 'Ator', 'Actor')}</th>
                <th className="px-4 py-2 font-medium">{t(language, 'Ação', 'Action')}</th>
                <th className="px-4 py-2 font-medium">{t(language, 'Detalhes', 'Details')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {projectLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2 font-mono tabular-nums text-text-secondary whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="px-4 py-2 text-text-primary whitespace-nowrap">{log.actor}</td>
                  <td className="px-4 py-2 font-mono text-accent-light whitespace-nowrap">{log.action}</td>
                  <td className="px-4 py-2 text-text-secondary">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
