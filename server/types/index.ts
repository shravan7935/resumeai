import { Request } from 'express';

export interface AuthenticatedRequest extends Request {
  requestId?: string;
  authenticatedUid?: string;
  idToken?: string;
  requestStartTime?: number;
}

export interface ServerMetrics {
  totalRequests: number;
  successfulAnalyses: number;
  successfulJobMatches: number;
  successfulBulletRewrites: number;
  successfulCoverLetters: number;
  failedRequests: number;
  geminiRetries: number;
  geminiTimeouts: number;
  rateLimitHits: number;
  errorsByCategory: Record<string, number>;
}

export interface LockRecord {
  lockKey: string;
  userId: string;
  opType: string;
  ownerToken: string;
  timestamp: number;
  expiresAtMs: number;
}

export interface AcquiredLock {
  lockKey: string;
  ownerToken: string;
  backend: 'firestore' | 'local';
}

export interface CachedAnalysisEntry {
  cacheKey: string;
  userId: string;
  payload: Record<string, any>;
  createdAtMs: number;
  expiresAtMs: number;
}

export type NotificationCategory = 'email_alert' | 'match_alert';
export type NotificationEventType =
  | 'analysis_completed'
  | 'high_job_match'
  | 'application_milestone';

export type NotificationJobStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'skipped'
  | 'failed'
  | 'expired';

export interface NotificationJob {
  id: string;
  userId: string;
  recipientEmail: string;
  category: NotificationCategory;
  eventType: NotificationEventType;
  dedupeKey: string;
  subject: string;
  summaryText: string;
  metadata: Record<string, string | number | boolean>;
  status: NotificationJobStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAtMs: number;
  expiresAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  sentAtMs?: number;
  lastError?: string;
}

export interface UserNotificationProfile {
  uid: string;
  email: string;
  displayName?: string;
  emailAlerts: boolean;
  matchAlerts: boolean;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: string;
  messageId?: string;
  error?: string;
  retryable?: boolean;
}
