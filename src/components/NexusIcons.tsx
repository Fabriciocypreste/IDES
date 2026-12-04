import {
  Bot,
  Boxes,
  Compass,
  Cpu,
  Globe,
  MessageSquare,
  Network,
  Puzzle,
  Scale,
  SearchCheck,
  Swords,
  Terminal,
  Users,
  Video,
  Wrench,
  Handshake,
} from 'lucide-react';
import type { CollaborationMode, IntegrationType } from '../types/nexus';

export function NexusBrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <span
      className={`${className} rounded-xl nexus-icon-box flex items-center justify-center shrink-0 text-accent-light`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4" stroke="currentColor" strokeWidth="1.9">
        <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
        <circle cx="5.5" cy="6.5" r="1.9" />
        <circle cx="18.5" cy="6.5" r="1.9" />
        <circle cx="5.5" cy="17.5" r="1.9" />
        <circle cx="18.5" cy="17.5" r="1.9" />
        <path d="M7.2 7.8L10 10.3M16.8 7.8L14 10.3M7.2 16.2L10 13.7M16.8 16.2L14 13.7" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function ModeIcon({ mode, className = 'w-3.5 h-3.5' }: { mode: CollaborationMode; className?: string }) {
  switch (mode) {
    case 'conversation':
      return <MessageSquare className={className} />;
    case 'team':
      return <Users className={className} />;
    case 'debate':
      return <Scale className={className} />;
    case 'review':
      return <SearchCheck className={className} />;
    case 'battle':
      return <Swords className={className} />;
    case 'consensus':
      return <Handshake className={className} />;
    case 'autonomous':
      return <Cpu className={className} />;
    case 'meeting':
      return <Video className={className} />;
    default:
      return <Compass className={className} />;
  }
}

export function IntegrationIcon({
  type,
  className = 'w-3.5 h-3.5',
}: {
  type: IntegrationType;
  className?: string;
}) {
  switch (type) {
    case 'CLI':
      return <Terminal className={className} />;
    case 'API':
      return <Globe className={className} />;
    case 'SDK':
      return <Boxes className={className} />;
    case 'MCP':
      return <Network className={className} />;
    case 'Extension':
      return <Puzzle className={className} />;
    case 'Custom':
      return <Wrench className={className} />;
    default:
      return <Bot className={className} />;
  }
}
