import dotenv from 'dotenv';
dotenv.config();
import { GoogleGenAI, Type } from '@google/genai';

// =========================================================================
// Centralized Gemini Service Configuration & Singleton Client
// =========================================================================

/**
 * Dynamically resolves the configured Gemini model identifier from the GEMINI_MODEL
 * environment variable, defaulting to 'gemini-3.8-flash'.
 */
export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
}

/**
 * Model identifier configured via GEMINI_MODEL environment variable.
 * Defaults to 'gemini-3.8-flash'.
 */
export const DEFAULT_GEMINI_MODEL = getGeminiModel();

let geminiClient: GoogleGenAI | null = null;

/**
 * Validates the server-side Gemini API key configuration without logging the key.
 */
export function validateGeminiConfig(): { isValid: boolean; model: string; message: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const isValid = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length >= 10);
  const model = getGeminiModel();

  return {
    isValid,
    model,
    message: isValid
      ? 'Gemini API configuration validated.'
      : 'GEMINI_API_KEY environment variable is missing, placeholder, or invalid. Please configure it in your .env file.',
  };
}

/**
 * Returns the lazily initialized GoogleGenAI singleton client.
 * Strictly verifies API key presence and never prints secrets.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.length < 10) {
    throw new Error('GEMINI_API_KEY environment variable is missing or unconfigured.');
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

/**
 * Resets the cached Gemini client singleton (useful for testing and configuration reloads).
 */
export function resetGeminiClient(): void {
  geminiClient = null;
}

// =========================================================================
// Input Normalization & Anti-Injection Sanitization
// =========================================================================

/**
 * Normalizes input text by collapsing excessive whitespace, stripping binary/control artifacts,
 * and ensuring clean semantic boundaries before sending to Gemini.
 */
export function normalizeInputText(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '') // remove non-printable control chars (preserve \t, \n)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{3,}/g, '  ') // collapse long horizontal spaces
    .replace(/\n{4,}/g, '\n\n\n') // collapse excessive blank lines
    .trim();
}

// =========================================================================
// Safe JSON Parsing & Malformed AI Output Handling
// =========================================================================

/**
 * Safely parses JSON strings returned by Gemini AI, handling markdown code fences
 * (```json ... ```) or leading/trailing tokens if present.
 */
export function safeParseJson<T = Record<string, unknown>>(text: string | null | undefined): T | null {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const jsonMatch = trimmed.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

// =========================================================================
// Error Classification & Leak Prevention
// =========================================================================

/**
 * Classifies an error thrown during a Gemini AI operation into standard HTTP status,
 * error code, and user-facing message without exposing API keys, tokens, or stack traces.
 */
export function classifyGeminiError(
  error: unknown,
  defaultCode: string,
  defaultMessage: string
): {
  statusCode: number;
  code: string;
  message: string;
} {
  const errorMsg = error instanceof Error ? error.message : String(error);
  const errorLower = errorMsg.toLowerCase();

  // 1. Timeout detection
  if (
    errorMsg === 'GEMINI_TIMEOUT' ||
    errorLower.includes('timeout') ||
    errorLower.includes('timed out') ||
    errorLower.includes('etimedout')
  ) {
    return {
      statusCode: 504,
      code: 'AI_TIMEOUT',
      message: 'AI operation timed out. Please try again in a moment.',
    };
  }

  // 2. API Key / Authentication errors (fails fast, clear error message, no leaked keys)
  const isApiKeyError =
    errorLower.includes('api key') ||
    errorLower.includes('api_key') ||
    errorLower.includes('gemini_api_key') ||
    errorLower.includes('unauthenticated') ||
    errorLower.includes('api_key_invalid') ||
    errorLower.includes('permission_denied');

  if (isApiKeyError) {
    return {
      statusCode: 500,
      code: 'API_KEY_ERROR',
      message: 'Gemini API key is not configured or is invalid. Please check your environment settings.',
    };
  }

  // 3. Quota / Upstream Rate Limiting
  const isQuotaError =
    errorLower.includes('resource_exhausted') ||
    errorLower.includes('quota') ||
    errorLower.includes('rate_limit') ||
    errorLower.includes('429');

  if (isQuotaError) {
    return {
      statusCode: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'AI service rate limit reached. Please wait a moment and try again.',
    };
  }

  // 4. Upstream 503 / High Demand / Service Unavailable
  const isUnavailableError =
    errorLower.includes('503') ||
    errorLower.includes('unavailable') ||
    errorLower.includes('high demand') ||
    errorLower.includes('spikes in demand');

  if (isUnavailableError) {
    return {
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'The AI model is currently experiencing high demand. Please try again in a few moments.',
    };
  }

  // 5. Invalid or Unsupported Model
  const isModelError =
    errorLower.includes('model not found') ||
    (errorLower.includes('models/') && errorLower.includes('not found')) ||
    errorLower.includes('unsupported model') ||
    (errorLower.includes('invalid') && errorLower.includes('model'));

  if (isModelError) {
    return {
      statusCode: 400,
      code: 'INVALID_MODEL',
      message: 'The configured Gemini model is unsupported or not found. Please verify your model configuration.',
    };
  }

  // 6. Default fallback
  return {
    statusCode: 500,
    code: defaultCode,
    message: defaultMessage,
  };
}

// =========================================================================
// Transient Error Retry Policy with Exponential Backoff
// =========================================================================

/**
 * Safe Gemini caller with exponential backoff for transient errors.
 * Only retries transient server/network errors (max 2 retries = 3 attempts).
 * Fails fast on authentication, bad request, or invalid inputs.
 */
export async function callGeminiWithRetry<T>(
  action: () => Promise<T>,
  requestId: string,
  maxRetries: number = 2,
  onRetry?: () => void
): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      return await action();
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : String(err);
      const errLower = errMessage.toLowerCase();

      const isAuthError =
        errLower.includes('api key') ||
        errLower.includes('api_key') ||
        errLower.includes('gemini_api_key') ||
        errLower.includes('unauthenticated') ||
        errLower.includes('api_key_invalid') ||
        errLower.includes('401') ||
        errLower.includes('403');

      const isClientError =
        errLower.includes('400') ||
        errLower.includes('invalid_argument') ||
        errLower.includes('malformed');

      // Do not retry permanent errors
      if (isAuthError || isClientError || attempt > maxRetries) {
        throw err;
      }

      // Check if transient error (503, 429, network socket reset, etc.)
      const isTransient =
        errMessage.includes('503') ||
        errMessage.includes('UNAVAILABLE') ||
        errMessage.includes('RESOURCE_EXHAUSTED') ||
        errMessage.includes('fetch failed') ||
        errMessage.includes('ECONNRESET') ||
        errMessage.includes('ETIMEDOUT');

      if (!isTransient && attempt > maxRetries) {
        throw err;
      }

      if (onRetry) {
        onRetry();
      }

      const backoffDelay = Math.min(1000 * Math.pow(2, attempt - 1), 4000);
      console.warn(
        `[ResumeAI] [${requestId}] Gemini transient error (attempt ${attempt}/${maxRetries + 1}): "${errMessage.substring(0, 100)}". Retrying in ${backoffDelay}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, backoffDelay));
    }
  }
}
