// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { JobMatchPage } from '../../src/pages/JobMatchPage';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as resumeServiceModule from '../../src/services/resumeService';
import * as jobMatchServiceModule from '../../src/services/jobMatchService';
import { ToastProvider } from '../../src/components/ui/Toast';
import { Resume, JobMatchResult } from '../../src/types';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../src/services/resumeService', () => ({
  getUserResumes: vi.fn(),
  resolveResumeText: vi.fn(),
  ResumeAccessError: class extends Error {
    code: string;
    constructor(msg: string, code = 'ACCESS_ERROR') {
      super(msg);
      this.code = code;
    }
  },
}));

vi.mock('../../src/services/jobMatchService', () => ({
  matchJobWithGemini: vi.fn(),
  createJobMatch: vi.fn(),
  getUserJobMatches: vi.fn(),
  getJobMatch: vi.fn(),
  deleteJobMatch: vi.fn(),
  JobMatchError: class extends Error {
    status: number;
    constructor(msg: string, status = 400) {
      super(msg);
      this.status = status;
    }
  },
}));

describe('JobMatchPage - UI State & Resume Selection Flow', () => {
  const mockUser = {
    uid: 'user-frontend-1',
    displayName: 'Sudhir User',
    email: 'sudhir@example.com',
  };

  const sampleResumes: Resume[] = [
    {
      id: 'res-id-1',
      userId: 'user-frontend-1',
      fileName: 'Sudhir_Resume.pdf',
      fileType: 'application/pdf',
      fileSize: 40000,
      storagePath: 'users/user-frontend-1/resumes/res-id-1/Sudhir_Resume.pdf',
      downloadUrl: '',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Mid-Senior',
      createdAt: '2026-10-15T09:00:00.000Z',
    },
    {
      id: 'res-id-2',
      userId: 'user-frontend-1',
      fileName: 'Sudhir_Resume.pdf',
      fileType: 'application/pdf',
      fileSize: 42000,
      storagePath: 'users/user-frontend-1/resumes/res-id-2/Sudhir_Resume.pdf',
      downloadUrl: '',
      targetRole: 'Backend Developer',
      experienceLevel: 'Senior',
      createdAt: '2026-10-15T10:00:00.000Z',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: mockUser as any,
      isAuthenticated: true,
      loading: false,
    } as any);

    vi.mocked(resumeServiceModule.getUserResumes).mockResolvedValue([...sampleResumes]);
    vi.mocked(jobMatchServiceModule.getUserJobMatches).mockResolvedValue([]);
  });

  it('renders uploaded resumes and allows selecting between two resumes with the same filename', async () => {
    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Full Stack Developer')).toBeInTheDocument();
      expect(screen.getByText('Backend Developer')).toBeInTheDocument();
    });

    const resumeCards = screen.getAllByText('Sudhir_Resume.pdf');
    expect(resumeCards.length).toBe(2);

    // Click second resume card (Backend Developer)
    fireEvent.click(resumeCards[1]);

    // Target job title input should reflect or be available
    expect(screen.getByDisplayValue('Full Stack Developer')).toBeInTheDocument();
  });

  it('handles resume retrieval error: surfaces specific message and resets loading state', async () => {
    vi.mocked(resumeServiceModule.resolveResumeText).mockRejectedValueOnce(
      new (resumeServiceModule.ResumeAccessError as any)(
        'This resume file could not be found. Please upload it again.',
        'OBJECT_NOT_FOUND'
      )
    );

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Full Stack Developer')).toBeInTheDocument();
    });

    // Enter job description
    const jdTextarea = screen.getByPlaceholderText(
      /Paste the full job posting requirements/i
    );
    fireEvent.change(jdTextarea, {
      target: { value: 'Looking for a Senior Full Stack Developer proficient in React and TypeScript.' },
    });

    // Click Run Compatibility Diagnostics
    const runBtn = screen.getByRole('button', { name: /run compatibility diagnostics/i });
    fireEvent.click(runBtn);

    // Specific error message should be displayed
    await waitFor(() => {
      const errorElements = screen.getAllByText(
        'This resume file could not be found. Please upload it again.'
      );
      expect(errorElements.length).toBeGreaterThan(0);
    });

    // Button should be re-enabled after failure (loading state reset)
    expect(runBtn).not.toBeDisabled();
    expect(jobMatchServiceModule.matchJobWithGemini).not.toHaveBeenCalled();
  });

  it('successfully retrieves resume text, runs compatibility diagnostics, and shows results', async () => {
    vi.mocked(resumeServiceModule.resolveResumeText).mockResolvedValueOnce(
      'Full resume text for Sudhir Chaudhary with React, Node.js, and TypeScript skills.'
    );

    const mockResult: JobMatchResult = {
      id: 'match-res-1',
      userId: 'user-frontend-1',
      resumeId: 'res-id-1',
      resumeFileName: 'Sudhir_Resume.pdf',
      targetRole: 'Full Stack Developer',
      jobDescription: 'Looking for React and TypeScript',
      matchScore: 92,
      summary: 'Outstanding technical profile alignment.',
      matchingSkills: [
        { skill: 'React', importance: 'High', evidence: '3 years experience' },
        { skill: 'TypeScript', importance: 'High', evidence: 'Production usage' },
        { skill: 'Node.js', importance: 'Medium', evidence: 'Backend API development' },
      ],
      missingSkills: [],
      keywordMatch: {
        matchedKeywords: [
          { keyword: 'React', importance: 'High', reason: 'Frontend framework' },
          { keyword: 'TypeScript', importance: 'High', reason: 'Typed JavaScript' },
        ],
        missingKeywords: [],
      },
      experienceMatch: { score: 95, assessment: 'Experience fits role.' },
      responsibilityMatch: {
        matched: [{ responsibility: 'Build scalable UIs', assessment: 'Demonstrated in past projects' }],
        gaps: [],
      },
      educationMatch: { score: 95, assessment: 'Degree matches.', gaps: [] },
      recommendations: [],
      readinessLevel: 'Strong Match',
      readinessSummary: 'Ready for interview.',
      createdAt: '2026-10-15T11:00:00.000Z',
      updatedAt: '2026-10-15T11:00:00.000Z',
    };

    vi.mocked(jobMatchServiceModule.matchJobWithGemini).mockResolvedValueOnce(mockResult);
    vi.mocked(jobMatchServiceModule.createJobMatch).mockResolvedValueOnce(mockResult);

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Full Stack Developer')).toBeInTheDocument();
    });

    const jdTextarea = screen.getByPlaceholderText(
      /Paste the full job posting requirements/i
    );
    fireEvent.change(jdTextarea, {
      target: { value: 'Looking for a Senior Full Stack Developer proficient in React and TypeScript.' },
    });

    const runBtn = screen.getByRole('button', { name: /run compatibility diagnostics/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(jobMatchServiceModule.matchJobWithGemini).toHaveBeenCalledWith(
        expect.objectContaining({
          resumeId: 'res-id-1',
          resumeFileName: 'Sudhir_Resume.pdf',
          resumeText: 'Full resume text for Sudhir Chaudhary with React, Node.js, and TypeScript skills.',
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('92')).toBeInTheDocument();
      expect(screen.getByText('Ready for interview.')).toBeInTheDocument();
    });
  });

  it('renders Loading stored resumes indicator while Firebase Auth is initializing', async () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: null,
      isAuthenticated: false,
      loading: true,
    } as any);

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Loading stored resumes...')).toBeInTheDocument();
    expect(resumeServiceModule.getUserResumes).not.toHaveBeenCalled();
  });

  it('renders empty state promptly without hanging when user is not signed in', async () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: null,
      isAuthenticated: false,
      loading: false,
    } as any);

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No uploaded resumes found. Please upload a resume first/i)
      ).toBeInTheDocument();
    });

    expect(screen.queryByText('Loading stored resumes...')).not.toBeInTheDocument();
  });

  it('renders empty state when user is authenticated but has 0 resumes', async () => {
    vi.mocked(resumeServiceModule.getUserResumes).mockResolvedValueOnce([]);

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No uploaded resumes found. Please upload a resume first to run job matching/i)
      ).toBeInTheDocument();
    });

    expect(screen.queryByText('Loading stored resumes...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /upload & analyze resume/i })).toBeInTheDocument();
  });

  it('renders actionable error state with Retry button when resume loading fails', async () => {
    vi.mocked(resumeServiceModule.getUserResumes).mockRejectedValueOnce(
      new Error('Firestore connection timed out. Please check your network.')
    );

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Unable to load stored resumes')).toBeInTheDocument();
      expect(
        screen.getByText('Firestore connection timed out. Please check your network.')
      ).toBeInTheDocument();
    });

    // Does NOT falsely display empty state
    expect(
      screen.queryByText('No uploaded resumes found. Please upload a resume first to run job matching.')
    ).not.toBeInTheDocument();

    // Has working Retry button
    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();
  });

  it('successfully retries after failure and renders resumes upon recovery', async () => {
    vi.mocked(resumeServiceModule.getUserResumes)
      .mockRejectedValueOnce(new Error('Network error on initial fetch'))
      .mockResolvedValueOnce([...sampleResumes]);

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Unable to load stored resumes')).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /retry/i });
    fireEvent.click(retryBtn);

    // After retry, resumes render properly
    await waitFor(() => {
      expect(screen.getByText('Full Stack Developer')).toBeInTheDocument();
      expect(screen.getByText('Backend Developer')).toBeInTheDocument();
    });

    expect(screen.queryByText('Unable to load stored resumes')).not.toBeInTheDocument();
  });

  it('one failed optional data source (past matches) does NOT prevent candidate resumes from displaying', async () => {
    // Resumes succeed
    vi.mocked(resumeServiceModule.getUserResumes).mockResolvedValueOnce([...sampleResumes]);
    // Optional job matches query fails
    vi.mocked(jobMatchServiceModule.getUserJobMatches).mockRejectedValueOnce(
      new Error('Firestore composite index missing for jobMatches')
    );

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    // Candidate resume cards must render successfully!
    await waitFor(() => {
      expect(screen.getByText('Full Stack Developer')).toBeInTheDocument();
      expect(screen.getByText('Backend Developer')).toBeInTheDocument();
    });

    expect(screen.queryByText('Loading stored resumes...')).not.toBeInTheDocument();
    expect(screen.queryByText('Unable to load stored resumes')).not.toBeInTheDocument();
  });

  it('disables the Run Compatibility Diagnostics button when resumes are in error state', async () => {
    vi.mocked(resumeServiceModule.getUserResumes).mockRejectedValueOnce(
      new Error('Permission denied accessing resumes')
    );

    render(
      <MemoryRouter initialEntries={['/job-match']}>
        <ToastProvider>
          <JobMatchPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Unable to load stored resumes')).toBeInTheDocument();
    });

    const runBtn = screen.getByRole('button', { name: /run compatibility diagnostics/i });
    expect(runBtn).toBeDisabled();
  });
});
