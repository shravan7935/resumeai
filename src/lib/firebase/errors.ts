export type FirestoreErrorKind =
  | 'permission_denied'
  | 'unauthenticated'
  | 'missing_index'
  | 'unavailable'
  | 'invalid_argument'
  | 'not_found'
  | 'unknown';

export interface ClassifiedFirestoreError {
  kind: FirestoreErrorKind;
  code: string;
  httpStatus: number;
  retryable: boolean;
  shouldFallbackToLocal: boolean;
  userMessage: string;
  originalError: unknown;
}

function extractErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code.trim().toLowerCase() : '';
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '';
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message || '');
  }
  return typeof error === 'string' ? error : '';
}

/**
 * Classifies Firestore / Firebase client errors into deterministic operational categories
 * without mutating or discarding the original error object.
 */
export function classifyFirestoreError(error: unknown): ClassifiedFirestoreError {
  const code = extractErrorCode(error);
  const message = extractErrorMessage(error);
  const lowerMsg = message.toLowerCase();

  if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
    return {
      kind: 'permission_denied',
      code: 'permission-denied',
      httpStatus: 403,
      retryable: false,
      shouldFallbackToLocal: false,
      userMessage:
        'You do not have permission to access this cloud data. Please verify your account session.',
      originalError: error,
    };
  }

  if (code === 'unauthenticated' || code.endsWith('/unauthenticated')) {
    return {
      kind: 'unauthenticated',
      code: 'unauthenticated',
      httpStatus: 401,
      retryable: false,
      shouldFallbackToLocal: false,
      userMessage: 'Your authentication session expired. Please sign in again.',
      originalError: error,
    };
  }

  if (
    code === 'failed-precondition' ||
    code.endsWith('/failed-precondition') ||
    lowerMsg.includes('requires an index') ||
    lowerMsg.includes('composite index')
  ) {
    return {
      kind: 'missing_index',
      code: code || 'failed-precondition',
      httpStatus: 503,
      retryable: false,
      shouldFallbackToLocal: false,
      userMessage:
        'This cloud query requires a Firestore index that is missing or still building. Please wait or deploy indexes and retry.',
      originalError: error,
    };
  }

  if (code === 'invalid-argument' || code.endsWith('/invalid-argument')) {
    return {
      kind: 'invalid_argument',
      code: 'invalid-argument',
      httpStatus: 400,
      retryable: false,
      shouldFallbackToLocal: false,
      userMessage: 'Invalid database query parameters were supplied.',
      originalError: error,
    };
  }

  if (code === 'not-found' || code.endsWith('/not-found')) {
    return {
      kind: 'not_found',
      code: 'not-found',
      httpStatus: 404,
      retryable: false,
      shouldFallbackToLocal: false,
      userMessage: 'The requested cloud record could not be found.',
      originalError: error,
    };
  }

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'cancelled' ||
    lowerMsg.includes('timed out') ||
    lowerMsg.includes('timeout') ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('client is offline')
  ) {
    return {
      kind: 'unavailable',
      code: code || 'unavailable',
      httpStatus: 503,
      retryable: true,
      shouldFallbackToLocal: true,
      userMessage:
        'Cloud database is temporarily unavailable. Check your internet connection and try again.',
      originalError: error,
    };
  }

  return {
    kind: 'unknown',
    code: code || 'unknown',
    httpStatus: 500,
    retryable: true,
    shouldFallbackToLocal: true,
    userMessage: 'Unable to complete cloud database operation. Please try again.',
    originalError: error,
  };
}

/**
 * Logs structured, privacy-safe Firestore diagnostics without exposing user content or tokens.
 */
export function logFirestoreDiagnostic(operation: string, error: unknown): ClassifiedFirestoreError {
  const classified = classifyFirestoreError(error);
  console.warn('[FirestoreDiagnostic]', {
    operation,
    kind: classified.kind,
    code: classified.code,
    retryable: classified.retryable,
  });
  return classified;
}

/**
 * Attaches the original underlying error via standard `cause` for upstream diagnostics.
 */
export function withErrorCause<T extends Error>(err: T, originalError: unknown): T {
  try {
    (err as Error & { cause?: unknown }).cause = originalError;
  } catch {
    // Ignore non-extensible error instances
  }
  return err;
}
