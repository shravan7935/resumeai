import os from 'os';
import path from 'path';
import firebaseAppletConfig from '../../firebase-applet-config.json';
import { loadServerEnv } from './loadEnv';

loadServerEnv();

export type CspMode = 'report-only' | 'enforce' | 'disabled';
export type TrustProxySetting = false | number | string;

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  isTest: boolean;
  firebaseApiKey: string;
  firebaseProjectId: string;
  firebaseAuthDomain: string;
  firebaseDatabaseId: string;
  firebaseServiceAccountJson: string;
  rateLimitWindowMs: number;
  maxAiRequestsPerHour: number;
  rateLimitIpWindowMs: number;
  rateLimitIpMaxPerWindow: number;
  rateLimitStorageWriteMax: number;
  rateLimitReadMax: number;
  rateLimitExportPdfMax: number;
  rateLimitAccountDeleteMax: number;
  rateLimitNotificationMax: number;
  rateLimitHealthMax: number;
  diagnosticsToken: string;
  operationLockTtlMs: number;
  analysisCacheTtlMs: number;
  stateStorageDir: string;
  resumeStorageProvider: 'local' | 'tigris';
  resumeStorageDir: string;
  s3Bucket: string;
  s3Endpoint: string;
  s3Region: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  maxResumeFileSizeBytes: number;
  maxResumesPerUser: number;
  maxResumeStorageBytesPerUser: number;
  persistentStateMode: 'auto' | 'firestore' | 'local';
  cspMode: CspMode;
  corsAllowedOrigins: string[];
  trustProxy: TrustProxySetting;
  hstsMaxAgeSeconds: number;
  emailProvider: 'resend' | 'sendgrid' | 'webhook' | 'disabled';
  emailFrom: string;
  resendApiKey: string;
  sendgridApiKey: string;
  emailWebhookUrl: string;
  emailWebhookSecret: string;
  highMatchAlertThreshold: number;
  notificationWorkerIntervalMs: number;
  notificationJobTtlMs: number;
  notificationMaxAttempts: number;
  notificationRetryBaseDelayMs: number;
  notificationMaxPerUserPerHour: number;
}

/**
 * Checks whether a storage directory path sits inside a public static folder,
 * compiled dist output, or OneDrive-synced directory.
 */
export function isUnsafeResumeStorageDir(dirPath: string): { unsafe: boolean; reason?: string } {
  const normalized = path.resolve(dirPath);
  const lower = normalized.toLowerCase();
  const publicDir = path.resolve(process.cwd(), 'public').toLowerCase();
  const distDir = path.resolve(process.cwd(), 'dist').toLowerCase();

  if (lower === publicDir || lower.startsWith(publicDir + path.sep)) {
    return { unsafe: true, reason: 'Resume storage directory cannot be inside public/.' };
  }
  if (lower === distDir || lower.startsWith(distDir + path.sep)) {
    return { unsafe: true, reason: 'Resume storage directory cannot be inside dist/.' };
  }
  if (/(^|[\\/])onedrive([\\/]|$)/i.test(normalized)) {
    return {
      unsafe: true,
      reason: 'Resume storage directory cannot be inside an OneDrive-synced directory.',
    };
  }
  return { unsafe: false };
}

/**
 * Resolves the default private resume directory outside OneDrive and static web folders.
 */
export function resolveDefaultResumeStorageDir(): string {
  const appDataRoot =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA || os.homedir()
      : os.homedir();
  const candidate =
    process.platform === 'win32'
      ? path.join(appDataRoot, 'resumeai', 'resumes')
      : path.join(appDataRoot, '.resumeai-storage', 'resumes');
  if (!isUnsafeResumeStorageDir(candidate).unsafe) {
    return path.resolve(candidate);
  }
  return path.resolve(path.join(os.tmpdir(), 'resumeai-resumes'));
}

function isLocalOriginHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

/**
 * Parses and strictly validates CORS_ALLOWED_ORIGINS.
 * Never permits wildcards (`*`) and rejects localhost entries in production.
 */
