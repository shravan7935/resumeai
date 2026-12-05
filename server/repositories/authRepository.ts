import { getServerConfig } from '../config/env';
import { UserNotificationProfile } from '../types';
import { unmarshalFirestoreDoc } from '../utils/firestoreMarshal';
import { analysisCacheRepository } from './analysisCacheRepository';
import {
  getServiceAccountAccessToken,
  resetServiceAccountTokenCache,
  resolveAuthToken,
} from './firestoreClient';

export interface VerifiedSessionInfo {
  uid: string;
  email?: string;
  displayName?: string;
  emailVerified?: boolean;
}

/**
 * Verifies a Firebase ID token using Google Identity Toolkit REST API.
 * Returns the authenticated user's UID or null if invalid.
 */
export async function verifyFirebaseToken(idToken: string): Promise<string | null> {
  const session = await verifyFirebaseSession(idToken);
  return session ? session.uid : null;
}

/**
 * Verifies a Firebase ID token and returns UID + verified email/displayName if present.
 */
export async function verifyFirebaseSession(idToken: string): Promise<VerifiedSessionInfo | null> {
  if (!idToken || typeof idToken !== 'string') return null;

  const trimmedToken = idToken.trim();
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmedToken)) {
    return null;
  }

  const cfg = getServerConfig();
  const saToken =
    cfg.firebaseProjectId && cfg.firebaseServiceAccountJson
      ? await getServiceAccountAccessToken()
      : null;

  if (!saToken && !cfg.firebaseApiKey) {
    console.error(
      '[ResumeAI Auth] Server configuration error: neither Firebase service account nor FIREBASE_API_KEY is configured.'
    );
    return null;
  }

  try {
    let response: Response;
    if (saToken) {
      response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${cfg.firebaseProjectId}/accounts:lookup`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${saToken}`,
          },
          body: JSON.stringify({ idToken: trimmedToken }),
          signal: AbortSignal.timeout(8000),
        }
      );

      if (response.status === 401) {
        resetServiceAccountTokenCache();
        const refreshed = await getServiceAccountAccessToken();
        if (refreshed && refreshed !== saToken) {
          response = await fetch(
            `https://identitytoolkit.googleapis.com/v1/projects/${cfg.firebaseProjectId}/accounts:lookup`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${refreshed}`,
              },
              body: JSON.stringify({ idToken: trimmedToken }),
              signal: AbortSignal.timeout(8000),
            }
          );
        }
      }
    } else {
      response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${cfg.firebaseApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: trimmedToken }),
          signal: AbortSignal.timeout(8000),
        }
      );
    }

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };
    const userRecord = data?.users && Array.isArray(data.users) ? data.users[0] : undefined;
    if (
      userRecord &&
      typeof userRecord.localId === 'string' &&
      userRecord.localId.trim()
    ) {
      if (userRecord.disabled === true) {
        return null;
      }
      return {
        uid: userRecord.localId.trim(),
        email: typeof userRecord.email === 'string' ? userRecord.email.trim() : undefined,
        displayName:
          typeof userRecord.displayName === 'string'
            ? userRecord.displayName.trim()
            : undefined,
        ...(typeof userRecord.emailVerified === 'boolean'
          ? { emailVerified: userRecord.emailVerified }
          : {}),
      };
    }
    return null;
  } catch (err) {
    console.error(
      '[ResumeAI Auth] Exception during token verification:',
      (err as Error)?.message || 'Unknown network error'
    );
    return null;
  }
}

/**
 * Verifies that a resume document exists and is owned by the authenticated UID.
 * Enforces strict fail-closed authorization.
 */
export async function verifyResumeOwnership(
  resumeId: string,
  authenticatedUid: string,
  idToken: string
): Promise<{
  exists: boolean;
  owned: boolean;
  fileName?: string;
  targetRole?: string;
  experienceLevel?: string;
  downloadUrl?: string;
}> {
  if (
    !resumeId ||
    typeof resumeId !== 'string' ||
    !authenticatedUid ||
    typeof authenticatedUid !== 'string' ||
    !idToken ||
    typeof idToken !== 'string'
  ) {
    return { exists: false, owned: false };
  }

  const cleanResumeId = resumeId.trim();
  const cleanUid = authenticatedUid.trim();

  if (!cleanResumeId || cleanResumeId.length > 256 || !cleanUid) {
    return { exists: false, owned: false };
  }

  const cfg = getServerConfig();

  try {
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/resumes/${encodeURIComponent(cleanResumeId)}`;
    const response = await fetch(firestoreUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken.trim()}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404) {
      return { exists: false, owned: false };
    }
    if (response.status === 403) {
      return { exists: true, owned: false };
    }
    if (!response.ok) {
      return { exists: false, owned: false };
    }

    const docData = (await response.json()) as {
      fields?: {
        userId?: { stringValue?: string };
        fileName?: { stringValue?: string };
        targetRole?: { stringValue?: string };
        experienceLevel?: { stringValue?: string };
        downloadUrl?: { stringValue?: string };
      };
    };

    const docUserId = docData?.fields?.userId?.stringValue;
    const fileName = docData?.fields?.fileName?.stringValue;
    const targetRole = docData?.fields?.targetRole?.stringValue;
    const experienceLevel = docData?.fields?.experienceLevel?.stringValue;
    const downloadUrl = docData?.fields?.downloadUrl?.stringValue;

    if (!docUserId || docUserId !== cleanUid) {
      return { exists: true, owned: false };
    }

    return {
      exists: true,
      owned: true,
      fileName,
      targetRole,
      experienceLevel,
      downloadUrl,
    };
  } catch (err) {
    console.error(
      '[ResumeAI Auth] Exception during resume ownership verification:',
      (err as Error)?.message || 'Unknown network error'
    );
    return { exists: false, owned: false };
  }
}

