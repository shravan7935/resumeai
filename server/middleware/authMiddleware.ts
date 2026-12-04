import { Request, Response } from 'express';
import crypto from 'crypto';
import { AuthenticatedRequest } from '../types';
import { verifyFirebaseToken } from '../repositories/authRepository';
import { recordMetricError } from '../utils/metrics';

export function rejectMethodNotAllowed(allowedMethod: string) {
  return (req: Request, res: Response) => {
    res.setHeader('Allow', allowedMethod);
    res.status(405).json({
      success: false,
      error: {
        code: 'METHOD_NOT_ALLOWED',
        message: `HTTP ${req.method} is not allowed on ${req.path}. Use ${allowedMethod}.`,
      },
    });
  };
}

export async function authenticateBearerRequest(
  req: AuthenticatedRequest,
  res: Response,
  options?: {
    missingHeaderCode?: string;
    missingHeaderMessage?: string;
    invalidTokenCode?: string;
    invalidTokenMessage?: string;
    allowQueryToken?: boolean;
  }
): Promise<{ uid: string; idToken: string } | null> {
  const requestId = req.requestId || crypto.randomUUID();
  const authHeader = req.headers.authorization;
  let token = '';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else if (options?.allowQueryToken && typeof req.query.token === 'string') {
    token = req.query.token.trim();
  }

  if (!token) {
    recordMetricError('AUTH_ERROR');
    res.status(401).json({
      success: false,
      error: {
        code: options?.missingHeaderCode || 'AUTH_REQUIRED',
        message:
          options?.missingHeaderMessage ||
          'Authentication required. Please provide a valid Bearer token.',
      },
      requestId,
    });
    return null;
  }

  const uid = await verifyFirebaseToken(token);
  if (!uid) {
    recordMetricError('AUTH_ERROR');
    res.status(401).json({
      success: false,
      error: {
        code: options?.invalidTokenCode || 'INVALID_TOKEN',
        message:
          options?.invalidTokenMessage ||
          'Invalid or expired authentication token. Please sign in again.',
      },
      requestId,
    });
    return null;
  }

  req.authenticatedUid = uid;
  req.idToken = token;
  return { uid, idToken: token };
}
