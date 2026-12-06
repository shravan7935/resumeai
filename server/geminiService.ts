import { loadServerEnv } from './config/loadEnv';
loadServerEnv();
import { GoogleGenAI, Type } from '@google/genai';

// =========================================================================
// Centralized Gemini Service Configuration & Singleton Client
// =========================================================================

/**
 * Dynamically resolves the configured Gemini model identifier from the GEMINI_MODEL
 * environment variable, defaulting to 'gemini-3.6-flash'.
 */
export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.6-flash';
}

export function getGeminiFallbackModels(): string[] {
  const primary = getGeminiModel();
  const envVal = process.env.GEMINI_FALLBACK_MODELS;
  const rawList =
    envVal !== undefined
      ? envVal
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : process.env.NODE_ENV === 'test'
        ? []
        : [
            'gemini-3.5-flash-lite',
            'gemini-flash-lite-latest',
            'gemini-3.5-flash',
            'gemini-3.1-flash-lite-preview',
            'gemini-3-flash-preview',
            'gemini-3.1-flash-lite',
            'gemini-4-neon',
            'gemini-4-hydrogen',
            'gemini-4-carbon',
          ];

  const seen = new Set<string>([primary]);
  const result: string[] = [];
  for (const model of rawList) {
    if (!seen.has(model)) {
      seen.add(model);
      result.push(model);
    }
  }
  return result;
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
    const httpTimeoutMs = Number(process.env.GEMINI_HTTP_TIMEOUT_MS) || 18000;
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: httpTimeoutMs,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

/**
 * Builds model-aware request config that eliminates hidden thinking-token stalls
 * and avoids heavy grammar-decoding timeouts on models where JSON-mode outperforms responseSchema.
 */
export function buildGeminiAnalysisConfig(params: {
  modelName: string;
  systemInstruction: string;
  responseSchema?: unknown;
  temperature?: number;
  maxOutputTokens?: number;
  abortSignal?: AbortSignal;
}): Record<string, any> {
  const lower = params.modelName.toLowerCase();
  const supportsZeroThinking =
    lower.includes('gemini-2.5') ||
    lower.includes('gemini-3') ||
    lower.includes('gemini-4') ||
    lower.includes('flash');

  // Finite-state responseSchema decoding causes latency spikes on full flash / gemini-4 models,
  // whereas flash-lite models handle full responseSchema cleanly.
  const avoidHeavySchemaDecoding =
    (lower.includes('gemini-3-flash') ||
      lower.includes('gemini-3.5-flash') ||
      lower.includes('gemini-3.6-flash') ||
      lower.includes('gemini-4') ||
      lower.includes('flash-latest')) &&
    !lower.includes('lite');

  const config: Record<string, any> = {
    systemInstruction: params.systemInstruction,
    temperature: params.temperature ?? 0.2,
    maxOutputTokens: params.maxOutputTokens ?? 2800,
    responseMimeType: 'application/json',
  };

  if (params.responseSchema && !avoidHeavySchemaDecoding) {
    config.responseSchema = params.responseSchema;
  }

  if (supportsZeroThinking) {
    config.thinkingConfig = { thinkingBudget: 0 };
  }

  if (params.abortSignal) {
    config.abortSignal = params.abortSignal;
  }

  return config;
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

export function prepareResumeTextForPrompt(text: string, maxChars: number = 24000): string {
  const cleaned = sanitizePromptDelimiterTags(normalizeInputText(text));
  if (cleaned.length <= maxChars) {
    return cleaned;
  }
  const headChars = Math.floor(maxChars * 0.7);
  const tailChars = maxChars - headChars - 60;
  return `${cleaned.slice(0, headChars).trim()}\n\n[... middle section truncated for length ...]\n\n${cleaned.slice(-tailChars).trim()}`;
}

const PROMPT_BOUNDARY_TAG_REGEX =
  /<\s*(\/?)\s*(CANDIDATE_RESUME|JOB_DESCRIPTION|CANDIDATE_BULLET|JOB_CONTEXT|USER_NOTES|TARGET_ROLE|SYSTEM_INSTRUCTION)\b([^>]*)>/gi;

/**
 * Neutralizes literal prompt delimiter tags (e.g. `</CANDIDATE_RESUME>`, `</JOB_DESCRIPTION>`)
 * inside untrusted user/document text while preserving legitimate characters such as `C++`, `a < b`, and emails.
 */
export function sanitizePromptDelimiterTags(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(PROMPT_BOUNDARY_TAG_REGEX, (_full, slash: string, tag: string, attrs: string) => {
    const cleanAttrs = attrs ? attrs.trim() : '';
    return `[${slash}${tag.toUpperCase()}${cleanAttrs ? ` ${cleanAttrs}` : ''}]`;
  });
}

/**
 * Normalizes, escapes prompt delimiter tags, and wraps untrusted user content in clear XML boundaries.
 */
export function wrapUntrustedPromptContent(
  tagName: string,
  rawText: string,
  options?: { maxChars?: number }
): string {
  const safeBody = options?.maxChars
    ? prepareResumeTextForPrompt(rawText, options.maxChars)
    : sanitizePromptDelimiterTags(normalizeInputText(rawText));
  return `<${tagName}>\n${safeBody}\n</${tagName}>`;
}

/**
 * Resolves the per-attempt AI timeout window in milliseconds (default 15s, minimum 5s).
 */
export function getPerAttemptAiTimeoutMs(): number {
  const configured = Number(process.env.GEMINI_ANALYSIS_TIMEOUT_MS);
  return Number.isFinite(configured) && configured >= 5000 ? configured : 15000;
}

/**
 * Executes a structured JSON Gemini generation request with bounded per-attempt timeout,
 * model-aware config (`thinkingBudget: 0` where supported), and primary-to-fallback failover.
 */
export async function executeGeminiJsonWithFallback(params: {
  requestId: string;
  contents: string;
  systemInstruction: string;
  responseSchema?: unknown;
  temperature?: number;
  maxOutputTokens?: number;
  perAttemptTimeoutMs?: number;
  onRetry?: () => void;
  onModelFallback?: (fromModel: string, toModel: string, reason: string) => Promise<void> | void;
  onModelAttempt?: (info: { modelName: string; attempt: number }) => void;
  onModelSuccess?: (info: { modelName: string; durationMs: number }) => void;
}): Promise<{ response: any; modelName: string; durationMs: number }> {
  const ai = getGeminiClient();
  const attemptTimeoutMs =
    params.perAttemptTimeoutMs && params.perAttemptTimeoutMs >= 1000
      ? params.perAttemptTimeoutMs
      : getPerAttemptAiTimeoutMs();
  let activeModelName = getGeminiModel();
  const startMs = Date.now();

  const response = await callGeminiWithFallback(
    async (modelName) => {
      activeModelName = modelName;
      const abortSignal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(attemptTimeoutMs)
          : undefined;

      const config = buildGeminiAnalysisConfig({
        modelName,
        systemInstruction: params.systemInstruction,
        responseSchema: params.responseSchema,
        temperature: params.temperature ?? 0.2,
        maxOutputTokens: params.maxOutputTokens ?? 2800,
        abortSignal,
      });

      const geminiPromise = ai.models.generateContent({
        model: modelName,
        contents: params.contents,
        config,
      });

      let timer: NodeJS.Timeout | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), attemptTimeoutMs);
      });

      try {
        return await Promise.race([geminiPromise, timeoutPromise]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    params.requestId,
    {
      onRetry: params.onRetry,
      onModelFallback: params.onModelFallback,
      onModelAttempt: params.onModelAttempt,
      onModelSuccess: params.onModelSuccess,
    }
  );

  return {
    response,
    modelName: activeModelName,
    durationMs: Date.now() - startMs,
  };
}

/**
 * Executes a Gemini operation across the primary model and configured fallback models.
 * Retries transient errors once per model, fails fast on auth/bad-request errors,
 * and fails over immediately on 503 high-demand, 404 unsupported-model, or timeout errors.
 */
export async function callGeminiWithFallback<T>(
  action: (modelName: string) => Promise<T>,
  requestId: string,
  options?: {
    maxRetriesPerModel?: number;
    onRetry?: () => void;
    onModelFallback?: (fromModel: string, toModel: string, reason: string) => void;
    onModelAttempt?: (info: { modelName: string; attempt: number }) => void;
    onModelSuccess?: (info: { modelName: string; durationMs: number }) => void;
  }
): Promise<T> {
  const models = [getGeminiModel(), ...getGeminiFallbackModels()];
  const maxRetriesPerModel = options?.maxRetriesPerModel ?? (models.length > 1 ? 1 : 2);
  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    const modelName = models[i];
    const modelStart = Date.now();
    try {
      let attemptNum = 0;
      const result = await callGeminiWithRetry(
        () => {
          attemptNum += 1;
          options?.onModelAttempt?.({ modelName, attempt: attemptNum });
          return action(modelName);
        },
        requestId,
        maxRetriesPerModel,
        options?.onRetry,
        { failFastOnTimeout: i < models.length - 1 }
      );
      options?.onModelSuccess?.({ modelName, durationMs: Date.now() - modelStart });
      return result;
    } catch (err: unknown) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const errLower = errMsg.toLowerCase();

      const isPermanentAuthOrInput =
        errLower.includes('api key') ||
        errLower.includes('api_key') ||
        errLower.includes('gemini_api_key') ||
        errLower.includes('unauthenticated') ||
        errLower.includes('api_key_invalid') ||
        errLower.includes('permission_denied') ||
        errLower.includes('401') ||
        errLower.includes('403') ||
        errLower.includes('invalid_argument') ||
        errLower.includes('malformed');

      if (isPermanentAuthOrInput || i === models.length - 1) {
        throw err;
      }

      const nextModel = models[i + 1];
      if (options?.onModelFallback) {
        options.onModelFallback(modelName, nextModel, errMsg.slice(0, 120));
      } else {
        console.warn(
          `[ResumeAI] [${requestId}] Switching Gemini model from "${modelName}" to "${nextModel}" due to: ${errMsg.slice(0, 100)}`
        );
      }
    }
  }

  throw lastError;
}

