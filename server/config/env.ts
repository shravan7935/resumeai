import dotenv from 'dotenv';
import path from 'path';
import firebaseAppletConfig from '../../firebase-applet-config.json';

dotenv.config();

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  isTest: boolean;
  firebaseApiKey: string;
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  firebaseServiceAccountJson: string;
  rateLimitWindowMs: number;
  maxAiRequestsPerHour: number;
  operationLockTtlMs: number;
  analysisCacheTtlMs: number;
  stateStorageDir: string;
  persistentStateMode: 'auto' | 'firestore' | 'local';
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

export function getServerConfig(): ServerConfig {
  const isTest = process.env.NODE_ENV === 'test';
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

  return {
    port: Number(process.env.PORT) || 3000,
    isProduction: process.env.NODE_ENV === 'production',
    isTest,
    firebaseApiKey: process.env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey || '',
    firebaseProjectId: process.env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId || '',
    firebaseDatabaseId:
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      firebaseAppletConfig.firestoreDatabaseId ||
      '(default)',
    firebaseServiceAccountJson: (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim(),
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 60 * 1000,
    maxAiRequestsPerHour: Number(process.env.MAX_AI_REQUESTS_PER_HOUR) || 20,
    operationLockTtlMs: Number(process.env.OPERATION_LOCK_TTL_MS) || 60 * 1000,
    analysisCacheTtlMs: Number(process.env.ANALYSIS_CACHE_TTL_MS) || 24 * 60 * 60 * 1000,
    stateStorageDir:
      (process.env.STATE_STORAGE_DIR || '').trim() ||
      path.join(process.cwd(), '.resumeai-state'),
    persistentStateMode,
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
