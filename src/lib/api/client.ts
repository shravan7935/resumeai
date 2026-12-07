/**
 * Centralized frontend API client utilities.
 * Supports optional cross-origin backend configuration via `VITE_API_BASE_URL`
 * (e.g. when static SPA is hosted on Vercel while Express + persistent disk run separately),
 * prevents invalid localhost targets in production, and parses non-JSON gateway/404 errors safely.
 */

export interface ParsedApiError {
  statusCode: number;
  code: string;
  message: string;
  requestId?: string;
}

function isLocalHostName(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

export function resolveApiBaseUrl(options?: {
  configuredBaseUrl?: string;
  browserOrigin?: string;
  isProd?: boolean;
}): string {
  const rawConfigured = (
    options?.configuredBaseUrl ??
    (typeof import.meta !== 'undefined'
      ? (import.meta.env?.VITE_API_BASE_URL as string | undefined)
      : '') ??
    ''
  ).trim();

  if (!rawConfigured) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(rawConfigured);
  } catch {
    throw new Error(
      'Invalid VITE_API_BASE_URL configuration. Expected an http(s) origin URL.'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid VITE_API_BASE_URL protocol. Expected http or https.');
  }

  const runtimeOrigin =
    options?.browserOrigin ??
    (typeof window !== 'undefined' ? window.location?.origin || '' : '');
  let runningOnLocalhost = true;
  if (runtimeOrigin) {
    try {
      runningOnLocalhost = isLocalHostName(new URL(runtimeOrigin).hostname);
    } catch {
      runningOnLocalhost = false;
    }
  }

  const isProd =
    options?.isProd ??
    (typeof import.meta !== 'undefined' ? Boolean(import.meta.env?.PROD) : false);

  if ((isProd || !runningOnLocalhost) && isLocalHostName(parsed.hostname)) {
    throw new Error(
      'Production frontend cannot target a localhost backend API URL. Configure VITE_API_BASE_URL with your public HTTPS backend URL.'
    );
  }

  const trimmedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${trimmedPath}`;
}

export function buildApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = resolveApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function mapErrorCodeToFriendlyMessage(params: {
  code?: string;
  statusCode?: number;
  serverMessage?: string;
}): string {
  const { code, statusCode, serverMessage } = params;

  switch (code) {
    case 'API_UNAVAILABLE':
      return (
        serverMessage ||
        'The analysis backend service is unavailable on this host. Ensure the Express API server is running or VITE_API_BASE_URL is configured.'
      );
    case 'AUTH_REQUIRED':
    case 'INVALID_SESSION':
    case 'INVALID_TOKEN':
    case 'UNAUTHORIZED':
      return serverMessage || 'Your sign-in session has expired. Please sign in again and retry.';
    case 'RESUME_NOT_FOUND':
    case 'RESUME_FILE_MISSING':
      return (
        serverMessage ||
        'The uploaded resume record or file could not be found in storage. Please upload your resume again.'
      );
    case 'FORBIDDEN_RESOURCE':
      return serverMessage || 'You do not have permission to access this resume or analysis job.';
    case 'STORAGE_UNAVAILABLE':
    case 'STORAGE_CAPACITY_EXCEEDED':
    case 'SERVERLESS_STORAGE_UNSUPPORTED':
      return (
        serverMessage ||
        'Private resume file storage is temporarily unavailable on the server. Please try again later.'
      );
    case 'JOB_PERSISTENCE_FAILED':
    case 'FIRESTORE_WRITE_FAILED':
    case 'FIRESTORE_READ_FAILED':
      return (
        serverMessage ||
        'Unable to create or read the analysis job in the database. Please try again shortly.'
      );
    case 'QUOTA_EXCEEDED':
    case 'RATE_LIMITED':
      return (
        serverMessage ||
        'AI or request rate limit reached. Please wait a moment and try again.'
      );
    case 'SERVICE_UNAVAILABLE':
      return (
        serverMessage ||
        'The Gemini AI service is temporarily experiencing high demand. Please try again in a few moments.'
      );
    case 'AI_TIMEOUT':
    case 'ANALYSIS_TIMEOUT':
    case 'GATEWAY_TIMEOUT':
      return (
        serverMessage ||
        'The analysis request timed out before finishing. Please retry in a moment.'
      );
    case 'MISSING_GEMINI_API_KEY':
    case 'API_KEY_ERROR':
    case 'INVALID_MODEL':
    case 'INVALID_SERVER_CONFIG':
      return (
        serverMessage ||
        'Server AI configuration is missing or invalid. Please check backend environment settings.'
      );
    case 'JOB_NOT_FOUND':
      return (
        serverMessage ||
        'The analysis job was not found or expired on the server. Click Retry Analysis to start a new scan.'
      );
    default:
      if (statusCode === 401) {
        return serverMessage || 'Your sign-in session has expired. Please sign in again.';
      }
      if (statusCode === 403) {
        return serverMessage || 'Access denied for this resume or resource.';
      }
      if (statusCode === 404 && !serverMessage) {
        return 'Requested API endpoint or resume resource was not found.';
      }
      if (statusCode === 429) {
        return serverMessage || 'Rate limit reached. Please wait a moment and try again.';
      }
      if (statusCode === 504) {
        return serverMessage || 'The server timed out while processing your request.';
      }
      return serverMessage || 'Unable to complete the request right now. Please try again.';
  }
}

/**
 * Safely reads a Fetch Response body ONCE and classifies JSON, plain-text, Vercel NOT_FOUND,
 * and HTML gateway responses into structured diagnostic errors without stream-already-read errors.
 */
export async function parseSafeApiError(
  response: Response,
  fallbackMessage: string
): Promise<ParsedApiError> {
  const statusCode = response.status || 500;
  const headerRequestId =
    typeof response.headers?.get === 'function'
      ? response.headers.get('x-request-id') || undefined
      : undefined;
  const contentType =
    typeof response.headers?.get === 'function'
      ? (response.headers.get('content-type') || '').toLowerCase()
      : '';
  const vercelError =
    typeof response.headers?.get === 'function'
      ? response.headers.get('x-vercel-error') || ''
      : '';

  let rawText = '';
  let parsedJson: Record<string, any> | null = null;

  if (typeof response.text === 'function') {
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }
    if (rawText && (contentType.includes('application/json') || rawText.trim().startsWith('{'))) {
      try {
        parsedJson = JSON.parse(rawText) as Record<string, any>;
      } catch {
        parsedJson = null;
      }
    }
  } else if (typeof response.json === 'function') {
    try {
      const jsonObj = await response.json();
      if (jsonObj && typeof jsonObj === 'object') {
        parsedJson = jsonObj as Record<string, any>;
      }
    } catch {
      parsedJson = null;
    }
  }

  if (parsedJson) {
    const code =
      typeof parsedJson.error?.code === 'string'
        ? parsedJson.error.code
        : typeof parsedJson.code === 'string'
        ? parsedJson.code
        : undefined;
    const rawMsg =
      typeof parsedJson.error?.message === 'string'
        ? parsedJson.error.message
        : typeof parsedJson.error === 'string'
        ? parsedJson.error
        : typeof parsedJson.message === 'string'
        ? parsedJson.message
        : undefined;
    const requestId =
      typeof parsedJson.requestId === 'string' ? parsedJson.requestId : headerRequestId;

    return {
      statusCode,
      code: code || (statusCode === 401 ? 'INVALID_SESSION' : 'API_ERROR'),
      message: mapErrorCodeToFriendlyMessage({
        code,
        statusCode,
        serverMessage: rawMsg || fallbackMessage,
      }),
      requestId,
    };
  }

  const trimmed = rawText.trim();
  const looksLikeHtml = trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html');
  const looksLikeVercelNotFound =
    Boolean(vercelError) ||
    /NOT_FOUND/i.test(trimmed) ||
    /The page could not be found/i.test(trimmed);

  if (statusCode === 404 && (looksLikeVercelNotFound || looksLikeHtml || !contentType.includes('application/json'))) {
    return {
      statusCode: 404,
      code: 'API_UNAVAILABLE',
      message:
        'Backend API endpoint not found (HTTP 404). This static deployment does not have the ResumeAI Express API server connected.',
      requestId: headerRequestId,
    };
  }

  if (statusCode === 502 || statusCode === 503 || statusCode === 504 || looksLikeHtml) {
    return {
      statusCode,
      code: statusCode === 504 ? 'GATEWAY_TIMEOUT' : 'API_UNAVAILABLE',
      message:
        statusCode === 504
          ? 'The backend or serverless host timed out (HTTP 504). Please try again.'
          : `The backend API server returned an unexpected non-JSON response (HTTP ${statusCode}).`,
      requestId: headerRequestId,
    };
  }

  const safePlainText =
    trimmed && trimmed.length < 220 && !looksLikeHtml ? trimmed : fallbackMessage;

  return {
    statusCode,
    code: statusCode === 401 ? 'INVALID_SESSION' : 'API_ERROR',
    message: mapErrorCodeToFriendlyMessage({
      statusCode,
      serverMessage: safePlainText,
    }),
    requestId: headerRequestId,
  };
}
