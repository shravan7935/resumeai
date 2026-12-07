import { auth } from '../lib/firebase/auth';
import {
  buildApiUrl,
  mapErrorCodeToFriendlyMessage,
  parseSafeApiError,
} from '../lib/api/client';
import { AnalysisInput, ResumeAnalysis } from '../types';

export class AnalysisError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public code?: string,
    public requestId?: string
  ) {
    super(message);
    this.name = 'AnalysisError';
  }
}

export type AnalysisJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type AnalysisJobStage =
  | 'upload_validated'
  | 'extracting_text'
  | 'preprocessing'
  | 'ai_analysis'
  | 'validating_response'
  | 'saving_results'
  | 'completed'
  | 'failed';

export interface AnalysisJobState {
  jobId: string;
  status: AnalysisJobStatus;
  stage: AnalysisJobStage;
  stageLabel: string;
  progress: number;
  attemptNumber: number;
  existingJob?: boolean;
  resumeId?: string;
  fileName: string;
  targetRole: string;
  experienceLevel: string;
  jobDescriptionProvided: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  result?: ResumeAnalysis;
  error?: {
    code?: string;
    message: string;
  };
}

async function requireAuthToken(forceRefresh = false): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AnalysisError(
      'Authentication required to analyze resume.',
      401,
      'AUTH_REQUIRED'
    );
  }

  const idToken = await currentUser.getIdToken(forceRefresh);
  if (!idToken) {
    throw new AnalysisError(
      'Authentication token expired or unavailable. Please sign in again.',
      401,
      'INVALID_SESSION'
    );
  }

  return idToken;
}

function getSafeCloudResumeId(resumeId?: string): string | undefined {
  if (!resumeId || resumeId.startsWith('local-') || resumeId.startsWith('temp-')) {
    return undefined;
  }
  return resumeId;
}

function buildAnalysisRequestInit(
  input: AnalysisInput,
  idToken: string,
  extra?: { attemptNumber?: number; forceRetry?: boolean }
): { headers: Record<string, string>; body: BodyInit } {
  const resumeText = input.extractedText?.trim();
  const hasFile = Boolean(input.resumeFile);

  if (!hasFile && (!resumeText || resumeText.length < 20)) {
    throw new AnalysisError('No readable resume text provided for analysis.', 400);
  }

  if (!input.targetRole?.trim()) {
    throw new AnalysisError('Target role is required.', 400);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  const safeResumeId = getSafeCloudResumeId(input.resumeId);

  // 1. JSON analysis request: when extracted resume text is available
  if (resumeText && resumeText.length >= 20) {
    headers['Content-Type'] = 'application/json';
    const payload: Record<string, unknown> = {
      resumeText,
      targetRole: input.targetRole.trim(),
      experienceLevel: input.experienceLevel || 'Fresher',
      jobDescription: input.jobDescription?.trim() || '',
      resumeId: safeResumeId,
      resumeFileName: input.resumeFileName || 'Resume.pdf',
    };
    if (typeof extra?.attemptNumber === 'number') {
      payload.attemptNumber = extra.attemptNumber;
    }
    if (typeof extra?.forceRetry === 'boolean') {
      payload.forceRetry = extra.forceRetry;
    }
    return { headers, body: JSON.stringify(payload) };
  }

  // 2. Multipart file upload request: when raw file is provided without client-side extracted text
  // CRITICAL: Do NOT manually set Content-Type header so browser automatically sets multipart boundary
  if (input.resumeFile) {
    const formData = new FormData();
    formData.append('resume', input.resumeFile);
    formData.append('targetRole', input.targetRole.trim());
    formData.append('experienceLevel', input.experienceLevel || 'Fresher');
    if (input.jobDescription?.trim()) {
      formData.append('jobDescription', input.jobDescription.trim());
    }
    if (safeResumeId) {
      formData.append('resumeId', safeResumeId);
    }
    if (input.resumeFileName) {
      formData.append('resumeFileName', input.resumeFileName);
    }
    if (typeof extra?.attemptNumber === 'number') {
      formData.append('attemptNumber', String(extra.attemptNumber));
    }
    if (typeof extra?.forceRetry === 'boolean') {
      formData.append('forceRetry', String(extra.forceRetry));
    }
    return { headers, body: formData };
  }

  throw new AnalysisError(
    'Missing or insufficient resume text. Please provide readable resume content.',
    400
  );
}

async function parseSafeJsonSuccess(
  response: Response,
  malformedMessage: string
): Promise<any> {
  const headerRequestId =
    typeof response.headers?.get === 'function'
      ? response.headers.get('x-request-id') || undefined
      : undefined;

  if (typeof response.text === 'function') {
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      throw new AnalysisError(malformedMessage, 500, 'INVALID_RESPONSE', headerRequestId);
    }

    const trimmed = rawText.trim();
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      throw new AnalysisError(
        'Backend API endpoint returned HTML instead of JSON. Ensure the ResumeAI backend server is connected.',
        502,
        'API_UNAVAILABLE',
        headerRequestId
      );
    }

    try {
      return JSON.parse(rawText);
    } catch {
      throw new AnalysisError(malformedMessage, 500, 'INVALID_RESPONSE', headerRequestId);
    }
  }

  if (typeof response.json === 'function') {
    try {
      return await response.json();
    } catch {
      throw new AnalysisError(malformedMessage, 500, 'INVALID_RESPONSE', headerRequestId);
    }
  }

  throw new AnalysisError(malformedMessage, 500, 'INVALID_RESPONSE', headerRequestId);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (externalSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AnalysisError(timeoutMessage, 504, 'ANALYSIS_TIMEOUT');
    }
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new AnalysisError(
      `Unable to reach the analysis server (${msg}). Please check your connection or backend availability.`,
      503,
      'API_UNAVAILABLE'
    );
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Sends extracted resume text or file and target criteria to the backend Gemini endpoint
 * with the authenticated user's Firebase session token.
 * Features bounded request timeouts, safe response validation, and clean error propagation.
 */
