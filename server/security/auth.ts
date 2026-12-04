import crypto from 'crypto';
import type express from 'express';
import type http from 'http';
import type { LocalSecurityConfig } from './localConfig';

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractRequestToken(req: Pick<http.IncomingMessage, 'headers' | 'url'>): string | null {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers['x-nexus-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const queryToken = parsed.searchParams.get('token');
      if (queryToken) return queryToken.trim();
    } catch {
      // Ignore malformed URLs
    }
  }
  return null;
}

export function isAuthorizedRequest(
  req: Pick<http.IncomingMessage, 'headers' | 'url'>,
  config: LocalSecurityConfig
): { authorized: boolean; reason?: string } {
  // Verify token whenever local service authentication is enabled
  if (config.localAuthToken) {
    const provided = extractRequestToken(req);
    if (!provided || !timingSafeEquals(provided, config.localAuthToken)) {
      return { authorized: false, reason: 'Token de autenticação local ausente ou inválido.' };
    }
  }

  // Verify Origin header if present on desktop localhost mode to block cross-site local requests
  const origin = req.headers['origin'];
  if (config.isDesktopLocal && typeof origin === 'string' && origin.length > 0) {
    const normalized = origin.replace(/\/$/, '');
    const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized);
    if (!isLoopback && !config.allowedOrigins.includes(normalized)) {
      return { authorized: false, reason: 'Origem não autorizada para o serviço local.' };
    }
  }

  return { authorized: true };
}

export function createLocalAuthMiddleware(config: LocalSecurityConfig): express.RequestHandler {
  return (req, res, next) => {
    // Health endpoint remains accessible for readiness probes without exposing secrets
    if (req.path === '/health') {
      next();
      return;
    }
    const check = isAuthorizedRequest(req, config);
    if (!check.authorized) {
      res.status(401).json({ error: check.reason || 'Unauthorized' });
      return;
    }
    next();
  };
}
