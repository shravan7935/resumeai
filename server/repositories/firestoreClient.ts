import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getServerConfig } from '../config/env';
import { marshalFirestoreFields, marshalFirestoreValue, unmarshalFirestoreDoc } from '../utils/firestoreMarshal';

export interface FirestoreDocResult {
  exists: boolean;
  forbidden: boolean;
  ok: boolean;
  status?: number;
  errorReason?: string;
  errorMessage?: string;
  data?: Record<string, any>;
  updateTime?: string;
}

export interface FirestoreWrite {
  update?: {
    name: string;
    fields: Record<string, any>;
  };
  delete?: string;
  currentDocument?: {
    exists?: boolean;
    updateTime?: string;
  };
}

export interface FirestoreCommitResult {
  ok: boolean;
  conflict: boolean;
  forbidden: boolean;
  status: number;
  errorReason?: string;
  errorMessage?: string;
}

interface CachedServiceToken {
  accessToken: string;
  expiresAtMs: number;
  rawConfig: string;
}

export type ServiceAccountReadinessStatus =
  | 'not_configured'
  | 'invalid'
  | 'authenticated'
  | 'temporarily_unavailable';

interface CachedReadinessProbe {
  status: ServiceAccountReadinessStatus;
  rawConfig: string;
  checkedAtMs: number;
}

let cachedServiceToken: CachedServiceToken | null = null;
let cachedReadinessProbe: CachedReadinessProbe | null = null;
const READINESS_CACHE_TTL_MS = 60_000;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function parseServiceAccountCredentials(rawJsonOrPath: string): {
  status: 'ok' | 'not_configured' | 'invalid';
  clientEmail?: string;
  privateKey?: string;
  tokenUri?: string;
} {
  const trimmed = (rawJsonOrPath || '').trim();
  if (!trimmed) {
    return { status: 'not_configured' };
  }

  let jsonPayload = trimmed;
  if (!trimmed.startsWith('{')) {
    try {
      const resolvedPath = path.isAbsolute(trimmed)
        ? trimmed
        : path.resolve(process.cwd(), trimmed);
      if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
        return { status: 'invalid' };
      }
      jsonPayload = fs.readFileSync(resolvedPath, 'utf8').trim();
    } catch {
      return { status: 'invalid' };
    }
  }

  try {
    const parsed = JSON.parse(jsonPayload) as {
      client_email?: unknown;
      private_key?: unknown;
      token_uri?: unknown;
    };
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.client_email !== 'string' ||
      !parsed.client_email.includes('@') ||
      typeof parsed.private_key !== 'string' ||
      !parsed.private_key.includes('PRIVATE KEY')
    ) {
      return { status: 'invalid' };
    }

    // Validate private key format with Node crypto without making network calls
    const probeSigner = crypto.createSign('RSA-SHA256');
    probeSigner.update('probe');
    probeSigner.end();
    probeSigner.sign(parsed.private_key);

    return {
      status: 'ok',
      clientEmail: parsed.client_email,
      privateKey: parsed.private_key,
      tokenUri: typeof parsed.token_uri === 'string' && parsed.token_uri.trim()
        ? parsed.token_uri.trim()
        : 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return { status: 'invalid' };
  }
}

/**
 * Optionally mints a Google OAuth2 access token when FIREBASE_SERVICE_ACCOUNT_JSON is configured.
 * Uses Node's built-in crypto RS256 signing without extra external dependencies.
 */