export async function analyzeResume(
  input: AnalysisInput,
  options?: { timeoutMs?: number }
): Promise<ResumeAnalysis> {
  const idToken = await requireAuthToken();
  const { headers, body } = buildAnalysisRequestInit(input, idToken);

  const timeoutMs = options?.timeoutMs || 90000;
  const endpointUrl = buildApiUrl('/api/analyze-resume');
  const seconds = Math.round(timeoutMs / 1000);
  const response = await fetchWithTimeout(
    endpointUrl,
    { method: 'POST', headers, body },
    timeoutMs,
    `Resume analysis timed out after ${seconds} seconds. The server or AI model took too long to complete. Please try again.`
  );

  if (!response.ok) {
    const parsedErr = await parseSafeApiError(
      response,
      'Unable to analyze your resume right now. Please try again in a moment.'
    );
    throw new AnalysisError(
      parsedErr.message,
      parsedErr.statusCode,
      parsedErr.code,
      parsedErr.requestId
    );
  }

  const resultPayload = await parseSafeJsonSuccess(
    response,
    'Invalid server response format (expected JSON data).'
  );

  const result: ResumeAnalysis = resultPayload?.data || resultPayload;
  if (!result || typeof result.overallScore !== 'number') {
    throw new AnalysisError('Incomplete or malformed analysis data received from server.', 500);
  }

  return result;
}

/**
 * Starts (or resumes an active deduplicated) background resume analysis job on the backend.
 * Returns immediately with job metadata and initial stage progress.
 */
export async function startAnalysisJob(
  input: AnalysisInput,
  options?: { timeoutMs?: number; attemptNumber?: number; forceRetry?: boolean }
): Promise<AnalysisJobState> {
  const timeoutMs = options?.timeoutMs || 30000;
  const endpointUrl = buildApiUrl('/api/analyze-resume/jobs');

  let idToken = await requireAuthToken();
  let reqInit = buildAnalysisRequestInit(input, idToken, {
    attemptNumber: options?.attemptNumber,
    forceRetry: options?.forceRetry,
  });

  let response = await fetchWithTimeout(
    endpointUrl,
    { method: 'POST', headers: reqInit.headers, body: reqInit.body },
    timeoutMs,
    'Starting the resume analysis job timed out. Please check your connection and try again.'
  );

  // Refresh Firebase ID token once automatically if session token just expired
  if (response.status === 401 && auth.currentUser) {
    try {
      idToken = await requireAuthToken(true);
      reqInit = buildAnalysisRequestInit(input, idToken, {
        attemptNumber: options?.attemptNumber,
        forceRetry: options?.forceRetry,
      });
      response = await fetchWithTimeout(
        endpointUrl,
        { method: 'POST', headers: reqInit.headers, body: reqInit.body },
        timeoutMs,
        'Starting the resume analysis job timed out. Please check your connection and try again.'
      );
    } catch {
      // Fall through to 401 error parsing below
    }
  }

  if (!response.ok) {
    const parsedErr = await parseSafeApiError(
      response,
      'Unable to start resume analysis right now. Please try again.'
    );
    throw new AnalysisError(
      parsedErr.message,
      parsedErr.statusCode,
      parsedErr.code,
      parsedErr.requestId
    );
  }

  const payload = await parseSafeJsonSuccess(
    response,
    'Invalid server response format when starting analysis job.'
  );

  const job: AnalysisJobState = payload?.data || payload;
  if (!job || !job.jobId) {
    throw new AnalysisError('Malformed analysis job response from server.', 500);
  }

  return job;
}

