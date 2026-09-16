import { auth } from '../lib/firebase/auth';
import { AnalysisInput, ResumeAnalysis } from '../types';

export class AnalysisError extends Error {
  constructor(message: string, public statusCode?: number) {
    super(message);
    this.name = 'AnalysisError';
  }
}

/**
 * Sends extracted resume text and target criteria to the backend Gemini endpoint
 * with the authenticated user's Firebase session token.
 */
export async function analyzeResume(input: AnalysisInput): Promise<ResumeAnalysis> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AnalysisError('Authentication required to analyze resume.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new AnalysisError('Authentication token expired or unavailable. Please sign in again.', 401);
  }

  const resumeText = input.extractedText?.trim();

  if (!resumeText || resumeText.length < 20) {
    throw new AnalysisError('No readable resume text provided for analysis.', 400);
  }

  if (!input.targetRole?.trim()) {
    throw new AnalysisError('Target role is required.', 400);
  }

  const response = await fetch('/api/analyze-resume', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      resumeText,
      targetRole: input.targetRole.trim(),
      experienceLevel: input.experienceLevel || 'Fresher',
      jobDescription: input.jobDescription?.trim() || '',
      resumeId: input.resumeId,
      resumeFileName: input.resumeFileName || 'Resume.pdf',
    }),
  });

  if (!response.ok) {
    let errorMessage = 'Unable to analyze your resume right now. Please try again in a moment.';
    try {
      const errorJson = await response.json();
      if (typeof errorJson?.error === 'string') {
        errorMessage = errorJson.error;
      } else if (errorJson?.error && typeof errorJson.error.message === 'string') {
        errorMessage = errorJson.error.message;
      }
    } catch {
      // Keep default user-friendly error message
    }
    throw new AnalysisError(errorMessage, response.status);
  }

  const resultPayload = await response.json();
  const result: ResumeAnalysis = resultPayload.data || resultPayload;
  return result;
}