export async function getServiceAccountAccessToken(): Promise<string | null> {
  const cfg = getServerConfig();
  const rawConfig = cfg.firebaseServiceAccountJson;
  if (!rawConfig) return null;

  const now = Date.now();
  if (
    cachedServiceToken &&
    cachedServiceToken.rawConfig === rawConfig &&
    cachedServiceToken.expiresAtMs - 60_000 > now
  ) {
    return cachedServiceToken.accessToken;
  }

  const parsed = parseServiceAccountCredentials(rawConfig);
  if (parsed.status !== 'ok' || !parsed.clientEmail || !parsed.privateKey) {
    return null;
  }

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: parsed.clientEmail,
        scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
        aud: parsed.tokenUri || 'https://oauth2.googleapis.com/token',
        exp,
        iat,
      })
    );

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const signature = base64UrlEncode(signer.sign(parsed.privateKey));
    const assertion = `${header}.${payload}.${signature}`;

    const res = await fetch(parsed.tokenUri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      let detail = '';
      try {
        const errBody = await res.text();
        detail = errBody ? ` - ${sanitizeErrorText(errBody).slice(0, 160)}` : '';
      } catch {
        // Ignore unreadable body
      }
      console.warn(
        `[FirestoreClient] OAuth2 token exchange failed (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''})${detail}`
      );
      return null;
    }
    const tokenJson = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) {
      console.warn('[FirestoreClient] OAuth2 token exchange response omitted access_token.');
      return null;
    }

    cachedServiceToken = {
      accessToken: tokenJson.access_token,
      expiresAtMs: now + (tokenJson.expires_in || 3600) * 1000,
      rawConfig,
    };
    return cachedServiceToken.accessToken;
  } catch (err: unknown) {
    const info = classifyFetchException(err, 'OAuth2 token exchange');
    console.warn(
      `[FirestoreClient] OAuth2 token exchange error (${info.errorReason}): ${info.errorMessage}`
    );
    return null;
  }
}

/**
 * Checks service-account readiness safely using cached credentials / OAuth2 probe.
 * Never returns secrets, private keys, or access tokens.
 */
export async function getServiceAccountReadiness(): Promise<ServiceAccountReadinessStatus> {
  const cfg = getServerConfig();
  const rawConfig = cfg.firebaseServiceAccountJson;
  const parsed = parseServiceAccountCredentials(rawConfig);

  if (parsed.status === 'not_configured') {
    return 'not_configured';
  }
  if (parsed.status === 'invalid') {
    return 'invalid';
  }

  const now = Date.now();
  if (
    cachedServiceToken &&
    cachedServiceToken.rawConfig === rawConfig &&
    cachedServiceToken.expiresAtMs - 60_000 > now
  ) {
    return 'authenticated';
  }

  if (
    cachedReadinessProbe &&
    cachedReadinessProbe.rawConfig === rawConfig &&
    now - cachedReadinessProbe.checkedAtMs < READINESS_CACHE_TTL_MS
  ) {
    return cachedReadinessProbe.status;
  }

  const token = await getServiceAccountAccessToken();
  const status: ServiceAccountReadinessStatus = token ? 'authenticated' : 'temporarily_unavailable';
  cachedReadinessProbe = {
    status,
    rawConfig,
    checkedAtMs: now,
  };
  return status;
}

export function resetServiceAccountTokenCache(): void {
  cachedServiceToken = null;
  cachedReadinessProbe = null;
}

export function getFirestoreBaseUrl(): string {
  const cfg = getServerConfig();
  return `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents`;
}

export function getFirestoreDocResourceName(collection: string, docId: string): string {
  const cfg = getServerConfig();
  return `projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/${collection}/${docId}`;
}

export type FirestoreFilterOperator =
  | 'EQUAL'
  | 'NOT_EQUAL'
  | 'LESS_THAN'
  | 'LESS_THAN_OR_EQUAL'
  | 'GREATER_THAN'
  | 'GREATER_THAN_OR_EQUAL'
  | 'IN'
  | 'ARRAY_CONTAINS';

export interface FirestoreQueryFilter {
  fieldPath: string;
  op: FirestoreFilterOperator;
  value: unknown;
}

export interface FirestoreQueryOrder {
  fieldPath: string;
  direction: 'ASCENDING' | 'DESCENDING';
}

export interface FirestoreQueryOptions {
  filters?: FirestoreQueryFilter[];
  orderBy?: FirestoreQueryOrder[];
  limitCount?: number;
  transactionId?: string;
}

export interface FirestoreQueryResult {
  ok: boolean;
  status: number;
  forbidden: boolean;
  errorCode?: string | number;
  errorReason?: string;
  errorMessage?: string;
  docs: Array<{ id: string; data: Record<string, any>; updateTime?: string }>;
}

function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/-----BEGIN[^-]*PRIVATE KEY-----[\s\S]*?-----END[^-]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
}

