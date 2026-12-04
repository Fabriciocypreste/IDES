import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import type { WsEvent } from './src/types/nexus';
import { CentralOrchestrator } from './server/orchestration/engine';
import { nexusStore } from './server/persistence/store';
import { createApiRouter } from './server/routes/api';
import {
  createLocalAuthMiddleware,
  extractRequestToken,
  hasUrlTokenParameter,
  isOriginAuthorized,
  verifyTokenValue,
} from './server/security/auth';
import { resolveLocalSecurityConfig } from './server/security/localConfig';
import { validateWsClientFrame } from './server/security/schemas';

const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const securityConfig = resolveLocalSecurityConfig();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const authenticatedWsClients = new Set<WebSocket>();
  const sseClients = new Set<express.Response>();

  const broadcast = (event: WsEvent) => {
    const serialized = JSON.stringify(event);

    for (const client of authenticatedWsClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }

    const ssePayload = `data: ${serialized}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(ssePayload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  // Broadcast persistence health transitions (error, retry, recovery) so failures are never silent
  nexusStore.onPersistenceEvent((evt) => {
    if (evt.type === 'persistence:saved') return;
    broadcast({ type: 'persistence:status', payload: evt.health });
    if (evt.type === 'persistence:error' || evt.type === 'persistence:retrying' || evt.type === 'persistence:recovered') {
      console.warn(`[Persistence] ${evt.type}: ${evt.message}`);
      broadcast({
        type: 'audit:created',
        payload: {
          id: `audit-${crypto.randomUUID().slice(0, 8)}`,
          projectId: null,
          timestamp: new Date().toISOString(),
          actor: 'Persistence Store',
          action: evt.type,
          severity: evt.type === 'persistence:recovered' ? 'info' : evt.type === 'persistence:retrying' ? 'warning' : 'error',
          details: evt.message,
        },
      });
    }
  });

  const orchestrator = new CentralOrchestrator(broadcast);

  wss.on('connection', (socket, req) => {
    // Reject credentials placed in URL query strings immediately
    if (hasUrlTokenParameter(req.url)) {
      socket.send(
        JSON.stringify({
          type: 'ws:error',
          payload: { message: 'Credenciais em parâmetros de URL são proibidas. Use auth:hello ou cabeçalho Authorization.' },
        } satisfies WsEvent)
      );
      socket.close(4401, 'URL credentials prohibited');
      return;
    }

    // Validate Origin header on handshake
    const originCheck = isOriginAuthorized(req, securityConfig);
    if (!originCheck.authorized) {
      socket.send(
        JSON.stringify({
          type: 'ws:error',
          payload: { message: originCheck.reason ?? 'Origem não autorizada.' },
        } satisfies WsEvent)
      );
      socket.close(4403, 'Origin forbidden');
      return;
    }

    const headerToken = extractRequestToken(req);
    const requiresToken = Boolean(securityConfig.localAuthToken);
    let isAuthenticated = !requiresToken || verifyTokenValue(headerToken, securityConfig).authorized;
    let authTimer: ReturnType<typeof setTimeout> | null = null;

    const completeAuth = () => {
      isAuthenticated = true;
      if (authTimer) {
        clearTimeout(authTimer);
        authTimer = null;
      }
      authenticatedWsClients.add(socket);
      socket.send(JSON.stringify({ type: 'auth:ok', payload: { authenticated: true } } satisfies WsEvent));
      socket.send(
        JSON.stringify({
          type: 'state:init',
          payload: nexusStore.getSnapshot(),
        } satisfies WsEvent)
      );
    };

    if (isAuthenticated) {
      completeAuth();
    } else {
      // Browser WebSockets cannot send custom Authorization headers: allow a 5s in-band auth:hello handshake
      authTimer = setTimeout(() => {
        if (!isAuthenticated && socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify({
              type: 'ws:error',
              payload: { message: 'Tempo limite de autenticação WebSocket expirado.' },
            } satisfies WsEvent)
          );
          socket.close(4401, 'Auth timeout');
        }
      }, 5000);
    }

    socket.on('close', () => {
      if (authTimer) {
        clearTimeout(authTimer);
        authTimer = null;
      }
      authenticatedWsClients.delete(socket);
    });

    socket.on('message', async (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        socket.send(
          JSON.stringify({
            type: 'ws:error',
            payload: { message: 'JSON malformado no frame WebSocket.' },
          } satisfies WsEvent)
        );
        return;
      }

      const validated = validateWsClientFrame(parsed);
      if (!validated.ok || !validated.data) {
        socket.send(
          JSON.stringify({
            type: 'ws:error',
            payload: {
              message: validated.errors?.[0] ?? 'Frame WebSocket inválido.',
              details: validated.errors,
            },
          } satisfies WsEvent)
        );
        return;
      }

      const frame = validated.data;

      // Enforce in-band authentication before allowing any operational frame
      if (!isAuthenticated) {
        if (frame.type !== 'auth:hello') {
          socket.send(
            JSON.stringify({
              type: 'ws:error',
              payload: { message: 'Autenticação necessária. Envie o frame auth:hello antes de operar.' },
            } satisfies WsEvent)
          );
          socket.close(4401, 'Unauthorized');
          return;
        }
        const tokenCheck = verifyTokenValue(frame.token, securityConfig);
        if (!tokenCheck.authorized) {
          socket.send(
            JSON.stringify({
              type: 'ws:error',
              payload: { message: tokenCheck.reason ?? 'Token inválido.' },
            } satisfies WsEvent)
          );
          socket.close(4401, 'Invalid token');
          return;
        }
        completeAuth();
        return;
      }

      if (frame.type === 'auth:hello') {
        socket.send(JSON.stringify({ type: 'auth:ok', payload: { authenticated: true } } satisfies WsEvent));
        return;
      }

      try {
        if (frame.type === 'chat:send') {
          await orchestrator.handleUserMessage({
            conversationId: frame.payload.conversationId,
            content: frame.payload.content,
            attachments: frame.payload.attachments as any[],
            targetAgentIds: frame.payload.targetAgentIds,
            conflictStrategy: frame.payload.conflictStrategy,
          });
        } else if (frame.type === 'chat:cancel') {
          orchestrator.cancelConversation(frame.conversationId, 'user');
        } else if (frame.type === 'approval:decision') {
          const resolved = orchestrator.resolveApproval(frame.approvalId, frame.decision);
          if (!resolved) {
            socket.send(
              JSON.stringify({
                type: 'ws:error',
                payload: { message: 'Solicitação de aprovação não encontrada.' },
              } satisfies WsEvent)
            );
          }
        } else if (frame.type === 'state:request') {
          socket.send(JSON.stringify({ type: 'state:init', payload: nexusStore.getSnapshot() }));
        }
      } catch (err) {
        socket.send(
          JSON.stringify({
            type: 'ws:error',
            payload: { message: err instanceof Error ? err.message : 'Erro ao processar evento WebSocket.' },
          } satisfies WsEvent)
        );
      }
    });
  });

  // Public health endpoint (never exposes auth tokens)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      product: 'Cypreste AI Nexus',
      runtimeMode: securityConfig.isDesktopLocal ? 'desktop' : 'web_cloud_demo',
      localAuthRequired: Boolean(securityConfig.localAuthToken),
      bindHost: securityConfig.host,
      environment: nexusStore.getSnapshot().environment,
      persistence: nexusStore.getPersistenceHealth(),
      transports: {
        websocket: authenticatedWsClients.size,
        sse: sseClients.size,
      },
    });
  });

  // Apply local service authentication guard to all /api endpoints (header-only Bearer/x-nexus-token)
  app.use('/api', createLocalAuthMiddleware(securityConfig));

  // Authenticated Server-Sent Events stream (clients connect via fetch stream with Authorization header)
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`data: ${JSON.stringify({ type: 'state:init', payload: nexusStore.getSnapshot() })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  app.use('/api', createApiRouter(orchestrator, broadcast));

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(securityConfig.port, securityConfig.host, () => {
    console.log(
      `Cypreste AI Nexus listening on http://${securityConfig.host === '0.0.0.0' ? 'localhost' : securityConfig.host}:${securityConfig.port} (mode=${securityConfig.isDesktopLocal ? 'desktop' : 'web_cloud_demo'}, localAuth=${Boolean(securityConfig.localAuthToken)})`
    );
  });

  // Flush pending atomic persistence writes cleanly on shutdown
  const shutdown = async () => {
    await nexusStore.flush();
    nexusStore.dispose();
    server.close(() => process.exit(0));
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Cypreste AI Nexus server:', err);
  process.exit(1);
});
