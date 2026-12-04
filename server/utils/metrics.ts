import { ServerMetrics } from '../types';

export const serverStartTime = Date.now();

export const metrics: ServerMetrics = {
  totalRequests: 0,
  successfulAnalyses: 0,
  successfulJobMatches: 0,
  successfulBulletRewrites: 0,
  successfulCoverLetters: 0,
  failedRequests: 0,
  geminiRetries: 0,
  geminiTimeouts: 0,
  rateLimitHits: 0,
  errorsByCategory: {
    AUTH_ERROR: 0,
    VALIDATION_ERROR: 0,
    NOT_FOUND: 0,
    FORBIDDEN: 0,
    RATE_LIMITED: 0,
    GEMINI_ERROR: 0,
    GEMINI_TIMEOUT: 0,
    DATABASE_ERROR: 0,
    INTERNAL_ERROR: 0,
  },
};

export function recordMetricError(category: string): void {
  metrics.failedRequests++;
  if (!metrics.errorsByCategory[category]) {
    metrics.errorsByCategory[category] = 0;
  }
  metrics.errorsByCategory[category]++;
}
