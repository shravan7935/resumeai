import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { getServerConfig, ServerConfig } from '../config/env';
import { AuthenticatedRequest } from '../types';
import { metrics } from '../utils/metrics';

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

export function isProxyTrustedForRequest(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): boolean {
  if (cfg.trustProxy === false) {
    return false;
  }
  const trustProxyFn = req.app?.get?.('trust proxy fn');
  const remoteAddress = req.socket?.remoteAddress || '';
  return (
    typeof trustProxyFn === 'function' &&
    Boolean(remoteAddress && trustProxyFn(remoteAddress, 0))
  );
}

/**
 * Validates a Host or X-Forwarded-Host header value against strict host[:port] syntax
 * and canonicalizes it for the given scheme, rejecting duplicate/comma lists, userinfo,
 * paths, whitespace, wildcards, and invalid ports.
 */
export function parseValidatedHostHeader(
  rawHost: unknown,
  protocol: 'http' | 'https'
): { host: string; hostname: string; origin: string } | null {
  if (typeof rawHost !== 'string') {
    return null;
  }
  const trimmed = rawHost.trim();
  if (!trimmed || /[,\s@/\\?#*]/.test(trimmed)) {
    return null;
  }

  const ipv6HostMatch = /^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/i.exec(trimmed);
  const domainOrIpv4Match =
    /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(?::(\d{1,5}))?$/i.exec(
      trimmed
    );

  if (!ipv6HostMatch && !domainOrIpv4Match) {
    return null;
  }

  const portStr = ipv6HostMatch?.[2] ?? domainOrIpv4Match?.[2];
  if (portStr !== undefined) {
    const portNum = Number(portStr);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return null;
    }
  }

  try {
    const parsed = new URL(`${protocol}://${trimmed}`);
    if (
      parsed.protocol !== `${protocol}:` ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      !parsed.hostname
    ) {
      return null;
    }
    return {
      host: parsed.host,
      hostname: parsed.hostname.toLowerCase(),
      origin: parsed.origin,
    };
  } catch {
    return null;
  }
}

