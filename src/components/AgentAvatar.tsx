import {
  AlertCircle,
  CheckCircle2,
  CircleOff,
  Download,
  KeyRound,
  Layers,
  Loader2,
} from 'lucide-react';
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
    size === 'sm'
      ? 'w-7 h-7 rounded-lg text-[10px]'
      : size === 'lg'
        ? 'w-11 h-11 rounded-xl text-sm'
        : 'w-9 h-9 rounded-xl text-xs';

  return (
    <div
      className={`${dims} flex items-center justify-center font-mono font-semibold shrink-0 select-none`}
      style={{
        backgroundColor: `${color}18`,
        border: `1px solid ${color}42`,
        boxShadow: `inset 0 1px 0 ${color}26`,
      }}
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

  const Icon =
    status === 'connected'
      ? CheckCircle2
      : status === 'working' || status === 'awaiting_response'
        ? Loader2
        : status === 'simulation'
          ? Layers
          : status === 'error'
            ? AlertCircle
            : status === 'auth_required'
              ? KeyRound
              : status === 'not_installed'
                ? Download
                : CircleOff;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className={`w-3.5 h-3.5 shrink-0 ${status === 'working' ? 'animate-spin' : ''}`} />
      <span>{STATUS_LABELS[language][status]}</span>
    </span>
  );
}
