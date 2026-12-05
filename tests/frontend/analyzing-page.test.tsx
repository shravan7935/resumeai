// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AnalyzingPage } from '../../src/pages/AnalyzingPage';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as AnalysisContextModule from '../../src/context/AnalysisContext';
import * as geminiClientModule from '../../src/services/geminiService';
import * as analysisServiceModule from '../../src/services/analysisService';
import * as localStoreModule from '../../src/lib/storage/localStore';
import { ToastProvider } from '../../src/components/ui/Toast';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../src/context/AnalysisContext', () => ({
  useAnalysis: vi.fn(),
}));

vi.mock('../../src/services/geminiService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/geminiService')>();
  return {
    ...actual,
    startAnalysisJob: vi.fn(),
    pollAnalysisJob: vi.fn(),
  };
});

vi.mock('../../src/services/analysisService', () => ({
  createAnalysis: vi.fn(),
  updateAnalysis: vi.fn(),
}));

vi.mock('../../src/services/resumeService', () => ({
  getResume: vi.fn(),
  resolveResumeText: vi.fn(),
}));

vi.mock('../../src/lib/storage/localStore', () => ({
  saveLocalAnalysis: vi.fn(),
}));

const sampleAnalysisResult = {
  overallScore: 86,
  atsScore: 84,
  contentScore: 85,
  skillsScore: 88,
  experienceScore: 76,
  formattingScore: 90,
  keywordScore: 82,
  roleMatchScore: 85,
  summary: 'Strong Full Stack Developer fresher resume.',
  strengths: [{ title: 'Modern Stack', description: 'React and Node.js skills highlighted clearly.' }],
  weaknesses: [{ title: 'Impact Metrics', description: 'Quantify API latency and user volume.', priority: 'High' as const }],
  missingSkills: ['Docker'],
  missingKeywords: ['CI/CD'],
  recommendations: [
    {
      priority: 'High' as const,
      section: 'Projects',
      title: 'Add performance metrics',
      description: 'Include response times and scale figures.',
    },
  ],
  jobReadiness: {
    level: 'Good' as const,
    summary: 'Ready for fresher full stack interviews.',
  },
  matchedSkills: [{ name: 'React', status: 'matched' as const }],
};

