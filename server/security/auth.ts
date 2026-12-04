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

/**
 * Extracts local service authentication tokens strictly from HTTP headers.
 * Query-string credentials (?token=...) are explicitly NOT supported so secrets
 * can never leak into browser history, proxy logs, or Referer headers.
 */
export function extractRequestToken(req: Pick<http.IncomingMessage, 'headers'>): string | null {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  const customHeader = req.headers['x-nexus-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  return null;
}

export function hasUrlTokenParameter(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, 'http://localhost');
    return (
      parsed.searchParams.has('token') ||
      parsed.searchParams.has('access_token') ||
      parsed.searchParams.has('auth')
    );
  } catch {
    return false;
  }
}

export function isOriginAuthorized(
  req: Pick<http.IncomingMessage, 'headers'>,
  config: LocalSecurityConfig
): { authorized: boolean; reason?: string } {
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

export function verifyTokenValue(
  provided: string | null | undefined,
  config: LocalSecurityConfig
): { authorized: boolean; reason?: string } {
  if (!config.localAuthToken) {
    return { authorized: true };
  }
  if (!provided || !timingSafeEquals(provided.trim(), config.localAuthToken)) {
    return { authorized: false, reason: 'Token de autenticação local ausente ou inválido.' };
  }
  return { authorized: true };
}

export function isAuthorizedRequest(
  req: Pick<http.IncomingMessage, 'headers' | 'url'>,
  config: LocalSecurityConfig
): { authorized: boolean; reason?: string } {
  if (hasUrlTokenParameter(req.url)) {
    return {
      authorized: false,
      reason: 'Credenciais em parâmetros de URL são proibidas. Utilize o cabeçalho Authorization: Bearer.',
    };
  }

  const originCheck = isOriginAuthorized(req, config);
  if (!originCheck.authorized) {
    return originCheck;
  }

  const tokenCheck = verifyTokenValue(extractRequestToken(req), config);
  if (!tokenCheck.authorized) {
    return tokenCheck;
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
