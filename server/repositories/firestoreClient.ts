import crypto from 'crypto';
import { getServerConfig } from '../config/env';
import { marshalFirestoreFields, unmarshalFirestoreDoc } from '../utils/firestoreMarshal';

export interface FirestoreDocResult {
  exists: boolean;
  forbidden: boolean;
  ok: boolean;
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
}

interface CachedServiceToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedServiceToken: CachedServiceToken | null = null;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Optionally mints a Google OAuth2 access token when FIREBASE_SERVICE_ACCOUNT_JSON is configured.
 * Uses Node's built-in crypto RS256 signing without extra external dependencies.
 */
export async function getServiceAccountAccessToken(): Promise<string | null> {
  const cfg = getServerConfig();
  if (!cfg.firebaseServiceAccountJson) return null;

  const now = Date.now();
  if (cachedServiceToken && cachedServiceToken.expiresAtMs - 60_000 > now) {
    return cachedServiceToken.accessToken;
  }

  try {
    const parsed = JSON.parse(cfg.firebaseServiceAccountJson) as {
      client_email?: string;
      private_key?: string;
      token_uri?: string;
    };
    if (!parsed.client_email || !parsed.private_key) {
      return null;
    }

    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: parsed.client_email,
        scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
        aud: parsed.token_uri || 'https://oauth2.googleapis.com/token',
        exp,
        iat,
      })
    );

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const signature = base64UrlEncode(signer.sign(parsed.private_key));
    const assertion = `${header}.${payload}.${signature}`;

    const res = await fetch(parsed.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const tokenJson = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) return null;

    cachedServiceToken = {
      accessToken: tokenJson.access_token,
      expiresAtMs: now + (tokenJson.expires_in || 3600) * 1000,
    };
    return cachedServiceToken.accessToken;
  } catch {
    return null;
  }
}

export function resetServiceAccountTokenCache(): void {
  cachedServiceToken = null;
}

export function getFirestoreBaseUrl(): string {
  const cfg = getServerConfig();
  return `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents`;
}

export function getFirestoreDocResourceName(collection: string, docId: string): string {
  const cfg = getServerConfig();
  return `projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/${collection}/${docId}`;
}

export function shouldUseRemoteFirestore(idToken?: string): boolean {
  const cfg = getServerConfig();
  if (cfg.persistentStateMode === 'local') return false;
  if (cfg.isTest && cfg.persistentStateMode !== 'firestore') return false;
  if (!cfg.firebaseProjectId) return false;
  return Boolean(idToken || cfg.firebaseServiceAccountJson);
}

export async function resolveAuthToken(userIdToken?: string): Promise<string | null> {
  if (userIdToken && userIdToken.trim()) {
    return userIdToken.trim();
  }
  return await getServiceAccountAccessToken();
}

export async function getFirestoreDocument(
  collection: string,
  docId: string,
  authToken: string,
  transactionId?: string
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

    if (response.status === 404) {
      return { exists: false, forbidden: false, ok: true };
    }
    if (response.status === 403) {
      return { exists: true, forbidden: true, ok: false };
    }
    if (!response.ok) {
      return { exists: false, forbidden: false, ok: false };
    }

    const docJson = (await response.json()) as { fields?: Record<string, any>; updateTime?: string };
    return {
      exists: true,
      forbidden: false,
      ok: true,
      data: unmarshalFirestoreDoc(docJson),
      updateTime: docJson.updateTime,
    };
  } catch {
    return { exists: false, forbidden: false, ok: false };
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

    if (!response.ok) return null;
    const data = (await response.json()) as { transaction?: string };
    return data.transaction || null;
  } catch {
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
    return {
      ok: false,
      conflict: isConflict,
      forbidden: response.status === 403,
      status: response.status,
    };
  } catch {
    return { ok: false, conflict: false, forbidden: false, status: 500 };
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

export async function queryFirestoreByField(
  collectionId: string,
  fieldPath: string,
  value: string,
  authToken: string,
  limitCount: number = 50
): Promise<Array<{ id: string; data: Record<string, any>; updateTime?: string }>> {
  try {
    const baseUrl = getFirestoreBaseUrl();
    const response = await fetch(`${baseUrl}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit: limitCount,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) return [];
    const rows = (await response.json()) as Array<{
      document?: { name: string; fields?: Record<string, any>; updateTime?: string };
    }>;

    const results: Array<{ id: string; data: Record<string, any>; updateTime?: string }> = [];
    for (const row of rows) {
      if (row.document?.name) {
        const parts = row.document.name.split('/');
        const id = parts[parts.length - 1];
        results.push({
          id,
          data: unmarshalFirestoreDoc(row.document),
          updateTime: row.document.updateTime,
        });
      }
    }
    return results;
  } catch {
    return [];
  }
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
