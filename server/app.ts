import express, { Request, Response } from 'express';
import path from 'path';
import {
  detectServerlessRuntime,
  getServerConfig,
  validateHttpSecurityConfig,
  validateStorageConfig,
} from './config/env';
import { validateGeminiConfig } from './geminiService';
import {
  corsMiddleware,
  requestCorrelationMiddleware,
  securityHeadersMiddleware,
} from './middleware/securityHeaders';
import { createApiRouter } from './routes/apiRoutes';
import { rateLimitRepository } from './repositories/rateLimitRepository';
import { getServiceAccountReadiness } from './repositories/firestoreClient';
import { lockRepository } from './repositories/lockRepository';
import { analysisCacheRepository } from './repositories/analysisCacheRepository';
import { notificationWorker } from './services/notificationWorker';
import { defaultResumeStorageProvider } from './services/resumeStorageService';

const cfg = getServerConfig();

const geminiConfig = validateGeminiConfig();
if (!geminiConfig.isValid) {
  console.warn(`[ResumeAI Server] WARNING: ${geminiConfig.message}`);
} else {
  console.log(`[ResumeAI Server] ${geminiConfig.message} (Model: ${geminiConfig.model})`);
}

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', cfg.trustProxy);
app.use(requestCorrelationMiddleware);
app.use(securityHeadersMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(createApiRouter());

if (!cfg.isTest && !detectServerlessRuntime().isServerless) {
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    rateLimitRepository.cleanupExpired(now);
    lockRepository.cleanupExpired(now);
    analysisCacheRepository.cleanupExpired(now);
    void defaultResumeStorageProvider.cleanupStaleTempFiles?.();
  }, 5 * 60 * 1000);

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

export async function startServer() {
  const runtimeCfg = getServerConfig();
  validateHttpSecurityConfig(runtimeCfg);
  validateStorageConfig(runtimeCfg);
  app.set('trust proxy', runtimeCfg.trustProxy);

  if (defaultResumeStorageProvider.checkWritable) {
    const storageProbe = await defaultResumeStorageProvider.checkWritable();
    if (!storageProbe.writable) {
      const msg = `[ResumeAI Server] FATAL: Private resume storage directory is not writable (${storageProbe.errorCode || 'UNKNOWN'}). Set RESUME_STORAGE_DIR to a writable persistent mount.`;
      if (runtimeCfg.isProduction) {
        throw new Error(msg);
      }
      console.warn(msg);
    }
  }

  if (runtimeCfg.isProduction) {
    if (!geminiConfig.isValid) {
      console.warn('[ResumeAI Server] ADVISORY: Production started without valid GEMINI_API_KEY.');
    }
    if (!(process.env.RESUME_STORAGE_DIR || '').trim()) {
      console.warn(
        '[ResumeAI Server] ADVISORY: RESUME_STORAGE_DIR is unset; using OS default storage directory. Configure an explicit persistent volume mount in production.'
      );
    }
    if (!runtimeCfg.diagnosticsToken) {
      console.warn(
        '[ResumeAI Server] ADVISORY: HEALTH_DIAGNOSTICS_TOKEN is unset; /api/health/diagnostics remains disabled.'
      );
    }
  }

  if (!runtimeCfg.isProduction) {
    const { createServer: createViteServer } = await import('vite');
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

  const saReadiness = await getServiceAccountReadiness();
  if (runtimeCfg.persistentStateMode === 'firestore' && saReadiness !== 'authenticated') {
    console.warn(
      `[ResumeAI Server] WARNING: PERSISTENT_STATE_MODE=firestore is configured, but Firebase service account readiness is "${saReadiness}". Download your service-account JSON to FIREBASE_SERVICE_ACCOUNT_JSON or set PERSISTENT_STATE_MODE=auto for local fallback.`
    );
  }

  app.listen(runtimeCfg.port, '0.0.0.0', () => {
    console.log(
      `ResumeAI production server ready on http://0.0.0.0:${runtimeCfg.port} [mode=${process.env.NODE_ENV || 'development'}]`
    );
  });
}
