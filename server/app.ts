import express, { Request, Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getServerConfig } from './config/env';
import { validateGeminiConfig } from './geminiService';
import {
  requestCorrelationMiddleware,
  securityHeadersMiddleware,
} from './middleware/securityHeaders';
import { createApiRouter } from './routes/apiRoutes';
import { rateLimitRepository } from './repositories/rateLimitRepository';
import { lockRepository } from './repositories/lockRepository';
import { analysisCacheRepository } from './repositories/analysisCacheRepository';
import { notificationWorker } from './services/notificationWorker';

const cfg = getServerConfig();

const geminiConfig = validateGeminiConfig();
if (!geminiConfig.isValid) {
  console.warn(`[ResumeAI Server] WARNING: ${geminiConfig.message}`);
} else {
  console.log(`[ResumeAI Server] ${geminiConfig.message} (Model: ${geminiConfig.model})`);
}

export const app = express();

app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(requestCorrelationMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(createApiRouter());

if (!cfg.isTest) {
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    rateLimitRepository.cleanupExpired(now);
    lockRepository.cleanupExpired(now);
    analysisCacheRepository.cleanupExpired(now);
  }, 5 * 60 * 1000);

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

export async function startServer() {
  const runtimeCfg = getServerConfig();

  if (!runtimeCfg.isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  notificationWorker.start();

  app.listen(runtimeCfg.port, '0.0.0.0', () => {
    console.log(
      `ResumeAI production server ready on http://0.0.0.0:${runtimeCfg.port} [mode=${process.env.NODE_ENV || 'development'}]`
    );
  });
}
