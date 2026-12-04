/**
 * In-memory authentication session for Cypreste AI Nexus.
 * - Never persists credentials in localStorage, sessionStorage, cookies, or URLs.
 * - Never logs bearer tokens.
 * - In Electron Desktop (Windows 11), fetches the per-session ephemeral token
 *   exclusively from the sandboxed preload IPC bridge (`window.nexusDesktop.getLocalServiceAuth`).
 */

interface InMemoryAuthSession {
  bearerToken: string | null;
  apiBaseUrl: string;
  wsUrl: string | null;
  desktopBridgeAvailable: boolean;
  initialized: boolean;
}

const session: InMemoryAuthSession = {
  bearerToken: null,
  apiBaseUrl: '',
  wsUrl: null,
  desktopBridgeAvailable: false,
  initialized: false,
};

let initPromise: Promise<void> | null = null;

export async function bootstrapAuthSession(): Promise<void> {
  if (session.initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (typeof window !== 'undefined' && typeof window.nexusDesktop?.getLocalServiceAuth === 'function') {
        const handshake = await window.nexusDesktop.getLocalServiceAuth();
        if (handshake && typeof handshake.bearerToken === 'string' && handshake.bearerToken.trim()) {
          session.bearerToken = handshake.bearerToken.trim();
          session.apiBaseUrl = handshake.apiBaseUrl.replace(/\/$/, '');
          session.wsUrl = handshake.wsUrl;
          session.desktopBridgeAvailable = true;
        }
      }
    } catch {
      // Fall back to unauthenticated web preview mode when desktop IPC is unavailable
      session.desktopBridgeAvailable = false;
    } finally {
      session.initialized = true;
    }
  })();

  return initPromise;
}

export function setInMemoryAuthToken(token: string | null): void {
  session.bearerToken = token && token.trim() ? token.trim() : null;
}

export function clearAuthSession(): void {
  session.bearerToken = null;
  session.apiBaseUrl = '';
  session.wsUrl = null;
  session.desktopBridgeAvailable = false;
  session.initialized = false;
  initPromise = null;
}

export function getAuthToken(): string | null {
  return session.bearerToken;
}

export function isDesktopBridgeActive(): boolean {
  return session.desktopBridgeAvailable;
}

export function getAuthHeaders(): Record<string, string> {
  if (!session.bearerToken) return {};
  return { Authorization: `Bearer ${session.bearerToken}` };
}

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${session.apiBaseUrl}${normalized}`;
}

export function getWsUrl(): string {
  if (session.wsUrl) return session.wsUrl;
  if (typeof window === 'undefined') return 'ws://127.0.0.1:3000/ws';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