/**
 * Retrieves an analysis document from shared persistent cache or Firestore.
 * Enforces strict fail-closed zero-trust ownership verification.
 */
export async function getAuthenticatedAnalysis(
  analysisId: string,
  authenticatedUid: string,
  idToken: string
): Promise<{ exists: boolean; owned: boolean; data?: any }> {
  if (
    !analysisId ||
    typeof analysisId !== 'string' ||
    !authenticatedUid ||
    typeof authenticatedUid !== 'string' ||
    !idToken ||
    typeof idToken !== 'string'
  ) {
    return { exists: false, owned: false };
  }

  const cleanAnalysisId = analysisId.trim();
  const cleanUid = authenticatedUid.trim();

  // 1. Check shared cache first (enforces TTL and strict user isolation)
  const cached = await analysisCacheRepository.get(cleanAnalysisId, cleanUid, idToken);
  if (cached.hit) {
    if (!cached.owned) {
      return { exists: true, owned: false };
    }
    if (cached.data) {
      return { exists: true, owned: true, data: cached.data };
    }
  }

  const cfg = getServerConfig();

  try {
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/analyses/${encodeURIComponent(cleanAnalysisId)}`;
    const response = await fetch(firestoreUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken.trim()}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404) {
      return { exists: false, owned: false };
    }
    if (response.status === 403) {
      return { exists: true, owned: false };
    }
    if (!response.ok) {
      return { exists: false, owned: false };
    }

    const docJson = await response.json();
    const data = unmarshalFirestoreDoc(docJson);
    data.id = cleanAnalysisId;

    if (!data.userId || data.userId !== cleanUid) {
      return { exists: true, owned: false };
    }

    // Populate shared cache for subsequent export requests across instances
    await analysisCacheRepository.set(cleanAnalysisId, cleanUid, data, idToken);

    return { exists: true, owned: true, data };
  } catch (err) {
    console.error(
      '[ResumeAI Auth] Error retrieving analysis from Firestore:',
      (err as Error)?.message || 'Unknown network error'
    );
    return { exists: false, owned: false };
  }
}

/**
 * Retrieves a job match document from Firestore via the REST API with the user's ID token.
 * Enforces strict fail-closed zero-trust ownership.
 */
export async function getAuthenticatedJobMatch(
  jobMatchId: string,
  authenticatedUid: string,
  idToken: string
): Promise<{ exists: boolean; owned: boolean; data?: any }> {
  if (
    !jobMatchId ||
    typeof jobMatchId !== 'string' ||
    !authenticatedUid ||
    typeof authenticatedUid !== 'string' ||
    !idToken ||
    typeof idToken !== 'string'
  ) {
    return { exists: false, owned: false };
  }

  const cleanJobMatchId = jobMatchId.trim();
  const cleanUid = authenticatedUid.trim();
  const cfg = getServerConfig();

  try {
    const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/jobMatches/${encodeURIComponent(cleanJobMatchId)}`;
    const response = await fetch(firestoreUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken.trim()}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404) {
      return { exists: false, owned: false };
    }
    if (response.status === 403) {
      return { exists: true, owned: false };
    }
    if (!response.ok) {
      return { exists: false, owned: false };
    }

    const docJson = await response.json();
    const data = unmarshalFirestoreDoc(docJson);
    data.id = cleanJobMatchId;

    if (!data.userId || data.userId !== cleanUid) {
      return { exists: true, owned: false };
    }

    return { exists: true, owned: true, data };
  } catch (err) {
    console.error(
      '[ResumeAI Auth] Error retrieving job match from Firestore:',
      (err as Error)?.message || 'Unknown network error'
    );
    return { exists: false, owned: false };
  }
}

/**
 * Fetches a user's persisted notification preferences and verified email from Firestore users/{uid}.
 */
export async function getUserNotificationProfile(
  uid: string,
  idToken?: string,
  fallbackSession?: { email?: string; displayName?: string }
): Promise<UserNotificationProfile | null> {
  if (!uid) return null;

  const cfg = getServerConfig();
  const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });

  if (authToken && cfg.firebaseProjectId) {
    try {
      const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${cfg.firebaseProjectId}/databases/${cfg.firebaseDatabaseId}/documents/users/${encodeURIComponent(uid)}`;
      const response = await fetch(firestoreUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (response.ok) {
        const docJson = await response.json();
        const data = unmarshalFirestoreDoc(docJson);
        const email =
          (typeof data.email === 'string' && data.email.trim()) ||
          fallbackSession?.email ||
          '';

        return {
          uid,
          email,
          displayName:
            (typeof data.displayName === 'string' && data.displayName.trim()) ||
            (typeof data.name === 'string' && data.name.trim()) ||
            fallbackSession?.displayName,
          emailAlerts: data.emailAlerts !== undefined ? Boolean(data.emailAlerts) : true,
          matchAlerts: data.matchAlerts !== undefined ? Boolean(data.matchAlerts) : true,
        };
      }
    } catch {
      // Fall through to fallback session
    }
  }

  if (fallbackSession?.email) {
    return {
      uid,
      email: fallbackSession.email,
      displayName: fallbackSession.displayName,
      emailAlerts: true,
      matchAlerts: true,
    };
  }

  return null;
}