function classifyFetchException(
  err: unknown,
  context: string
): { status: number; errorReason: string; errorMessage: string } {
  const errObj = err as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } };
  const name = typeof errObj?.name === 'string' ? errObj.name : '';
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : String(err || 'Unknown error');
  const causeCode = typeof errObj?.cause?.code === 'string' ? errObj.cause.code : typeof errObj?.code === 'string' ? errObj.code : '';
  const causeMsg = typeof errObj?.cause?.message === 'string' ? errObj.cause.message : '';

  if (name === 'TimeoutError' || name === 'AbortError' || rawMessage.toLowerCase().includes('aborted')) {
    return {
      status: 504,
      errorReason: 'TIMEOUT',
      errorMessage: sanitizeErrorText(`${context} timed out: ${rawMessage}`).slice(0, 300),
    };
  }

  if (
    causeCode ||
    rawMessage.toLowerCase().includes('fetch failed') ||
    rawMessage.toLowerCase().includes('network')
  ) {
    const combined = causeMsg && !rawMessage.includes(causeMsg) ? `${rawMessage} (${causeMsg})` : rawMessage;
    return {
      status: 503,
      errorReason: causeCode || 'NETWORK_ERROR',
      errorMessage: sanitizeErrorText(`${context} network error: ${combined}`).slice(0, 300),
    };
  }

  return {
    status: 500,
    errorReason: 'UNEXPECTED_ERROR',
    errorMessage: sanitizeErrorText(`${context} failed: ${rawMessage}`).slice(0, 300),
  };
}

async function parseFirestoreHttpError(response: Response): Promise<{
  errorCode?: string | number;
  errorReason?: string;
  errorMessage?: string;
}> {
  let rawText = '';
  try {
    if (typeof (response as any).text === 'function') {
      rawText = await response.text();
    } else if (typeof response.json === 'function') {
      const jsonObj = await response.json();
      rawText = JSON.stringify(jsonObj);
    }
  } catch {
    try {
      if (typeof response.json === 'function') {
        const jsonObj = await response.json();
        rawText = JSON.stringify(jsonObj);
      }
    } catch {
      rawText = '';
    }
  }

  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      const firstErr = Array.isArray(parsed) ? parsed[0] : parsed;
      const errObj = (firstErr as { error?: Record<string, any> })?.error;
      if (errObj && typeof errObj === 'object') {
        const details = Array.isArray(errObj.details) ? errObj.details : [];
        const infoReason = details.find((d: any) => typeof d?.reason === 'string')?.reason;
        const errorReason =
          (typeof infoReason === 'string' && infoReason) ||
          (typeof errObj.status === 'string' && errObj.status) ||
          undefined;
        const errorCode =
          typeof errObj.code === 'number' || typeof errObj.code === 'string'
            ? errObj.code
            : response.status;
        const errorMessage =
          typeof errObj.message === 'string' && errObj.message.trim()
            ? sanitizeErrorText(errObj.message.trim()).slice(0, 300)
            : undefined;
        return { errorCode, errorReason, errorMessage };
      }
    } catch {
      return {
        errorCode: response.status,
        errorReason: response.statusText || undefined,
        errorMessage: sanitizeErrorText(rawText.trim()).slice(0, 300),
      };
    }
  }

  return {
    errorCode: response.status,
    errorReason: response.statusText || undefined,
    errorMessage: response.statusText ? `HTTP ${response.status} ${response.statusText}` : undefined,
  };
}

export function isStrictFirestoreMode(): boolean {
  return getServerConfig().persistentStateMode === 'firestore';
}

export function shouldUseRemoteFirestore(idToken?: string): boolean {
  const cfg = getServerConfig();
  if (cfg.persistentStateMode === 'local') return false;
  if (cfg.isTest && cfg.persistentStateMode !== 'firestore') return false;
  if (!cfg.firebaseProjectId) return false;
  return Boolean(idToken || cfg.firebaseServiceAccountJson);
}

export async function resolveAuthToken(
  userIdToken?: string,
  options?: { preferServiceAccount?: boolean }
): Promise<string | null> {
  if (options?.preferServiceAccount) {
    const serviceToken = await getServiceAccountAccessToken();
    if (serviceToken) {
      return serviceToken;
    }
  }
  if (userIdToken && userIdToken.trim()) {
    return userIdToken.trim();
  }
  return await getServiceAccountAccessToken();
}

