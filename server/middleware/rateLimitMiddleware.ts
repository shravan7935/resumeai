import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { getServerConfig, ServerConfig } from '../config/env';
import { RateLimitDecision, rateLimitRepository } from '../repositories/rateLimitRepository';
import { AuthenticatedRequest } from '../types';
import { isProxyTrustedForRequest } from './securityHeaders';

export type RateLimitBucket =
  | 'ai'
  | 'storage_write'
  | 'storage_read'
  | 'read'
  | 'export_pdf'
  | 'account_delete'
  | 'notifications_write'
  | 'health'
  | 'diagnostics';

function normalizeIpAddress(rawIp: string): string {
  const trimmed = rawIp.trim();
  if (!trimmed) return 'unknown';
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  if (trimmed === '::1') {
    return '127.0.0.1';
  }
  return trimmed;
}

function isValidIpLiteral(candidate: string): boolean {
  // Accept standard IPv4 or IPv6 literals only (reject injected ports, spaces, commas, or junk)
  return /^[0-9a-fA-F:.]{2,45}$/.test(candidate);
}

/**
 * Resolves client IP safely respecting TRUST_PROXY and Express's proxy trust function.
 * Never reads X-Forwarded-For unless proxy trust is explicitly configured and verified.
 */
export function resolveClientIp(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): string {
  const trusted = isProxyTrustedForRequest(req, cfg);
  if (trusted) {
    // Express `req.ip` evaluates `trust proxy fn` against X-Forwarded-For & remoteAddress
    if (typeof req.ip === 'string' && req.ip.trim()) {
      const normalized = normalizeIpAddress(req.ip);
      if (isValidIpLiteral(normalized)) {
        return normalized;
      }
    }
  }

  const directAddr = req.socket?.remoteAddress || '';
  const normalized = normalizeIpAddress(directAddr);
  return isValidIpLiteral(normalized) ? normalized : 'unknown';
}

function applyRateLimitHeaders(res: Response, decision: RateLimitDecision): void {
  res.setHeader('X-RateLimit-Limit', String(decision.limit));
  res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(decision.resetAtMs / 1000)));
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
  }
}

export function sendRateLimitedResponse(
  res: Response,
  decision: RateLimitDecision,
  requestId: string,
  options?: { code?: string; message?: string }
): Response {
  applyRateLimitHeaders(res, decision);
  return res.status(429).json({
    success: false,
    error: {
      code: options?.code || 'RATE_LIMITED',
      message: options?.message || 'Too many requests. Please try again later.',
    },
    retryAfterSeconds: decision.retryAfterSeconds,
    requestId,
  });
}

function resolveBucketPolicy(
  bucket: RateLimitBucket,
  cfg: ServerConfig
): { maxRequests: number; windowMs: number } {
  switch (bucket) {
    case 'ai':
      return { maxRequests: cfg.maxAiRequestsPerHour, windowMs: cfg.rateLimitWindowMs };
    case 'storage_write':
      return { maxRequests: cfg.rateLimitStorageWriteMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'storage_read':
    case 'read':
      return { maxRequests: cfg.rateLimitReadMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'export_pdf':
      return { maxRequests: cfg.rateLimitExportPdfMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'account_delete':
      return { maxRequests: cfg.rateLimitAccountDeleteMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'notifications_write':
      return { maxRequests: cfg.rateLimitNotificationMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'health':
      return { maxRequests: cfg.rateLimitHealthMax, windowMs: cfg.rateLimitIpWindowMs };
    case 'diagnostics':
      return { maxRequests: 30, windowMs: cfg.rateLimitIpWindowMs };
  }
}

function resolveIpBucketLimit(bucket: RateLimitBucket, cfg: ServerConfig): number {
  switch (bucket) {
    case 'health':
      return cfg.rateLimitHealthMax;
    case 'diagnostics':
      return 30;
    case 'account_delete':
      return Math.max(20, cfg.rateLimitAccountDeleteMax * 4);
    case 'storage_read':
    case 'read':
      return Math.max(240, cfg.rateLimitIpMaxPerWindow * 2);
    default:
      return cfg.rateLimitIpMaxPerWindow;
  }
}

/**
 * Express route-level IP sliding-window rate limiter.
 * Runs before authentication and file buffering to block unauthenticated floods early.
 */
export function createIpRateLimitMiddleware(bucket: RateLimitBucket) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<Response | void> => {
    const requestId = req.requestId || crypto.randomUUID();
    const cfg = getServerConfig();
    const clientIp = resolveClientIp(req, cfg);
    const maxRequests = resolveIpBucketLimit(bucket, cfg);
    const windowMs = cfg.rateLimitIpWindowMs;
    const key = `ip:${bucket}:${clientIp}`;

    const decision = await rateLimitRepository.checkAndRecordDetailed(key, undefined, {
      maxRequests,
      windowMs,
      localOnly: bucket === 'health' || bucket === 'diagnostics',
    });
    applyRateLimitHeaders(res, decision);

    if (!decision.allowed) {
      return sendRateLimitedResponse(res, decision, requestId, {
        code: 'RATE_LIMITED',
        message: 'Too many requests from this network address. Please try again later.',
      });
    }

    next();
  };
}

/**
 * Enforces an authenticated UID-scoped sliding-window rate limit for a specific endpoint category.
 * Returns `true` when allowed; sends HTTP 429 with `Retry-After` and returns `false` when throttled.
 */
export async function enforceAuthenticatedRateLimit(
  req: AuthenticatedRequest,
  res: Response,
  params: {
    bucket: Exclude<RateLimitBucket, 'health' | 'diagnostics'>;
    uid: string;
    idToken?: string;
    errorCode?: string;
    message?: string;
  }
): Promise<boolean> {
  const requestId = req.requestId || crypto.randomUUID();
  const cfg = getServerConfig();
  const { maxRequests, windowMs } = resolveBucketPolicy(params.bucket, cfg);

  // Preserve bare UID document key for the primary AI quota bucket so existing
  // rateLimits/{uid} records and `userAiRequestTimestamps` tests remain seamless.
  const key = params.bucket === 'ai' ? params.uid : `${params.bucket}:uid:${params.uid}`;

  const decision = await rateLimitRepository.checkAndRecordDetailed(key, params.idToken, {
    maxRequests,
    windowMs,
  });
  applyRateLimitHeaders(res, decision);

  if (!decision.allowed) {
    sendRateLimitedResponse(res, decision, requestId, {
      code: params.errorCode || 'RATE_LIMITED',
      message: params.message || 'Too many requests. Please try again later.',
    });
    return false;
  }

  return true;
}
