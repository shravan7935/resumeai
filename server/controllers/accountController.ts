import crypto from 'crypto';
import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { verifyFirebaseToken } from '../repositories/authRepository';
import { rateLimitRepository } from '../repositories/rateLimitRepository';
import { lockRepository } from '../repositories/lockRepository';
import { analysisCacheRepository } from '../repositories/analysisCacheRepository';
import { notificationRepository } from '../repositories/notificationRepository';

export async function deleteAccountCache(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response> {
  const requestId = req.requestId || crypto.randomUUID();
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing or malformed Authorization header.',
        },
        requestId,
      });
    }

    const idToken = authHeader.split('Bearer ')[1].trim();
    const authenticatedUid = await verifyFirebaseToken(idToken);
    if (!authenticatedUid) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_TOKEN',
          message: 'Authentication token is invalid or expired.',
        },
        requestId,
      });
    }

    await rateLimitRepository.purgeUser(authenticatedUid, idToken);
    await lockRepository.purgeUser(authenticatedUid, idToken);
    await analysisCacheRepository.purgeUser(authenticatedUid, idToken);
    await notificationRepository.purgeUser(authenticatedUid, idToken);

    console.log(
      `[ResumeAI Server] Purged server session cache for deleted user: ${authenticatedUid}`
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