/**
 * Normalizes input text by stripping control characters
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
    (errorLower.includes('404') && errorLower.includes('model')) ||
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
  onRetry?: () => void,
  retryOptions?: { failFastOnTimeout?: boolean }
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
        errLower.includes('malformed') ||
        errLower.includes('no longer available') ||
        (errLower.includes('404') && errLower.includes('model'));

      const isTimeoutError =
        errMessage === 'GEMINI_TIMEOUT' ||
        errLower.includes('aborted') ||
        errLower.includes('timed out');

      const isCapacityOrRateError =
        errMessage.includes('503') ||
        errMessage.includes('429') ||
        errLower.includes('unavailable') ||
        errLower.includes('resource_exhausted') ||
        errLower.includes('high demand') ||
        errLower.includes('quota');

      // Do not retry permanent errors, and fail over immediately on model timeout or capacity/quota when backup models exist
      if (
        isAuthError ||
        isClientError ||
        (retryOptions?.failFastOnTimeout && (isTimeoutError || isCapacityOrRateError)) ||
        attempt > maxRetries
      ) {
        throw err;
      }

      // Check if transient error (500, 503, 429, network socket reset, etc.)
      const isTransient =
        errMessage.includes('500') ||
        errMessage.includes('503') ||
        errMessage.includes('429') ||
        errMessage.includes('INTERNAL') ||
        errMessage.includes('UNAVAILABLE') ||
        errMessage.includes('RESOURCE_EXHAUSTED') ||
        errMessage.includes('fetch failed') ||
        errMessage.includes('ECONNRESET') ||
        errMessage.includes('ETIMEDOUT');

      if (!isTransient) {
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
