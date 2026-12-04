import { app, startServer } from './server/app';
import {
  verifyFirebaseToken,
  verifyResumeOwnership,
  getAuthenticatedAnalysis,
  getAuthenticatedJobMatch,
} from './server/repositories/authRepository';
import {
  checkUserRateLimit,
  userAiRequestTimestamps,
} from './server/repositories/rateLimitRepository';
import {
  acquireOperationLock,
  releaseOperationLock,
  activeOperationLocks,
} from './server/repositories/lockRepository';
import { recentAnalysesCache } from './server/repositories/analysisCacheRepository';
import { hashString } from './server/utils/crypto';
import { metrics } from './server/utils/metrics';
import { synthesizeSkillGapAnalysis } from './server/services/skillGapEngine';
import {
  getGeminiModel,
  DEFAULT_GEMINI_MODEL,
  getGeminiClient,
  resetGeminiClient,
  normalizeInputText,
  safeParseJson,
  classifyGeminiError,
  callGeminiWithRetry as callGeminiServiceWithRetry,
  validateGeminiConfig,
} from './server/geminiService';

async function callGeminiWithRetry<T>(
  action: () => Promise<T>,
  requestId: string,
  maxRetries: number = 2
): Promise<T> {
  return callGeminiServiceWithRetry(action, requestId, maxRetries, () => {
    metrics.geminiRetries++;
  });
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export {
  app,
  startServer,
  verifyFirebaseToken,
  verifyResumeOwnership,
  getAuthenticatedAnalysis,
  getAuthenticatedJobMatch,
  normalizeInputText,
  checkUserRateLimit,
  acquireOperationLock,
  releaseOperationLock,
  hashString,
  safeParseJson,
  classifyGeminiError,
  synthesizeSkillGapAnalysis,
  metrics,
  userAiRequestTimestamps,
  activeOperationLocks,
  recentAnalysesCache,
  getGeminiClient,
  resetGeminiClient,
  validateGeminiConfig,
  getGeminiModel,
  DEFAULT_GEMINI_MODEL,
  callGeminiWithRetry,
};
