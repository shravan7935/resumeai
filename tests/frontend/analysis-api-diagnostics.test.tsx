// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import {
  buildApiUrl,
  resolveApiBaseUrl,
  parseSafeApiError,
} from '../../src/lib/api/client';
import {
  startAnalysisJob,
  getAnalysisJobStatus,
  AnalysisError,
} from '../../src/services/geminiService';
import { AnalyzingPage } from '../../src/pages/AnalyzingPage';
import { auth } from '../../src/lib/firebase/auth';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as AnalysisContextModule from '../../src/context/AnalysisContext';
import { ToastProvider } from '../../src/components/ui/Toast';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'uid-client-1',
      getIdToken: vi.fn(async () => 'mock-id-token-1'),
    },
  },
}));

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(() => ({
    currentUser: { uid: 'uid-client-1', getIdToken: vi.fn(async () => 'mock-id-token-1') },
  })),
}));

vi.mock('../../src/context/AnalysisContext', () => ({
  useAnalysis: vi.fn(() => ({
    currentAnalysis: null,
    saveAnalysisResult: vi.fn(),
  })),
}));

vi.mock('../../src/services/analysisService', () => ({
  createAnalysis: vi.fn(async () => ({ id: 'doc-temp-1' })),
  updateAnalysis: vi.fn(async () => undefined),
}));

vi.mock('../../src/services/resumeService', () => ({
  getResume: vi.fn(),
  resolveResumeText: vi.fn(),
}));

