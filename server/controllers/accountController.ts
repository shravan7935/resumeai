import crypto from 'crypto';
import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { authenticateBearerRequest } from '../middleware/authMiddleware';
import { enforceAuthenticatedRateLimit } from '../middleware/rateLimitMiddleware';
import { rateLimitRepository } from '../repositories/rateLimitRepository';
import { lockRepository } from '../repositories/lockRepository';
import { analysisCacheRepository } from '../repositories/analysisCacheRepository';
import { analysisJobRepository } from '../repositories/analysisJobRepository';
import { notificationRepository } from '../repositories/notificationRepository';
import { resumeMetadataRepository } from '../repositories/resumeMetadataRepository';
import { defaultResumeStorageProvider } from '../services/resumeStorageService';

export async function deleteAccountCache(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response> {
  const requestId = req.requestId || crypto.randomUUID();
  try {
    const auth = await authenticateBearerRequest(req, res, {
      missingHeaderCode: 'UNAUTHORIZED',
      missingHeaderMessage: 'Missing or malformed Authorization header.',
      invalidTokenCode: 'INVALID_TOKEN',
      invalidTokenMessage: 'Authentication token is invalid or expired.',
    });
    if (!auth) return res;

    const { uid: authenticatedUid, idToken } = auth;

    const allowed = await enforceAuthenticatedRateLimit(req, res, {
      bucket: 'account_delete',
      uid: authenticatedUid,
      idToken,
      message: 'Too many account cleanup requests. Please try again later.',
    });
    if (!allowed) return res;

    // Run every purge independently via Promise.allSettled so a transient failure
    // in one remote collection never leaves local files or other stores orphaned.
    const steps: Array<{ name: string; run: Promise<unknown> }> = [
      { name: 'rateLimit', run: rateLimitRepository.purgeUser(authenticatedUid, idToken) },
      { name: 'locks', run: lockRepository.purgeUser(authenticatedUid, idToken) },
      { name: 'analysisCache', run: analysisCacheRepository.purgeUser(authenticatedUid, idToken) },
      { name: 'analysisJobs', run: analysisJobRepository.purgeUser(authenticatedUid, idToken) },
      { name: 'notifications', run: notificationRepository.purgeUser(authenticatedUid, idToken) },
      { name: 'resumeFiles', run: defaultResumeStorageProvider.purgeUser(authenticatedUid) },
      { name: 'resumeMetadataLocal', run: resumeMetadataRepository.purgeLocalUser(authenticatedUid) },
    ];

    const settled = await Promise.allSettled(steps.map((s) => s.run));
    const failedSteps = steps
      .filter((_s, idx) => settled[idx].status === 'rejected')
      .map((s) => s.name);

    if (failedSteps.length > 0) {
      console.error(
        `[ResumeAI Server] Partial account cache purge failure for user ${authenticatedUid.substring(0, 8)}...: ${failedSteps.join(', ')}`
      );
      return res.status(503).json({
        success: false,
        error: {
          code: 'PARTIAL_PURGE_ERROR',
          message: 'Account cleanup partially failed due to a temporary backend error. Please retry safely.',
        },
        requestId,
      });
    }

    console.log(
      `[ResumeAI Server] Purged server session cache for deleted user: ${authenticatedUid.substring(0, 8)}...`
    );

    return res.status(200).json({
      success: true,
      message: 'Server session and cache purged successfully.',
      requestId,
    });
  } catch (err: unknown) {
    console.error('[ResumeAI Server] Error during account cache purge:', err);
    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Failed to purge server session cache.',
      },
      requestId,
    });
  }
}
