import { auth } from '../lib/firebase/auth';
import { AnalysisInput, ResumeAnalysis } from '../types';

export class AnalysisError extends Error {
  constructor(message: string, public statusCode?: number) {
    super(message);
    this.name = 'AnalysisError';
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
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AnalysisError('Authentication required to analyze resume.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new AnalysisError('Authentication token expired or unavailable. Please sign in again.', 401);
  }

  const resumeText = input.extractedText?.trim();
  const hasFile = Boolean(input.resumeFile);

  if (!hasFile && (!resumeText || resumeText.length < 20)) {
    throw new AnalysisError('No readable resume text provided for analysis.', 400);
  }

  if (!input.targetRole?.trim()) {
    throw new AnalysisError('Target role is required.', 400);
  }

  const timeoutMs = options?.timeoutMs || 60000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };

  let body: BodyInit;

  // 1. JSON analysis request: when extracted resume text is available
  if (resumeText && resumeText.length >= 20) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({
      resumeText,
      targetRole: input.targetRole.trim(),
      experienceLevel: input.experienceLevel || 'Fresher',
      jobDescription: input.jobDescription?.trim() || '',
      resumeId:
        input.resumeId &&
        !input.resumeId.startsWith('local-') &&
        !input.resumeId.startsWith('temp-')
          ? input.resumeId
          : undefined,
      resumeFileName: input.resumeFileName || 'Resume.pdf',
    });
  } else if (input.resumeFile) {
    // 2. Multipart file upload request: when raw file is provided without client-side extracted text
    // CRITICAL: Do NOT manually set Content-Type header so browser automatically sets multipart boundary
    const formData = new FormData();
    formData.append('resume', input.resumeFile);
    formData.append('targetRole', input.targetRole.trim());
    formData.append('experienceLevel', input.experienceLevel || 'Fresher');
    if (input.jobDescription?.trim()) {
      formData.append('jobDescription', input.jobDescription.trim());
    }
    if (
      input.resumeId &&
      !input.resumeId.startsWith('local-') &&
      !input.resumeId.startsWith('temp-')
    ) {
      formData.append('resumeId', input.resumeId);
    }
    if (input.resumeFileName) {
      formData.append('resumeFileName', input.resumeFileName);
    }
    body = formData;
  } else {
    throw new AnalysisError(
      'Missing or insufficient resume text. Please provide readable resume content.',
      400
    );
  }

  let response: Response;
  try {
    response = await fetch('/api/analyze-resume', {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AnalysisError(
        'Resume analysis timed out after 60 seconds. The server or AI model took too long to complete. Please try again.',
        504
      );
    }
    const msg = err instanceof Error ? err.message : 'Network error';
    throw new AnalysisError(`Network connection failure: ${msg}`, 503);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let errorMessage = 'Unable to analyze your resume right now. Please try again in a moment.';
    try {
      const errorJson = await response.json();
      if (typeof errorJson?.error?.message === 'string') {
        errorMessage = errorJson.error.message;
      } else if (typeof errorJson?.error === 'string') {
        errorMessage = errorJson.error;
      } else if (typeof errorJson?.message === 'string') {
        errorMessage = errorJson.message;
      }
    } catch {
      // Handle non-JSON responses safely (e.g. 502/504 gateway error HTML)
      try {
        const errorText = await response.text();
        if (errorText && errorText.length < 200 && !errorText.includes('<!DOCTYPE')) {
          errorMessage = errorText;
        }
      } catch {
        // Keep default error message
      }
    }
    throw new AnalysisError(errorMessage, response.status);
  }

  let resultPayload: any;
  try {
    resultPayload = await response.json();
  } catch {
    throw new AnalysisError('Invalid server response format (expected JSON data).', 500);
  }

  const result: ResumeAnalysis = resultPayload?.data || resultPayload;
  if (!result || typeof result.overallScore !== 'number') {
    throw new AnalysisError('Incomplete or malformed analysis data received from server.', 500);
  }

  return result;
}