export async function getFirestoreDocument(
  collection: string,
  docId: string,
  authToken: string,
  transactionId?: string,
  allowServiceRefresh: boolean = true
): Promise<FirestoreDocResult> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const txQuery = transactionId ? `?transaction=${encodeURIComponent(transactionId)}` : '';
    const url = `${baseUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}${txQuery}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 401 && allowServiceRefresh && !transactionId) {
      const cfg = getServerConfig();
      if (cfg.firebaseServiceAccountJson) {
        resetServiceAccountTokenCache();
        const refreshed = await getServiceAccountAccessToken();
        if (refreshed && refreshed !== authToken) {
          return getFirestoreDocument(collection, docId, refreshed, transactionId, false);
        }
      }
    }

    if (response.status === 404) {
      return { exists: false, forbidden: false, ok: true, status: 404 };
    }
    if (response.status === 403) {
      const parsedErr = await parseFirestoreHttpError(response);
      return {
        exists: true,
        forbidden: true,
        ok: false,
        status: 403,
        errorReason: parsedErr.errorReason || 'PERMISSION_DENIED',
        errorMessage: parsedErr.errorMessage,
      };
    }
    if (!response.ok) {
      const parsedErr = await parseFirestoreHttpError(response);
      return {
        exists: false,
        forbidden: false,
        ok: false,
        status: response.status,
        errorReason: parsedErr.errorReason,
        errorMessage: parsedErr.errorMessage,
      };
    }

    const docJson = (await response.json()) as { fields?: Record<string, any>; updateTime?: string };
    return {
      exists: true,
      forbidden: false,
      ok: true,
      status: response.status,
      data: unmarshalFirestoreDoc(docJson),
      updateTime: docJson.updateTime,
    };
  } catch (err: unknown) {
    const info = classifyFetchException(err, `getFirestoreDocument(${collection})`);
    console.warn(`[FirestoreClient] ${info.errorMessage}`);
    return {
      exists: false,
      forbidden: false,
      ok: false,
      status: info.status,
      errorReason: info.errorReason,
      errorMessage: info.errorMessage,
    };
  }
}

export async function beginFirestoreTransaction(authToken: string): Promise<string | null> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const response = await fetch(`${baseUrl}:beginTransaction`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ options: { readWrite: {} } }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const parsedErr = await parseFirestoreHttpError(response);
      console.warn(
        `[FirestoreClient] beginTransaction failed (HTTP ${response.status}${parsedErr.errorReason ? ` / ${parsedErr.errorReason}` : ''})${parsedErr.errorMessage ? `: ${parsedErr.errorMessage}` : ''}`
      );
      return null;
    }
    const data = (await response.json()) as { transaction?: string };
    return data.transaction || null;
  } catch (err: unknown) {
    const info = classifyFetchException(err, 'beginFirestoreTransaction');
    console.warn(`[FirestoreClient] ${info.errorMessage}`);
    return null;
  }
}

export async function rollbackFirestoreTransaction(
  transactionId: string,
  authToken: string
): Promise<void> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    await fetch(`${baseUrl}:rollback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ transaction: transactionId }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Best effort rollback
  }
}

