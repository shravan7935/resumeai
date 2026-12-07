import crypto from 'crypto';
import { createRequire } from 'module';

let cachedAppPromise: Promise<any> | null = null;
const nodeRequire = createRequire(import.meta.url);

async function getExpressApp() {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      try {
        const bundled = nodeRequire('./_bundle/app.cjs');
        if (bundled?.app) {
          return bundled.app;
        }
      } catch {
        // Fallback to direct TypeScript/ESM import in local dev & Vitest
      }
      const mod = await import('../server/app');
      return mod.app;
    })().catch((err) => {
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

/**
 * Vercel Serverless Function entrypoint forwarding `/api/*` requests into Express.
 * Restores the original `/api/...` pathname when rewritten via `?__vercel_api_path=...`.
 */
export default async function vercelApiHandler(req: any, res: any) {
  if (typeof req?.url === 'string') {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const rewrittenPath = parsed.searchParams.get('__vercel_api_path');
      if (rewrittenPath !== null) {
        parsed.searchParams.delete('__vercel_api_path');
        const cleanedSubpath = rewrittenPath.replace(/^\/+/, '');
        const remainingQuery = parsed.searchParams.toString();
        req.url = `/api/${cleanedSubpath}${remainingQuery ? `?${remainingQuery}` : ''}`;
      }
    } catch {
      // Leave req.url intact if malformed
    }
  }

  try {
    const app = await getExpressApp();
    return app(req, res);
  } catch (err: any) {
    const requestId =
      (typeof req?.headers?.['x-request-id'] === 'string' && req.headers['x-request-id'].trim()) ||
      crypto.randomUUID();
    const errorCode =
      typeof err?.code === 'string' && err.code
        ? err.code
        : err instanceof Error
        ? err.name
        : 'UNKNOWN_INIT_ERROR';
    console.error(
      `[ResumeAI Vercel] [${requestId}] Serverless handler initialization failed (${errorCode}):`,
      err
    );
    if (res && !res.headersSent) {
      res.statusCode = 500;
      res.setHeader?.('Content-Type', 'application/json');
      res.setHeader?.('X-Request-Id', requestId);
      res.end(
        JSON.stringify({
          success: false,
          error: {
            code: 'SERVERLESS_INIT_FAILED',
            message: `Backend server failed to initialize on this runtime (${errorCode}).`,
          },
          requestId,
        })
      );
    }
  }
}
