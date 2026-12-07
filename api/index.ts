import crypto from 'crypto';

let cachedAppPromise: Promise<any> | null = null;

async function getExpressApp() {
  if (!cachedAppPromise) {
    cachedAppPromise = import('../server/app')
      .then((mod) => mod.app)
      .catch((err) => {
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
  } catch (err) {
    const requestId =
      (typeof req?.headers?.['x-request-id'] === 'string' && req.headers['x-request-id'].trim()) ||
      crypto.randomUUID();
    console.error(`[ResumeAI Vercel] [${requestId}] Serverless handler initialization failed:`, err);
    if (res && !res.headersSent) {
      res.statusCode = 500;
      res.setHeader?.('Content-Type', 'application/json');
      res.setHeader?.('X-Request-Id', requestId);
      res.end(
        JSON.stringify({
          success: false,
          error: {
            code: 'SERVERLESS_INIT_FAILED',
            message: 'Backend server failed to initialize on this runtime.',
          },
          requestId,
        })
      );
    }
  }
}