export function parseCorsAllowedOrigins(
  rawOrigins: string | undefined,
  options: { port: number; isProduction: boolean }
): string[] {
  const raw = (rawOrigins || '').trim();
  if (!raw) {
    if (options.isProduction) {
      return [];
    }
    const devPorts = new Set<number>([3000, 5173, options.port]);
    const defaults: string[] = [];
    for (const p of devPorts) {
      defaults.push(`http://localhost:${p}`, `http://127.0.0.1:${p}`);
    }
    return defaults;
  }

  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const validated: string[] = [];
  for (const entry of entries) {
    if (entry.includes('*')) {
      throw new Error(
        `Unsafe CORS_ALLOWED_ORIGINS entry "${entry}": wildcard origins are prohibited.`
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(
        `Malformed CORS_ALLOWED_ORIGINS entry "${entry}": expected exact origin like https://example.com.`
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `Invalid CORS_ALLOWED_ORIGINS protocol in "${entry}": only http and https are allowed.`
      );
    }

    if (parsed.origin !== entry) {
      throw new Error(
        `Invalid CORS_ALLOWED_ORIGINS entry "${entry}": omit paths, trailing slashes, and query strings.`
      );
    }

    if (options.isProduction && isLocalOriginHost(parsed.hostname)) {
      throw new Error(
        `Unsafe production CORS_ALLOWED_ORIGINS entry "${entry}": localhost origins are disallowed in production.`
      );
    }

    if (!validated.includes(parsed.origin)) {
      validated.push(parsed.origin);
    }
  }

  return validated;
}

export function resolveCspMode(rawMode: string | undefined): CspMode {
  const normalized = (rawMode || 'report-only').trim().toLowerCase();
  if (normalized === 'report-only' || normalized === 'enforce' || normalized === 'disabled') {
    return normalized;
  }
  throw new Error(
    `Invalid CSP_MODE "${rawMode}": expected "report-only", "enforce", or "disabled".`
  );
}

export function resolveTrustProxyConfig(rawTrustProxy: string | undefined): TrustProxySetting {
  const raw = (rawTrustProxy || '').trim();
  if (!raw || raw.toLowerCase() === 'false' || raw === '0') {
    return false;
  }
  if (raw.toLowerCase() === 'true') {
    throw new Error(
      'Unsafe TRUST_PROXY=true configuration: specify an explicit hop count (e.g. 1) or named subnet (loopback, uniquelocal).'
    );
  }
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (hops >= 1 && hops <= 5) {
      return hops;
    }
    throw new Error(`Invalid TRUST_PROXY hop count "${raw}": must be between 1 and 5.`);
  }
  return raw;
}

export function validateHttpSecurityConfig(cfg: ServerConfig): void {
  resolveCspMode(process.env.CSP_MODE);
  resolveTrustProxyConfig(process.env.TRUST_PROXY);
  parseCorsAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS, {
    port: cfg.port,
    isProduction: cfg.isProduction,
  });
}

export function resolveResumeStorageProvider(rawProvider?: string): 'local' | 'tigris' {
  const normalized = (rawProvider || '').trim().toLowerCase();
  if (!normalized || normalized === 'local' || normalized === 'backend_fs') {
    return 'local';
  }
  if (normalized === 'tigris') {
    return 'tigris';
  }
  throw new Error(
    `Unsupported RESUME_STORAGE_PROVIDER "${rawProvider}". Expected "tigris" or "local".`
  );
}

export function getMissingTigrisEnvVars(cfg: Pick<ServerConfig, 's3Bucket' | 's3Endpoint' | 's3AccessKeyId' | 's3SecretAccessKey'>): string[] {
  const missing: string[] = [];
  if (!cfg.s3Bucket) missing.push('S3_BUCKET');
  if (!cfg.s3Endpoint) missing.push('S3_ENDPOINT');
  if (!cfg.s3AccessKeyId) missing.push('S3_ACCESS_KEY_ID');
  if (!cfg.s3SecretAccessKey) missing.push('S3_SECRET_ACCESS_KEY');
  return missing;
}

