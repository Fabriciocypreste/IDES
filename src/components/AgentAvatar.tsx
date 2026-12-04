import type { ConnectionStatus, Language } from '../types/nexus';
import { STATUS_LABELS } from '../utils/i18n';

export function AgentAvatar({
  code,
  color = '#528DCC',
  size = 'md',
}: {
  code: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'sm' ? 'w-6 h-6 text-[10px]' : size === 'lg' ? 'w-10 h-10 text-sm' : 'w-8 h-8 text-xs';

  return (
    <div
      className={`${dims} rounded-lg border border-border-subtle flex items-center justify-center font-mono font-semibold shrink-0 select-none bg-bg-primary text-text-primary`}
      style={{ boxShadow: `inset 0 0 0 1px ${color}40` }}
      aria-hidden="true"
    >
      <span style={{ color }}>{code.slice(0, 2).toUpperCase()}</span>
    </div>
  );
}

export function StatusText({
  status,
  language,
}: {
  status: ConnectionStatus;
  language: Language;
}) {
  const colorClass =
    status === 'connected'
      ? 'text-status-success'
      : status === 'working' || status === 'awaiting_response'
        ? 'text-accent-light'
        : status === 'simulation'
          ? 'text-status-warning'
          : status === 'error'
            ? 'text-status-error'
            : 'text-text-secondary';

  return <span className={`text-xs font-medium whitespace-nowrap ${colorClass}`}>{STATUS_LABELS[language][status]}</span>;
}
