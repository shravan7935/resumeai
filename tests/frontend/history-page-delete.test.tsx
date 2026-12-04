// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HistoryPage } from '../../src/pages/HistoryPage';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as analysisServiceModule from '../../src/services/analysisService';
import { ToastProvider } from '../../src/components/ui/Toast';
import { Analysis } from '../../src/types';

// Mock contexts and router
vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../src/context/AnalysisContext', () => ({
  useAnalysis: () => ({
    setCurrentAnalysis: vi.fn(),
  }),
}));

vi.mock('../../src/services/analysisService', () => ({
  getUserAnalyses: vi.fn(),
  getCachedAnalyses: vi.fn(),
  deleteAnalysis: vi.fn(),
  downloadAnalysisReport: vi.fn(),
}));

describe('HistoryPage - Delete Analysis Flow & UI State Management', () => {
  const mockUser = {
    uid: 'user-history-1',
    displayName: 'Test User',
    email: 'test@example.com',
  };

  const sampleAnalyses: Analysis[] = [
    {
      id: 'analysis-101',
      userId: 'user-history-1',
      resumeFileName: 'Resume_A.pdf',
      targetRole: 'Full Stack Engineer',
      experienceLevel: 'Fresher',
      overallScore: 85,
      atsScore: 90,
      contentScore: 80,
      skillsScore: 85,
      experienceScore: 80,
      formattingScore: 88,
      keywordScore: 82,
      roleMatchScore: 85,
      summary: 'Solid resume profile',
      strengths: [],
      weaknesses: [],
      missingSkills: [],
      missingKeywords: [],
      recommendations: [],
      jobReadiness: { level: 'Strong', summary: 'Ready' },
      status: 'completed',
      createdAt: '2026-03-01T10:00:00.000Z',
      updatedAt: '2026-03-01T10:00:00.000Z',
    },
    {
      id: 'analysis-102',
      userId: 'user-history-1',
      resumeFileName: 'Resume_B.pdf',
      targetRole: 'Backend Engineer',
      experienceLevel: 'Mid-Level',
      overallScore: 78,
      atsScore: 80,
      contentScore: 75,
      skillsScore: 78,
      experienceScore: 75,
      formattingScore: 80,
      keywordScore: 76,
      roleMatchScore: 78,
      summary: 'Experienced profile',
      strengths: [],
      weaknesses: [],
      missingSkills: [],
      missingKeywords: [],
      recommendations: [],
      jobReadiness: { level: 'Good', summary: 'Good' },
      status: 'completed',
      createdAt: '2026-02-15T10:00:00.000Z',
      updatedAt: '2026-02-15T10:00:00.000Z',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: mockUser as any,
      isAuthenticated: true,
      loading: false,
    } as any);

    vi.mocked(analysisServiceModule.getCachedAnalyses).mockReturnValue([...sampleAnalyses]);
    vi.mocked(analysisServiceModule.getUserAnalyses).mockResolvedValue([...sampleAnalyses]);
  });

  it('renders history cards and opens the delete confirmation modal on clicking the delete button', async () => {
    render(
      <MemoryRouter initialEntries={['/history']}>
        <ToastProvider>
          <HistoryPage />
        </ToastProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Resume_A.pdf')).toBeInTheDocument();
    expect(screen.getByText('Resume_B.pdf')).toBeInTheDocument();

    // Click delete on the first card
    const deleteButtons = screen.getAllByRole('button', { name: /delete analysis/i });
    fireEvent.click(deleteButtons[0]);

    // Modal title & description should appear
    expect(screen.getByText('Delete this analysis?')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Are you sure you want to delete this resume analysis? This action cannot be undone.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This will permanently delete this analysis record and diagnostic report from your account.'
      )
    ).toBeInTheDocument();
  });

  it('cancels deletion and closes modal when Cancel is clicked', async () => {
    render(
      <MemoryRouter initialEntries={['/history']}>
        <ToastProvider>
          <HistoryPage />
        </ToastProvider>
      </MemoryRouter>
    );

    const deleteButtons = screen.getAllByRole('button', { name: /delete analysis/i });
    fireEvent.click(deleteButtons[0]);

    expect(screen.getByText('Delete this analysis?')).toBeInTheDocument();

    // Click Cancel
    const cancelButton = screen.getByRole('button', { name: /cancel/i });
    fireEvent.click(cancelButton);

    await waitFor(() => {
      expect(screen.queryByText('Delete this analysis?')).not.toBeInTheDocument();
    });

    expect(analysisServiceModule.deleteAnalysis).not.toHaveBeenCalled();
    expect(screen.getByText('Resume_A.pdf')).toBeInTheDocument();
  });

  it('successfully deletes analysis, closes modal, and removes card from the list', async () => {
    vi.mocked(analysisServiceModule.deleteAnalysis).mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/history']}>
        <ToastProvider>
          <HistoryPage />
        </ToastProvider>
      </MemoryRouter>
    );

    const deleteButtons = screen.getAllByRole('button', { name: /delete analysis/i });
    fireEvent.click(deleteButtons[0]);

    // Click Delete Analysis in modal
    const confirmDeleteBtn = screen.getByTestId('btn-modal-confirm-delete');
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(analysisServiceModule.deleteAnalysis).toHaveBeenCalledWith('analysis-101');
    });

    // Modal should close
    await waitFor(() => {
      expect(screen.queryByText('Delete this analysis?')).not.toBeInTheDocument();
    });

    // Deleted record should be removed from the view
    expect(screen.queryByText('Resume_A.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('Resume_B.pdf')).toBeInTheDocument();
  });

  it('removes deleted item from compare selection when a selected item is deleted', async () => {
    vi.mocked(analysisServiceModule.deleteAnalysis).mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/history']}>
        <ToastProvider>
          <HistoryPage />
        </ToastProvider>
      </MemoryRouter>
    );

    // Select Resume_A for comparison
    const selectBtn = screen.getByRole('button', { name: /select resume_a\.pdf for comparison/i });
    fireEvent.click(selectBtn);

    // Comparison dock shows 1 item
    expect(screen.getByText('1 Resume Selected')).toBeInTheDocument();

    // Delete Resume_A
    const deleteButtons = screen.getAllByRole('button', { name: /delete analysis/i });
    fireEvent.click(deleteButtons[0]);

    const confirmDeleteBtn = screen.getByTestId('btn-modal-confirm-delete');
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(screen.queryByText('Delete this analysis?')).not.toBeInTheDocument();
    });

    // Compare dock should no longer show the deleted item
    expect(screen.queryByText('1 Resume Selected')).not.toBeInTheDocument();
  });

  it('handles deletion failure: leaves modal open for retry and resets loading state', async () => {
    vi.mocked(analysisServiceModule.deleteAnalysis).mockRejectedValue(
      new Error('Failed to delete analysis from cloud storage.')
    );

    render(
      <MemoryRouter initialEntries={['/history']}>
        <ToastProvider>
          <HistoryPage />
        </ToastProvider>
      </MemoryRouter>
    );

    const deleteButtons = screen.getAllByRole('button', { name: /delete analysis/i });
    fireEvent.click(deleteButtons[0]);

    const confirmDeleteBtn = screen.getByTestId('btn-modal-confirm-delete');
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(analysisServiceModule.deleteAnalysis).toHaveBeenCalledWith('analysis-101');
    });

    // Modal remains open on error so user can retry or cancel
    expect(screen.getByText('Delete this analysis?')).toBeInTheDocument();

    // The button spinner is reset and button is re-enabled
    expect(confirmDeleteBtn).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /cancel/i })).not.toBeDisabled();

    // The item is still present in the list
    expect(screen.getByText('Resume_A.pdf')).toBeInTheDocument();
  });
});