export function parseValidatedOriginHeader(rawOrigin: unknown): string | null {
  if (typeof rawOrigin !== 'string') {
    return null;
  }
  const trimmed = rawOrigin.trim();
  if (!trimmed || /[,\s*]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.origin !== trimmed) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveRequestProtocol(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): 'http' | 'https' {
  if (req.socket && (req.socket as { encrypted?: boolean }).encrypted) {
    return 'https';
  }
  if (!isProxyTrustedForRequest(req, cfg)) {
    return 'http';
  }
  const rawProto = req.headers['x-forwarded-proto'];
  if (typeof rawProto === 'string') {
    const firstProto = rawProto.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return 'https';
    if (firstProto === 'http') return 'http';
  }
  return 'http';
}

/**
 * Derives the server's actual request origin safely from validated Host/X-Forwarded-Host
 * and trusted HTTPS/proxy settings. Never reads forwarded headers when trust proxy is disabled.
 */
export function resolveValidatedRequestOrigin(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): { host: string; hostname: string; origin: string; protocol: 'http' | 'https' } | null {
  const protocol = resolveRequestProtocol(req, cfg);
  const proxyTrusted = isProxyTrustedForRequest(req, cfg);
  const rawHost =
    proxyTrusted && req.headers['x-forwarded-host'] !== undefined
      ? req.headers['x-forwarded-host']
      : req.headers.host;

  const validated = parseValidatedHostHeader(rawHost, protocol);
  if (!validated) {
    return null;
  }
  return {
    ...validated,
    protocol,
  };
}

export function isLocalRequestHost(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): boolean {
  const resolved = resolveValidatedRequestOrigin(req, cfg);
  if (resolved) {
    return isLocalHostname(resolved.hostname);
  }
  return req.hostname ? isLocalHostname(req.hostname) : false;
}

/**
 * Determines whether a request was genuinely received over HTTPS.
 * Respects direct TLS or trusted proxy `X-Forwarded-Proto` only when `trust proxy` matches,
 * and never treats localhost requests as eligible for HSTS.
 */
export function resolveRequestHttps(
  req: Request,
  cfg: ServerConfig = getServerConfig()
): boolean {
  if (isLocalRequestHost(req, cfg)) {
    return false;
  }
  return resolveRequestProtocol(req, cfg) === 'https';
}

/**
 * Builds a strict Content Security Policy based on inspected app origins:
 * - No unsafe-eval anywhere
 * - No unsafe-inline scripts in production (allowed only in dev for Vite React Refresh HMR)
 * - Inline styles allowed for React dynamic style props, Framer Motion transforms, Vite CSS, and reCAPTCHA
 * - Explicit origins for Google Fonts, Firebase Auth/Firestore/AppCheck, Google Sign-In, and PDF.js worker CDN
 */
export function buildContentSecurityPolicy(options: {
  isProduction: boolean;
  isHttps: boolean;
  firebaseAuthDomain?: string;
}): string {
  const { isProduction, isHttps, firebaseAuthDomain } = options;
  const authDomainOrigin =
    firebaseAuthDomain && firebaseAuthDomain.trim()
      ? `https://${firebaseAuthDomain.trim().replace(/^https?:\/\//i, '')}`
      : '';

  const scriptSrc = [
    "'self'",
    ...(!isProduction ? ["'unsafe-inline'"] : []),
    'https://apis.google.com',
    'https://www.google.com',
    'https://www.gstatic.com',
    'https://www.recaptcha.net',
    'https://cdnjs.cloudflare.com',
    'https://unpkg.com',
  ];

  const styleSrc = ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'];

  const fontSrc = ["'self'", 'https://fonts.gstatic.com', 'data:'];

  const imgSrc = [
    "'self'",
    'data:',
    'blob:',
    'https://lh3.googleusercontent.com',
    'https://www.gstatic.com',
  ];

  const workerSrc = ["'self'", 'blob:', 'https://cdnjs.cloudflare.com', 'https://unpkg.com'];

  const frameSrc = [
    "'self'",
    ...(authDomainOrigin ? [authDomainOrigin] : []),
    'https://accounts.google.com',
    'https://www.google.com',
    'https://www.recaptcha.net',
  ];

  const connectSrc = [
    "'self'",
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://firestore.googleapis.com',
    'https://firebase.googleapis.com',
    'https://firebaseinstallations.googleapis.com',
    'https://firebaseappcheck.googleapis.com',
    'https://www.googleapis.com',
    'https://apis.google.com',
    'https://www.google.com',
    'https://www.recaptcha.net',
    'https://cdnjs.cloudflare.com',
    'https://unpkg.com',
    ...(!isProduction
      ? [
          'ws://localhost:*',
          'ws://127.0.0.1:*',
          'http://localhost:*',
          'http://127.0.0.1:*',
        ]
      : []),
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    `style-src ${styleSrc.join(' ')}`,
    `font-src ${fontSrc.join(' ')}`,
    `img-src ${imgSrc.join(' ')}`,
    `worker-src ${workerSrc.join(' ')}`,
    `frame-src ${frameSrc.join(' ')}`,
    `connect-src ${connectSrc.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    ...(isProduction && isHttps ? ['upgrade-insecure-requests'] : []),
  ];

  return directives.join('; ');
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const cfg = getServerConfig();
  const isHttps = resolveRequestHttps(req, cfg);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  // Preserve Google Sign-In popup communication (signInWithPopup / reauthenticateWithPopup)
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  );
  // Explicitly remove obsolete X-XSS-Protection header
  res.removeHeader('X-XSS-Protection');

  if (cfg.cspMode !== 'disabled') {
    const policy = buildContentSecurityPolicy({
      isProduction: cfg.isProduction,
      isHttps,
      firebaseAuthDomain: cfg.firebaseAuthDomain,
    });
    if (cfg.cspMode === 'enforce') {
      res.setHeader('Content-Security-Policy', policy);
      res.removeHeader('Content-Security-Policy-Report-Only');
    } else {
      res.setHeader('Content-Security-Policy-Report-Only', policy);
      res.removeHeader('Content-Security-Policy');
    }
  }

  // Enable HSTS strictly on production HTTPS responses (never localhost or HTTP dev)
  if (cfg.isProduction && isHttps && cfg.hstsMaxAgeSeconds > 0) {
    res.setHeader('Strict-Transport-Security', `max-age=${cfg.hstsMaxAgeSeconds}`);
  } else {
    res.removeHeader('Strict-Transport-Security');
  }

  next();
}

export function corsMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Response | void {
  const originHeader = req.headers.origin;
  if (originHeader === undefined) {
    return next();
  }

  res.setHeader('Vary', 'Origin');

  const validatedOrigin = parseValidatedOriginHeader(originHeader);
  if (!validatedOrigin) {
    const requestId = req.requestId || crypto.randomUUID();
    return res.status(403).json({
      success: false,
      error: {
        code: 'CORS_ORIGIN_FORBIDDEN',
        message: 'Cross-origin request blocked by CORS policy.',
      },
      requestId,
    });
  }

  const cfg = getServerConfig();
  const allowedSet = new Set(cfg.corsAllowedOrigins);

  if (allowedSet.has(validatedOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', validatedOrigin);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Request-Id, X-Diagnostics-Token'
    );
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    return next();
  }

  const resolvedRequestOrigin = resolveValidatedRequestOrigin(req, cfg);
  if (resolvedRequestOrigin && validatedOrigin === resolvedRequestOrigin.origin) {
    // Allow legitimate same-origin requests (e.g. browser POST/PUT/DELETE sending Origin)
    // even when CORS_ALLOWED_ORIGINS is empty, without reflecting Access-Control-Allow-Origin.
    return next();
  }

  const requestId = req.requestId || crypto.randomUUID();
  return res.status(403).json({
    success: false,
    error: {
      code: 'CORS_ORIGIN_FORBIDDEN',
      message: 'Cross-origin request blocked by CORS policy.',
    },
    requestId,
  });
}

export function requestCorrelationMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const reqId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
  req.requestId = reqId;
  req.requestStartTime = Date.now();
  res.setHeader('X-Request-Id', reqId);
  metrics.totalRequests++;
  next();
}