export function validateStorageConfig(cfg: ServerConfig): void {
  if (cfg.resumeStorageProvider === 'tigris') {
    const missing = getMissingTigrisEnvVars(cfg);
    if (missing.length > 0) {
      throw new Error(
        `Missing required Tigris object storage configuration: ${missing.join(', ')}.`
      );
    }
    let parsedEndpoint: URL;
    try {
      parsedEndpoint = new URL(cfg.s3Endpoint);
    } catch {
      throw new Error('Invalid S3_ENDPOINT configuration: expected a valid https:// URL.');
    }
    if (parsedEndpoint.protocol !== 'https:' && parsedEndpoint.protocol !== 'http:') {
      throw new Error('Invalid S3_ENDPOINT protocol: expected https:// or http://.');
    }
  } else {
    const resumeSafety = isUnsafeResumeStorageDir(cfg.resumeStorageDir);
    if (resumeSafety.unsafe) {
      throw new Error(resumeSafety.reason || 'Unsafe RESUME_STORAGE_DIR configuration.');
    }
  }
  if (cfg.persistentStateMode !== 'firestore') {
    const publicDir = path.resolve(process.cwd(), 'public').toLowerCase();
    const distDir = path.resolve(process.cwd(), 'dist').toLowerCase();
    const stateLower = path.resolve(cfg.stateStorageDir).toLowerCase();
    if (
      stateLower === publicDir ||
      stateLower.startsWith(publicDir + path.sep) ||
      stateLower === distDir ||
      stateLower.startsWith(distDir + path.sep)
    ) {
      throw new Error('STATE_STORAGE_DIR cannot be inside public/ or dist/.');
    }
  }
}

export function detectServerlessRuntime(
  env: NodeJS.ProcessEnv = process.env
): { isServerless: boolean; platform?: string } {
  if (env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL) {
    return { isServerless: true, platform: 'vercel' };
  }
  if (env.AWS_LAMBDA_FUNCTION_NAME || env.AWS_EXECUTION_ENV) {
    return { isServerless: true, platform: 'aws-lambda' };
  }
  if (env.NETLIFY) {
    return { isServerless: true, platform: 'netlify' };
  }
  return { isServerless: false };
}