/**
 * Fetches the current backend processing status and stage progress for an analysis job.
 */
export async function getAnalysisJobStatus(
  jobId: string,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<AnalysisJobState> {
  const cleanJobId = jobId?.trim();
  if (!cleanJobId) {
    throw new AnalysisError('Analysis job ID is missing.', 400, 'INVALID_INPUT');
  }

  let idToken = await requireAuthToken();
  const timeoutMs = options?.timeoutMs || 15000;
  const endpointUrl = buildApiUrl(`/api/analyze-resume/jobs/${encodeURIComponent(cleanJobId)}`);

  let response = await fetchWithTimeout(
    endpointUrl,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
    },
    timeoutMs,
    'Status check timed out while contacting the server.',
    options?.signal
  );

  if (response.status === 401 && auth.currentUser) {
    try {
      idToken = await requireAuthToken(true);
      response = await fetchWithTimeout(
        endpointUrl,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}` },
        },
        timeoutMs,
        'Status check timed out while contacting the server.',
        options?.signal
      );
    } catch {
      // Fall through to 401 error handling
    }
  }

  if (!response.ok) {
    const parsedErr = await parseSafeApiError(
      response,
      'Failed to fetch resume analysis status.'
    );
    throw new AnalysisError(
      parsedErr.message,
      parsedErr.statusCode,
      parsedErr.code,
      parsedErr.requestId
    );
  }

  const payload = await parseSafeJsonSuccess(
    response,
    'Invalid server status response format.'
  );

  const job: AnalysisJobState = payload?.data || payload;
  if (!job || !job.jobId) {
    throw new AnalysisError('Malformed job status payload received from server.', 500);
  }

  return job;
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Polls an analysis job until completion or failure with bounded overall wait,
 * real progress callbacks, abort cleanup, and transient poll-error tolerance.
 */
export async function pollAnalysisJob(
  jobId: string,
  options?: {
    signal?: AbortSignal;
    maxWaitMs?: number;
    pollIntervalMs?: number;
    onProgress?: (job: AnalysisJobState) => void;
  }
): Promise<AnalysisJobState> {
  const maxWaitMs = options?.maxWaitMs ?? 120000;
  const pollIntervalMs = options?.pollIntervalMs ?? 700;
  const startedAt = Date.now();
  let consecutiveTransientErrors = 0;

  while (true) {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (Date.now() - startedAt > maxWaitMs) {
      throw new AnalysisError(
        'Resume analysis took longer than expected to finish on the server. Please retry or refresh to check status.',
        504
      );
    }

    let job: AnalysisJobState;
    try {
      job = await getAnalysisJobStatus(jobId, { signal: options?.signal });
      consecutiveTransientErrors = 0;
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (
        err instanceof AnalysisError &&
        err.statusCode &&
        [400, 401, 403, 404, 422].includes(err.statusCode)
      ) {
        throw err;
      }
      consecutiveTransientErrors += 1;
      if (consecutiveTransientErrors > 3) {
        throw err;
      }
      await delayWithSignal(pollIntervalMs, options?.signal);
      continue;
    }

    options?.onProgress?.(job);

    if (job.status === 'completed') {
      if (!job.result || typeof job.result.overallScore !== 'number') {
        throw new AnalysisError(
          'Incomplete or malformed analysis data received from server.',
          500
        );
      }
      return job;
    }

    if (job.status === 'failed') {
      const code = job.error?.code;
      const friendlyMessage = mapErrorCodeToFriendlyMessage({
        code,
        serverMessage: job.error?.message,
      });
      throw new AnalysisError(friendlyMessage, 500, code);
    }

    await delayWithSignal(pollIntervalMs, options?.signal);
  }
}

