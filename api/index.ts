import { app } from '../server/app';

/**
 * Vercel Serverless Function entrypoint forwarding `/api/*` requests into Express.
 * Restores the original `/api/...` pathname when rewritten via `?__vercel_api_path=...`.
 */
export default function vercelApiHandler(req: any, res: any) {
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

  return app(req, res);
}
