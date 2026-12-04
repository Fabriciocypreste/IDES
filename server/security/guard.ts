import path from 'path';
import type { PermissionKey } from '../../src/types/nexus';
import { enforcePermissionBoundary } from '../../src/orchestrator/routing';

const SENSITIVE_PATTERNS = [
  /(sk-[a-zA-Z0-9_-]{12,})/g,
  /(ghp_[a-zA-Z0-9]{12,})/g,
  /(AIza[a-zA-Z0-9_-]{16,})/g,
  /(Bearer\s+[a-zA-Z0-9._-]{12,})/gi,
  /(x-nexus-token\s*[:=]\s*['"]?[a-zA-Z0-9._-]{8,}['"]?)/gi,
  /(api[_-]?key\s*[:=]\s*['"]?[a-zA-Z0-9._-]{8,}['"]?)/gi,
  /([?&](?:token|access_token|api_key|auth)=[^&\s]+)/gi,
];

const DANGEROUS_COMMAND_PATTERNS = [
  /rm\s+-rf/i,
  /del\s+\/f/i,
  /format\s+[a-z]:/i,
  /curl\s+.*\|\s*(sh|bash)/i,
  /powershell.*-enc/i,
  /sudo\s+/i,
  /;\s*rm\b/i,
  /&&\s*rm\b/i,
];

export function redactSecrets(input: string): string {
  let output = input;
  for (const pattern of SENSITIVE_PATTERNS) {
    output = output.replace(pattern, '[REDACTED_CREDENTIAL]');
  }
  return output;
}

export function validateSafePath(baseDir: string, targetPath: string): { valid: boolean; resolved?: string; reason?: string } {
  if (!baseDir || !targetPath) {
    return { valid: false, reason: 'Base directory and target path are required.' };
  }
  if (targetPath.includes('\0')) {
    return { valid: false, reason: 'Null byte detected in path.' };
  }
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, targetPath);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    return { valid: false, reason: 'Path escapes authorized workspace directory.' };
  }
  return { valid: true, resolved };
}

export function validateCommandInput(command: string): { valid: boolean; reason?: string } {
  const trimmed = command.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Command cannot be empty.' };
  }
  for (const pattern of DANGEROUS_COMMAND_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { valid: false, reason: 'Blocked potentially destructive or unvalidated shell expression.' };
    }
  }
  return { valid: true };
}

export function sanitizeText(value: unknown, maxLength = 8000): string {
  if (typeof value !== 'string') return '';
  return redactSecrets(value.trim().slice(0, maxLength));
}

export function verifyAgentActionPermission(params: {
  agentPermissions: PermissionKey[];
  projectPermissions: PermissionKey[];
  action: PermissionKey;
  triggeredByPeerAgent?: boolean;
}) {
  return enforcePermissionBoundary({
    targetAgentPermissions: params.agentPermissions,
    projectPermissions: params.projectPermissions,
    requestedAction: params.action,
    elevatedByPeerMessage: params.triggeredByPeerAgent,
  });
}
