import crypto from 'crypto';
import { Response } from 'express';
import { getServerConfig } from '../config/env';
import { getServiceAccountReadiness } from '../repositories/firestoreClient';
import { defaultEmailProvider } from '../services/emailProvider';
import { defaultResumeStorageProvider } from '../services/resumeStorageService';
import { AuthenticatedRequest } from '../types';
import { metrics, serverStartTime } from '../utils/metrics';

function safeTokenEquals(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Public minimal liveness/readiness endpoint.
 * Intentionally avoids expensive outbound checks and omits internal metrics,
 * credentials status, persistence configuration, and infrastructure details.
 */
export function getHealth(req: AuthenticatedRequest, res: Response): void {
  res.status(200).json({
    status: 'ok',
    service: 'ResumeAI Backend',
    version: '1.0.0',
    time: new Date().toISOString(),
    requestId: req.requestId,
  });
}

/**
 * Operator-authenticated internal diagnostics endpoint.
 * Requires a matching HEALTH_DIAGNOSTICS_TOKEN via `X-Diagnostics-Token` or `Authorization: Bearer`.
 * Never exposes filesystem paths, env values, API keys, service account emails, or stack traces.
 */
export async function getHealthDiagnostics(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response> {
  const requestId = req.requestId || crypto.randomUUID();
  const cfg = getServerConfig();

  if (!cfg.diagnosticsToken) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'DIAGNOSTICS_DISABLED',
        message: 'Internal diagnostics endpoint is disabled.',
      },
      requestId,
    });
  }

  const headerToken =
    typeof req.headers['x-diagnostics-token'] === 'string'
      ? req.headers['x-diagnostics-token'].trim()
      : '';
  const bearerHeader = req.headers.authorization || '';
  const bearerToken = bearerHeader.startsWith('Bearer ') ? bearerHeader.slice(7).trim() : '';
  const supplied = headerToken || bearerToken;

  if (!supplied || !safeTokenEquals(supplied, cfg.diagnosticsToken)) {
    return res.status(401).json({
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Valid diagnostics token required.',
      },
      requestId,
    });
  }

  const uptimeSeconds = Math.floor((Date.now() - serverStartTime) / 1000);
  const serviceAccount = await getServiceAccountReadiness();

  const hasRemoteBackendCredentials =
    Boolean(cfg.firebaseProjectId) && serviceAccount === 'authenticated';
  const effectivePersistenceMode: 'firestore' | 'local' =
    cfg.persistentStateMode === 'local'
      ? 'local'
      : cfg.persistentStateMode === 'firestore'
        ? hasRemoteBackendCredentials
          ? 'firestore'
          : 'local'
        : !cfg.isTest && hasRemoteBackendCredentials
          ? 'firestore'
          : 'local';

  const emailConfigured = defaultEmailProvider.isConfigured();
  const storageProbe = defaultResumeStorageProvider.checkWritable
    ? await defaultResumeStorageProvider.checkWritable()
    : { writable: true };

  return res.status(200).json({
    status: 'ok',
    service: 'ResumeAI Backend',
    version: '1.0.0',
    uptimeSeconds,
    time: new Date().toISOString(),
    requestId,
    readiness: {
      persistence: {
        mode: effectivePersistenceMode,
        configuredMode: cfg.persistentStateMode,
        serviceAccount,
      },
      storage: {
        writable: storageProbe.writable,
        status: storageProbe.writable ? 'ready' : 'unavailable',
      },
      emailProvider: {
        status: emailConfigured ? 'configured' : 'disabled',
        configured: emailConfigured,
        provider: emailConfigured ? defaultEmailProvider.providerName : 'disabled',
      },
    },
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