describe('AnalyzingPage - Async Job Pipeline, Refresh Recovery, and Error Handling', () => {
  const mockSaveAnalysisResult = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();

    (AuthContextModule.useAuth as any).mockReturnValue({
      currentUser: {
        uid: 'user-analyzing-1',
        displayName: 'Sudhir',
        email: 'sudhir@example.com',
      },
    });

    (AnalysisContextModule.useAnalysis as any).mockReturnValue({
      currentAnalysis: null,
      saveAnalysisResult: mockSaveAnalysisResult,
    });

    (analysisServiceModule.createAnalysis as any).mockResolvedValue({ id: 'firestore-analysis-1' });
    (analysisServiceModule.updateAnalysis as any).mockResolvedValue(undefined);
  });

  function renderAnalyzingRoute(initialEntry: any) {
    return render(
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/analyzing" element={<AnalyzingPage />} />
            <Route path="/results/:id" element={<div>Results Page Loaded</div>} />
            <Route path="/analyze" element={<div>Upload Page</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    );
  }

  it('tracks real backend stages and reaches 100% completion after saving results', async () => {
    (geminiClientModule.startAnalysisJob as any).mockResolvedValue({
      jobId: 'job-ui-1',
      status: 'processing',
      stage: 'upload_validated',
      stageLabel: 'Validating resume & job configuration...',
      progress: 12,
      attemptNumber: 1,
      fileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescriptionProvided: false,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    });

    (geminiClientModule.pollAnalysisJob as any).mockImplementation(
      async (_jobId: string, opts: any) => {
        opts?.onProgress?.({
          jobId: 'job-ui-1',
          status: 'processing',
          stage: 'ai_analysis',
          stageLabel: 'Running Gemini AI diagnostics...',
          progress: 60,
          attemptNumber: 1,
          fileName: 'Sudhir_Resume.pdf',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Fresher',
          jobDescriptionProvided: false,
          createdAtMs: 1000,
          updatedAtMs: 1500,
        });

        return {
          jobId: 'job-ui-1',
          status: 'completed',
          stage: 'completed',
          stageLabel: 'Analysis complete',
          progress: 100,
          attemptNumber: 1,
          fileName: 'Sudhir_Resume.pdf',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Fresher',
          jobDescriptionProvided: false,
          createdAtMs: 1000,
          updatedAtMs: 2000,
          result: sampleAnalysisResult,
        };
      }
    );

    renderAnalyzingRoute({
      pathname: '/analyzing',
      state: {
        resumeFileName: 'Sudhir_Resume.pdf',
        resumeFileType: 'PDF Document',
        resumeFileSize: '120 KB',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        jobDescription: '',
        extractedText: 'Sudhir Full Stack Developer React Node.js TypeScript Express MongoDB.',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Analysis Ready!')).toBeDefined();
    });

    expect(screen.getByText('100%')).toBeDefined();
    expect(analysisServiceModule.updateAnalysis).toHaveBeenCalledWith(
      'firestore-analysis-1',
      expect.objectContaining({ status: 'completed', overallScore: 86 })
    );
    expect(localStoreModule.saveLocalAnalysis).toHaveBeenCalled();
    expect(mockSaveAnalysisResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'firestore-analysis-1', overallScore: 86 })
    );
  });

  it('recovers an active ?jobId= on page refresh without calling startAnalysisJob again or using fake sample text', async () => {
    (geminiClientModule.pollAnalysisJob as any).mockResolvedValue({
      jobId: 'job-refresh-42',
      status: 'completed',
      stage: 'completed',
      stageLabel: 'Analysis complete',
      progress: 100,
      attemptNumber: 1,
      fileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescriptionProvided: false,
      createdAtMs: 1000,
      updatedAtMs: 2500,
      result: sampleAnalysisResult,
    });

    renderAnalyzingRoute('/analyzing?jobId=job-refresh-42');

    await waitFor(() => {
      expect(screen.getByText('Analysis Ready!')).toBeDefined();
    });

    expect(geminiClientModule.startAnalysisJob).not.toHaveBeenCalled();
    expect(geminiClientModule.pollAnalysisJob).toHaveBeenCalledWith(
      'job-refresh-42',
      expect.any(Object)
    );
  });

  it('shows clear error on job failure and allows retrying cleanly with forceRetry=true', async () => {
    (geminiClientModule.startAnalysisJob as any).mockResolvedValue({
      jobId: 'job-retry-1',
      status: 'processing',
      stage: 'upload_validated',
      stageLabel: 'Validating...',
      progress: 12,
      attemptNumber: 1,
      fileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescriptionProvided: false,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    });

    (geminiClientModule.pollAnalysisJob as any)
      .mockRejectedValueOnce(new Error('Gemini upstream timed out after fallback.'))
      .mockResolvedValueOnce({
        jobId: 'job-retry-1',
        status: 'completed',
        stage: 'completed',
        stageLabel: 'Analysis complete',
        progress: 100,
        attemptNumber: 2,
        fileName: 'Sudhir_Resume.pdf',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        jobDescriptionProvided: false,
        createdAtMs: 1000,
        updatedAtMs: 3000,
        result: sampleAnalysisResult,
      });

    renderAnalyzingRoute({
      pathname: '/analyzing',
      state: {
        resumeFileName: 'Sudhir_Resume.pdf',
        resumeFileType: 'PDF Document',
        resumeFileSize: '120 KB',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        extractedText: 'Sudhir Full Stack Developer React Node.js TypeScript fresher resume text.',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Unable to Complete Analysis')).toBeDefined();
    });

    const retryBtn = screen.getByRole('button', { name: /Retry Analysis/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Analysis Ready!')).toBeDefined();
    });

    expect(geminiClientModule.startAnalysisJob).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({ attemptNumber: 2, forceRetry: true })
    );
  });

  it('falls back gracefully to localStore when Firestore persistence throws during completion', async () => {
    (analysisServiceModule.createAnalysis as any).mockRejectedValue(
      new Error('Firestore permission denied or offline')
    );

    (geminiClientModule.startAnalysisJob as any).mockResolvedValue({
      jobId: 'job-fb-err',
      status: 'processing',
      stage: 'upload_validated',
      stageLabel: 'Validating...',
      progress: 12,
      attemptNumber: 1,
      fileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescriptionProvided: false,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    });

    (geminiClientModule.pollAnalysisJob as any).mockResolvedValue({
      jobId: 'job-fb-err',
      status: 'completed',
      stage: 'completed',
      stageLabel: 'Analysis complete',
      progress: 100,
      attemptNumber: 1,
      fileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescriptionProvided: false,
      createdAtMs: 1000,
      updatedAtMs: 2500,
      result: sampleAnalysisResult,
    });

    renderAnalyzingRoute({
      pathname: '/analyzing',
      state: {
        resumeFileName: 'Sudhir_Resume.pdf',
        resumeFileType: 'PDF Document',
        resumeFileSize: '120 KB',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        extractedText: 'Sudhir Full Stack Developer React Node.js TypeScript fresher resume text.',
      },
    });

    await waitFor(() => {
      expect(screen.getByText('Analysis Ready!')).toBeDefined();
    });

    expect(localStoreModule.saveLocalAnalysis).toHaveBeenCalled();
    expect(mockSaveAnalysisResult).toHaveBeenCalledWith(
      expect.objectContaining({ overallScore: 86 })
    );
  });

  it('shows session-expired error cleanly without falling back to sample text on blank visit', async () => {
    renderAnalyzingRoute('/analyzing');

    await waitFor(() => {
      expect(screen.getByText('Unable to Complete Analysis')).toBeDefined();
    });

    expect(screen.getByText(/Analysis session expired or resume content is missing/i)).toBeDefined();
    expect(geminiClientModule.startAnalysisJob).not.toHaveBeenCalled();
  });
});