export function getServerConfig(): ServerConfig {
  const isTest = process.env.NODE_ENV === 'test';
  const port = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';
  const rawProvider = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const sendgridApiKey = (process.env.SENDGRID_API_KEY || '').trim();
  const emailWebhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();

  let emailProvider: ServerConfig['emailProvider'] = 'disabled';
  if (rawProvider === 'resend' || (!rawProvider && resendApiKey)) {
    emailProvider = 'resend';
  } else if (rawProvider === 'sendgrid' || (!rawProvider && sendgridApiKey)) {
    emailProvider = 'sendgrid';
  } else if (rawProvider === 'webhook' || (!rawProvider && emailWebhookUrl)) {
    emailProvider = 'webhook';
  } else if (rawProvider === 'disabled') {
    emailProvider = 'disabled';
  }

  const rawStateMode = (process.env.PERSISTENT_STATE_MODE || 'auto').trim().toLowerCase();
  const persistentStateMode: ServerConfig['persistentStateMode'] =
    rawStateMode === 'firestore' || rawStateMode === 'local' ? rawStateMode : 'auto';

  const resumeStorageProvider = resolveResumeStorageProvider(process.env.RESUME_STORAGE_PROVIDER);
  const configuredResumeDir = (process.env.RESUME_STORAGE_DIR || '').trim();
  const resumeStorageDir = configuredResumeDir
    ? path.resolve(configuredResumeDir)
    : resolveDefaultResumeStorageDir();
  const s3Bucket = (process.env.S3_BUCKET || '').trim();
  const s3Endpoint = (process.env.S3_ENDPOINT || '').trim();
  const s3Region = (process.env.S3_REGION || 'auto').trim() || 'auto';
  const s3AccessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const s3SecretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();

  const rawHstsMaxAge = Number(process.env.HSTS_MAX_AGE_SECONDS);
  const hstsMaxAgeSeconds =
    Number.isFinite(rawHstsMaxAge) && rawHstsMaxAge >= 0 ? Math.floor(rawHstsMaxAge) : 15552000;

  return {
    port,
    isProduction,
    isTest,
    firebaseApiKey: process.env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey || '',
    firebaseProjectId: process.env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId || '',
    firebaseAuthDomain:
      process.env.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain || '',
    firebaseDatabaseId:
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      firebaseAppletConfig.firestoreDatabaseId ||
      '(default)',
    firebaseServiceAccountJson: (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim(),
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 60 * 1000,
    maxAiRequestsPerHour: Number(process.env.MAX_AI_REQUESTS_PER_HOUR) || 20,
    rateLimitIpWindowMs: Number(process.env.RATE_LIMIT_IP_WINDOW_MS) || 15 * 60 * 1000,
    rateLimitIpMaxPerWindow: Number(process.env.RATE_LIMIT_IP_MAX_PER_WINDOW) || 120,
    rateLimitStorageWriteMax: Number(process.env.RATE_LIMIT_STORAGE_WRITE_MAX) || 30,
    rateLimitReadMax: Number(process.env.RATE_LIMIT_READ_MAX) || 120,
    rateLimitExportPdfMax: Number(process.env.RATE_LIMIT_EXPORT_PDF_MAX) || 30,
    rateLimitAccountDeleteMax: Number(process.env.RATE_LIMIT_ACCOUNT_DELETE_MAX) || 5,
    rateLimitNotificationMax: Number(process.env.RATE_LIMIT_NOTIFICATION_MAX) || 30,
    rateLimitHealthMax: Number(process.env.RATE_LIMIT_HEALTH_MAX) || 300,
    diagnosticsToken: (process.env.HEALTH_DIAGNOSTICS_TOKEN || '').trim(),
    operationLockTtlMs: Number(process.env.OPERATION_LOCK_TTL_MS) || 60 * 1000,
    analysisCacheTtlMs: Number(process.env.ANALYSIS_CACHE_TTL_MS) || 24 * 60 * 60 * 1000,
    stateStorageDir:
      (process.env.STATE_STORAGE_DIR || '').trim() ||
      path.join(process.cwd(), '.resumeai-state'),
    resumeStorageProvider,
    resumeStorageDir,
    s3Bucket,
    s3Endpoint,
    s3Region,
    s3AccessKeyId,
    s3SecretAccessKey,
    maxResumeFileSizeBytes:
      Number(process.env.MAX_RESUME_FILE_SIZE_BYTES) || 5 * 1024 * 1024,
    maxResumesPerUser: Number(process.env.MAX_RESUMES_PER_USER) || 25,
    maxResumeStorageBytesPerUser:
      Number(process.env.MAX_RESUME_STORAGE_BYTES_PER_USER) || 50 * 1024 * 1024,
    persistentStateMode,
    cspMode: resolveCspMode(process.env.CSP_MODE),
    corsAllowedOrigins: parseCorsAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS, {
      port,
      isProduction,
    }),
    trustProxy:
      process.env.TRUST_PROXY === undefined && detectServerlessRuntime().platform === 'vercel'
        ? 1
        : resolveTrustProxyConfig(process.env.TRUST_PROXY),
    hstsMaxAgeSeconds,
    emailProvider,
    emailFrom: (process.env.EMAIL_FROM || 'ResumeAI <notifications@resumeai.local>').trim(),
    resendApiKey,
    sendgridApiKey,
    emailWebhookUrl,
    emailWebhookSecret: (process.env.EMAIL_WEBHOOK_SECRET || '').trim(),
    highMatchAlertThreshold: Number(process.env.HIGH_MATCH_ALERT_THRESHOLD) || 90,
    notificationWorkerIntervalMs:
      Number(process.env.NOTIFICATION_WORKER_INTERVAL_MS) || 15000,
    notificationJobTtlMs:
      Number(process.env.NOTIFICATION_JOB_TTL_MS) || 24 * 60 * 60 * 1000,
    notificationMaxAttempts: Number(process.env.NOTIFICATION_MAX_ATTEMPTS) || 3,
    notificationRetryBaseDelayMs:
      Number(process.env.NOTIFICATION_RETRY_BASE_DELAY_MS) || 30000,
    notificationMaxPerUserPerHour:
      Number(process.env.NOTIFICATION_MAX_PER_USER_PER_HOUR) || 10,
  };
}
