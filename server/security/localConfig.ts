import crypto from 'crypto';

export interface LocalSecurityConfig {
  host: string;
  port: number;
  isDesktopLocal: boolean;
  localAuthToken: string | null;
  allowedOrigins: string[];
}

/**
 * Resolves server host binding and local service authentication policy.
 * - Desktop / Local mode defaults to 127.0.0.1 and enforces an ephemeral or configured local bearer token.
 * - Cloud preview container binds 0.0.0.0 when NEXUS_HOST is not explicitly restricted.
 */
export function resolveLocalSecurityConfig(env: NodeJS.ProcessEnv = process.env): LocalSecurityConfig {
  const isDesktopLocal = env.NEXUS_RUNTIME === 'desktop';
  const port = Number(env.PORT || 3000);
  const host = env.NEXUS_HOST || (isDesktopLocal ? '127.0.0.1' : '0.0.0.0');

  // If running in desktop mode without an explicit token, generate a per-process ephemeral secret
  // (handed securely to the Electron renderer exclusively through preload IPC).
  const envToken = env.NEXUS_LOCAL_AUTH_TOKEN?.trim() || null;
  const localAuthToken = envToken || (isDesktopLocal ? crypto.randomBytes(32).toString('hex') : null);

  const allowedOrigins = [
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
  ];
  if (env.APP_URL) {
    allowedOrigins.push(env.APP_URL.replace(/\/$/, ''));
  }

  return {
    host,
    port,
    isDesktopLocal,
    localAuthToken,
    allowedOrigins,
  };
}
