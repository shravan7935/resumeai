import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { metrics, serverStartTime } from '../utils/metrics';

export function getHealth(req: AuthenticatedRequest, res: Response): void {
  const uptimeSeconds = Math.floor((Date.now() - serverStartTime) / 1000);
  res.json({
    status: 'ok',
    service: 'ResumeAI Backend',
    version: '1.0.0',
    uptimeSeconds,
    time: new Date().toISOString(),
    requestId: req.requestId,
    metrics: {
      totalRequests: metrics.totalRequests,
      successfulAnalyses: metrics.successfulAnalyses,
      successfulJobMatches: metrics.successfulJobMatches,
      successfulBulletRewrites: metrics.successfulBulletRewrites,
      successfulCoverLetters: metrics.successfulCoverLetters,
      failedRequests: metrics.failedRequests,
      geminiRetries: metrics.geminiRetries,
      geminiTimeouts: metrics.geminiTimeouts,
      rateLimitHits: metrics.rateLimitHits,
    },
  });
}
