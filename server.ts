import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import type { WsEvent } from './src/types/nexus';
import { CentralOrchestrator } from './server/orchestration/engine';
import { nexusStore } from './server/persistence/store';
import { createApiRouter } from './server/routes/api';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const broadcast = (event: WsEvent) => {
    const serialized = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const orchestrator = new CentralOrchestrator(broadcast);

  wss.on('connection', (socket) => {
    const initEvent: WsEvent = {
      type: 'state:init',
      payload: nexusStore.getSnapshot(),
    };
    socket.send(JSON.stringify(initEvent));

    socket.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.type === 'chat:send' && parsed.payload) {
          await orchestrator.handleUserMessage(parsed.payload);
        } else if (parsed?.type === 'chat:cancel' && parsed.conversationId) {
          orchestrator.cancelConversation(parsed.conversationId);
        } else if (parsed?.type === 'state:request') {
          socket.send(JSON.stringify({ type: 'state:init', payload: nexusStore.getSnapshot() }));
        }
      } catch {
        // Ignore malformed client frames safely
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      product: 'Cypreste AI Nexus',
      environment: nexusStore.getSnapshot().environment,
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cypreste AI Nexus listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Cypreste AI Nexus server:', err);
  process.exit(1);
});