describe('Frontend API Client, Vercel 404 Diagnostics, & Retry Behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    (auth as any).currentUser = {
      uid: 'uid-client-1',
      getIdToken: vi.fn(async () => 'mock-id-token-1'),
    };
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: (auth as any).currentUser,
    } as any);
  });

  describe('API Base URL Configuration', () => {
    it('uses same-origin relative /api path when VITE_API_BASE_URL is unset', () => {
      expect(resolveApiBaseUrl({ configuredBaseUrl: '' })).toBe('');
      expect(buildApiUrl('/api/analyze-resume/jobs')).toBe('/api/analyze-resume/jobs');
    });

    it('accepts valid HTTPS backend base URL and rejects localhost in production builds', () => {
      expect(
        resolveApiBaseUrl({
          configuredBaseUrl: 'https://api.resumeai-backend.example.com/',
          browserOrigin: 'https://resumeai-ten.vercel.app',
          isProd: true,
        })
      ).toBe('https://api.resumeai-backend.example.com');

      expect(() =>
        resolveApiBaseUrl({
          configuredBaseUrl: 'http://localhost:3000',
          browserOrigin: 'https://resumeai-ten.vercel.app',
          isProd: true,
        })
      ).toThrow(/cannot target a localhost backend API URL/i);
    });
  });

  describe('Vercel 404 / Gateway HTML / Expired Session Handling', () => {
    it('parses Vercel 404 text/plain response cleanly without body-stream-already-read errors', async () => {
      const response = new Response('The page could not be found\n\nNOT_FOUND', {
        status: 404,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'x-vercel-error': 'NOT_FOUND',
        },
      });

      const parsed = await parseSafeApiError(response, 'Fallback');
      expect(parsed.statusCode).toBe(404);
      expect(parsed.code).toBe('API_UNAVAILABLE');
      expect(parsed.message).toMatch(/Express API server/i);
    });

    it('surfaces clear API_UNAVAILABLE diagnostic from startAnalysisJob on Vercel 404', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(
          new Response('The page could not be found\n\nNOT_FOUND', {
            status: 404,
            headers: { 'content-type': 'text/plain', 'x-vercel-error': 'NOT_FOUND' },
          })
        )
      );

      await expect(
        startAnalysisJob({
          resumeFileName: 'Sudhir_Resume.pdf',
          resumeFileType: 'application/pdf',
          resumeFileSize: '120 KB',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Fresher',
          extractedText: 'Sudhir Kumar Full Stack Developer React Node.js TypeScript portfolio.',
        })
      ).rejects.toMatchObject({
        name: 'AnalysisError',
        code: 'API_UNAVAILABLE',
        statusCode: 404,
      });
    });

    it('surfaces API_UNAVAILABLE when fetch fails due to offline/unreachable backend', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')));

      await expect(
        startAnalysisJob({
          resumeFileName: 'Sudhir_Resume.pdf',
          resumeFileType: 'application/pdf',
          resumeFileSize: '120 KB',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Fresher',
          extractedText: 'Sudhir Kumar Full Stack Developer React Node.js TypeScript portfolio.',
        })
      ).rejects.toMatchObject({
        code: 'API_UNAVAILABLE',
        statusCode: 503,
      });
    });

    it('refreshes expired Firebase token once on 401 before failing with session expired error', async () => {
      const mockGetIdToken = vi
        .fn()
        .mockResolvedValueOnce('stale-token')
        .mockResolvedValueOnce('fresh-token');
      (auth as any).currentUser = { uid: 'uid-client-1', getIdToken: mockGetIdToken };

      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                error: { code: 'INVALID_SESSION', message: 'Session expired' },
                requestId: 'req-exp-1',
              }),
              { status: 401, headers: { 'content-type': 'application/json' } }
            )
          )
          .mockResolvedValueOnce(
            new Response(
              JSON.stringify({
                data: {
                  jobId: 'job-refreshed-1',
                  status: 'pending',
                  stage: 'upload_validated',
                  stageLabel: 'Validated',
                  progress: 12,
                  attemptNumber: 1,
                  fileName: 'Sudhir_Resume.pdf',
                  targetRole: 'Full Stack Developer',
                  experienceLevel: 'Fresher',
                  jobDescriptionProvided: false,
                  createdAtMs: Date.now(),
                  updatedAtMs: Date.now(),
                },
              }),
              { status: 202, headers: { 'content-type': 'application/json' } }
            )
          )
      );

      const job = await startAnalysisJob({
        resumeFileName: 'Sudhir_Resume.pdf',
        resumeFileType: 'application/pdf',
        resumeFileSize: '120 KB',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        extractedText: 'Sudhir Kumar Full Stack Developer React Node.js TypeScript portfolio.',
      });

      expect(mockGetIdToken).toHaveBeenNthCalledWith(2, true);
      expect(job.jobId).toBe('job-refreshed-1');
    });
  });

  describe('AnalyzingPage UI Diagnostics & Duplicate Retry Prevention', () => {
    it('shows API unavailable diagnostic + Reference ID when backend returns 404, prevents overlapping retries, and recovers cleanly', async () => {
      let attempt = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/api/analyze-resume/jobs') && !url.includes('job-')) {
            attempt++;
            if (attempt === 1) {
              return new Response('The page could not be found\n\nNOT_FOUND', {
                status: 404,
                headers: {
                  'content-type': 'text/plain',
                  'x-vercel-error': 'NOT_FOUND',
                  'x-request-id': 'req-vercel-404',
                },
              });
            }
            return new Response(
              JSON.stringify({
                data: {
                  jobId: 'job-retry-ok',
                  status: 'completed',
                  stage: 'completed',
                  stageLabel: 'Done',
                  progress: 100,
                  attemptNumber: 2,
                  fileName: 'Sudhir_Resume.pdf',
                  targetRole: 'Full Stack Developer',
                  experienceLevel: 'Fresher',
                  jobDescriptionProvided: false,
                  createdAtMs: Date.now(),
                  updatedAtMs: Date.now(),
                },
              }),
              { status: 202, headers: { 'content-type': 'application/json' } }
            );
          }

          return new Response(
            JSON.stringify({
              data: {
                jobId: 'job-retry-ok',
                status: 'completed',
                stage: 'completed',
                stageLabel: 'Completed',
                progress: 100,
                attemptNumber: 2,
                fileName: 'Sudhir_Resume.pdf',
                targetRole: 'Full Stack Developer',
                experienceLevel: 'Fresher',
                jobDescriptionProvided: false,
                createdAtMs: Date.now(),
                updatedAtMs: Date.now(),
                result: {
                  overallScore: 88,
                  atsScore: 85,
                  contentScore: 86,
                  skillsScore: 89,
                  experienceScore: 80,
                  formattingScore: 90,
                  keywordScore: 84,
                  roleMatchScore: 88,
                  summary: 'Strong profile.',
                  strengths: [],
                  weaknesses: [],
                  missingSkills: [],
                  missingKeywords: [],
                  recommendations: [],
                  jobReadiness: { level: 'Strong', summary: 'Ready' },
                  matchedSkills: ['React'],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        })
      );

      render(
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              {
                pathname: '/analyzing',
                state: {
                  resumeFileName: 'Sudhir_Resume.pdf',
                  targetRole: 'Full Stack Developer',
                  experienceLevel: 'Fresher',
                  extractedText:
                    'Sudhir Kumar Full Stack Developer with React, Node.js, TypeScript, Express.',
                },
              },
            ]}
          >
            <Routes>
              <Route path="/analyzing" element={<AnalyzingPage />} />
              <Route path="/analyze" element={<div>Upload Page</div>} />
              <Route path="/results/:id" element={<div>Results View</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      );

      const matches = await screen.findAllByText(
        /This static deployment does not have the ResumeAI Express API server connected/i
      );
      expect(matches.length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Reference ID: req-vercel-404/i)).toBeInTheDocument();

      const retryBtn = screen.getByRole('button', { name: /retry analysis/i });
      fireEvent.click(retryBtn);
      fireEvent.click(retryBtn); // Rapid second click should be ignored cleanly

      await waitFor(() => {
        expect(screen.getByText('Analysis Ready!')).toBeInTheDocument();
      });
      expect(attempt).toBe(2);
    });

    it('falls back seamlessly to synchronous /api/analyze-resume if polling hits 404 JOB_NOT_FOUND', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.endsWith('/api/analyze-resume/jobs')) {
            return new Response(
              JSON.stringify({
                data: {
                  jobId: 'job-evicted-404',
                  status: 'pending',
                  stage: 'upload_validated',
                  stageLabel: 'Validated',
                  progress: 12,
                  attemptNumber: 1,
                  fileName: 'Sudhir_Resume.pdf',
                  targetRole: 'Full Stack Developer',
                  experienceLevel: 'Fresher',
                  jobDescriptionProvided: false,
                  createdAtMs: Date.now(),
                  updatedAtMs: Date.now(),
                },
              }),
              { status: 202, headers: { 'content-type': 'application/json' } }
            );
          }

          if (url.includes('/api/analyze-resume/jobs/job-evicted-404')) {
            return new Response(
              JSON.stringify({
                success: false,
                error: { code: 'JOB_NOT_FOUND', message: 'Analysis job not found or expired.' },
              }),
              { status: 404, headers: { 'content-type': 'application/json' } }
            );
          }

          if (url.endsWith('/api/analyze-resume')) {
            return new Response(
              JSON.stringify({
                success: true,
                data: {
                  overallScore: 89,
                  atsScore: 87,
                  contentScore: 86,
                  skillsScore: 90,
                  experienceScore: 82,
                  formattingScore: 91,
                  keywordScore: 85,
                  roleMatchScore: 89,
                  summary: 'Recovered via direct synchronous analysis.',
                  strengths: [],
                  weaknesses: [],
                  missingSkills: [],
                  missingKeywords: [],
                  recommendations: [],
                  jobReadiness: { level: 'Strong', summary: 'Ready' },
                  matchedSkills: ['React', 'Node.js'],
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }

          return new Response('{}', { status: 404 });
        })
      );

      render(
        <ToastProvider>
          <MemoryRouter
            initialEntries={[
              {
                pathname: '/analyzing',
                state: {
                  resumeFileName: 'Sudhir_Resume.pdf',
                  targetRole: 'Full Stack Developer',
                  experienceLevel: 'Fresher',
                  extractedText:
                    'Sudhir Kumar Full Stack Developer with React, Node.js, TypeScript, Express.',
                },
              },
            ]}
          >
            <Routes>
              <Route path="/analyzing" element={<AnalyzingPage />} />
              <Route path="/results/:id" element={<div>Results View</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Analysis Ready!')).toBeInTheDocument();
      });
    });
  });
});