export async function commitFirestoreWrites(
  writes: FirestoreWrite[],
  authToken: string,
  transactionId?: string
): Promise<FirestoreCommitResult> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const body: Record<string, any> = { writes };
    if (transactionId) {
      body.transaction = transactionId;
    }

    const response = await fetch(`${baseUrl}:commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (response.ok) {
      return { ok: true, conflict: false, forbidden: false, status: response.status };
    }

    const isConflict = response.status === 409 || response.status === 412 || response.status === 400;
    const parsedErr = await parseFirestoreHttpError(response);
    return {
      ok: false,
      conflict: isConflict,
      forbidden: response.status === 403,
      status: response.status,
      ...(parsedErr.errorReason ? { errorReason: parsedErr.errorReason } : {}),
      ...(parsedErr.errorMessage ? { errorMessage: parsedErr.errorMessage } : {}),
    };
  } catch (err: unknown) {
    const info = classifyFetchException(err, 'commitFirestoreWrites');
    console.warn(`[FirestoreClient] ${info.errorMessage}`);
    return {
      ok: false,
      conflict: false,
      forbidden: false,
      status: info.status,
      errorReason: info.errorReason,
      errorMessage: info.errorMessage,
    };
  }
}

export async function deleteFirestoreDocument(
  collection: string,
  docId: string,
  authToken: string
): Promise<boolean> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const url = `${baseUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
    const response = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

export async function queryFirestoreCollection(
  collectionId: string,
  options: FirestoreQueryOptions,
  authToken: string,
  allowServiceRefresh: boolean = true
): Promise<FirestoreQueryResult> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const filters = options.filters || [];
    const fieldFilters = filters.map((f) => ({
      fieldFilter: {
        field: { fieldPath: f.fieldPath },
        op: f.op,
        value: marshalFirestoreValue(f.value),
      },
    }));

    const structuredQuery: Record<string, any> = {
      from: [{ collectionId }],
    };

    if (fieldFilters.length === 1) {
      structuredQuery.where = fieldFilters[0];
    } else if (fieldFilters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: 'AND',
          filters: fieldFilters,
        },
      };
    }

    if (options.orderBy && options.orderBy.length > 0) {
      structuredQuery.orderBy = options.orderBy.map((o) => ({
        field: { fieldPath: o.fieldPath },
        direction: o.direction,
      }));
    }

    if (typeof options.limitCount === 'number' && options.limitCount > 0) {
      structuredQuery.limit = options.limitCount;
    }

    const body: Record<string, any> = { structuredQuery };
    if (options.transactionId) {
      body.transaction = options.transactionId;
    }

    const response = await fetch(`${baseUrl}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 401 && allowServiceRefresh && !options.transactionId) {
      const cfg = getServerConfig();
      if (cfg.firebaseServiceAccountJson) {
        resetServiceAccountTokenCache();
        const refreshed = await getServiceAccountAccessToken();
        if (refreshed && refreshed !== authToken) {
          return queryFirestoreCollection(collectionId, options, refreshed, false);
        }
      }
    }

    if (!response.ok) {
      const { errorCode, errorReason, errorMessage } = await parseFirestoreHttpError(response);
      console.warn(
        `[FirestoreClient] runQuery("${collectionId}") failed (HTTP ${response.status}${errorReason ? ` / ${errorReason}` : ''})${errorMessage ? `: ${errorMessage}` : ''}`
      );
      return {
        ok: false,
        status: response.status,
        forbidden: response.status === 403,
        ...(errorCode !== undefined ? { errorCode } : {}),
        ...(errorReason ? { errorReason } : {}),
        ...(errorMessage ? { errorMessage } : {}),
        docs: [],
      };
    }

    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows)) {
      const errorMessage = 'Unexpected non-array response payload from Firestore runQuery.';
      console.warn(`[FirestoreClient] runQuery("${collectionId}") invalid payload: ${errorMessage}`);
      return {
        ok: false,
        status: response.status,
        forbidden: false,
        errorReason: 'INVALID_RESPONSE',
        errorMessage,
        docs: [],
      };
    }

    const docs: Array<{ id: string; data: Record<string, any>; updateTime?: string }> = [];
    for (const row of rows) {
      if (row && typeof row === 'object' && 'document' in row) {
        const docObj = (row as { document?: { name?: string; fields?: Record<string, any>; updateTime?: string } }).document;
        if (docObj?.name) {
          const parts = docObj.name.split('/');
          const id = parts[parts.length - 1];
          docs.push({
            id,
            data: unmarshalFirestoreDoc(docObj),
            updateTime: docObj.updateTime,
          });
        }
      }
    }

    return { ok: true, status: response.status, forbidden: false, docs };
  } catch (err: unknown) {
    const info = classifyFetchException(err, `runQuery("${collectionId}")`);
    console.warn(`[FirestoreClient] ${info.errorMessage}`);
    return {
      ok: false,
      status: info.status,
      forbidden: false,
      errorReason: info.errorReason,
      errorMessage: info.errorMessage,
      docs: [],
    };
  }
}

export async function queryFirestoreByField(
  collectionId: string,
  fieldPath: string,
  value: string,
  authToken: string,
  limitCount: number = 50
): Promise<Array<{ id: string; data: Record<string, any>; updateTime?: string }>> {
  const result = await queryFirestoreCollection(
    collectionId,
    {
      filters: [{ fieldPath, op: 'EQUAL', value }],
      limitCount,
    },
    authToken
  );
  return result.ok ? result.docs : [];
}

export function buildFirestoreWrite(
  collection: string,
  docId: string,
  data: Record<string, any>,
  currentDocument?: { exists?: boolean; updateTime?: string }
): FirestoreWrite {
  return {
    update: {
      name: getFirestoreDocResourceName(collection, docId),
      fields: marshalFirestoreFields(data),
    },
    ...(currentDocument ? { currentDocument } : {}),
  };
}
