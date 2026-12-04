import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isValidUrl,
  isValidEmail,
  isUpcomingDate,
  formatFriendlyDate,
  calculateJobApplicationStats,
  filterAndSortJobApplications,
  exportApplicationsCSV,
  createJobApplication,
  updateJobApplicationStatus,
  JobApplicationError,
} from '../../src/services/jobApplicationService';
import { JobApplication, JobApplicationStatus } from '../../src/types';
import * as authModule from '../../src/lib/firebase/auth';
import * as firestoreModule from 'firebase/firestore';

// Mock auth
vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'test-user-tracker-123',
      email: 'tracker@example.com',
    },
  },
}));

// Mock firestore
vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<any>('firebase/firestore');
  return {
    ...actual,
    collection: vi.fn().mockReturnValue('mock-collection-ref'),
    doc: vi.fn().mockReturnValue({ id: 'app-mock-doc-456' }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    serverTimestamp: vi.fn().mockReturnValue('MOCK_TIMESTAMP'),
  };
});

describe('Job Application Tracker Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Validation Helpers', () => {
    it('validates HTTP and HTTPS URLs correctly', () => {
      expect(isValidUrl('https://careers.google.com/jobs')).toBe(true);
      expect(isValidUrl('http://startup.io/apply')).toBe(true);
      expect(isValidUrl('')).toBe(true); // Optional
      expect(isValidUrl(undefined)).toBe(true);
      expect(isValidUrl('ftp://invalid-protocol.com')).toBe(false);
      expect(isValidUrl('not a url')).toBe(false);
      expect(isValidUrl('javascript:alert(1)')).toBe(false);
    });

    it('validates email addresses correctly', () => {
      expect(isValidEmail('recruiter@company.com')).toBe(true);
      expect(isValidEmail('talent.acquisition@sub.domain.co.uk')).toBe(true);
      expect(isValidEmail('')).toBe(true); // Optional
      expect(isValidEmail(undefined)).toBe(true);
      expect(isValidEmail('invalid-email')).toBe(false);
      expect(isValidEmail('@missinguser.com')).toBe(false);
      expect(isValidEmail('missingdomain@')).toBe(false);
    });

    it('identifies upcoming vs past dates accurately', () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().split('T')[0];

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      expect(isUpcomingDate(tomorrowStr)).toBe(true);
      expect(isUpcomingDate(yesterdayStr)).toBe(false);
      expect(isUpcomingDate('')).toBe(false);
      expect(isUpcomingDate('invalid-date')).toBe(false);
    });

    it('formats friendly date strings', () => {
      expect(formatFriendlyDate('2026-05-15')).toContain('May 15, 2026');
      expect(formatFriendlyDate(undefined)).toBe('Not set');
      expect(formatFriendlyDate('invalid-date')).toBe('invalid-date');
    });
  });

  describe('Statistics Engine', () => {
    const mockApplications: JobApplication[] = [
      {
        id: 'app-1',
        userId: 'test-user-tracker-123',
        company: 'Stripe',
        jobTitle: 'Senior Frontend Engineer',
        status: 'applied',
        dateApplied: '2026-04-01',
        createdAt: '2026-04-01T00:00:00Z',
        updatedAt: '2026-04-01T00:00:00Z',
      },
      {
        id: 'app-2',
        userId: 'test-user-tracker-123',
        company: 'Linear',
        jobTitle: 'Full Stack Engineer',
        status: 'interview',
        dateApplied: '2026-04-02',
        interviewDate: '2026-04-10T14:00:00Z',
        createdAt: '2026-04-02T00:00:00Z',
        updatedAt: '2026-04-02T00:00:00Z',
      },
      {
        id: 'app-3',
        userId: 'test-user-tracker-123',
        company: 'Vercel',
        jobTitle: 'Developer Advocate',
        status: 'offer',
        dateApplied: '2026-04-03',
        createdAt: '2026-04-03T00:00:00Z',
        updatedAt: '2026-04-03T00:00:00Z',
      },
      {
        id: 'app-4',
        userId: 'test-user-tracker-123',
        company: 'Meta',
        jobTitle: 'Software Engineer',
        status: 'rejected',
        dateApplied: '2026-03-15',
        createdAt: '2026-03-15T00:00:00Z',
        updatedAt: '2026-03-15T00:00:00Z',
      },
      {
        id: 'app-5',
        userId: 'test-user-tracker-123',
        company: 'OpenAI',
        jobTitle: 'Research Engineer',
        status: 'interested',
        dateApplied: '2026-04-05',
        createdAt: '2026-04-05T00:00:00Z',
        updatedAt: '2026-04-05T00:00:00Z',
      },
    ];

    it('calculates total, applied, interview, offer, and statuses correctly', () => {
      const stats = calculateJobApplicationStats(mockApplications);

      expect(stats.total).toBe(5);
      expect(stats.applied).toBe(1);
      expect(stats.inProgress).toBe(1);
      expect(stats.interview).toBe(1);
      expect(stats.offer).toBe(1);
      expect(stats.rejected).toBe(1);
      expect(stats.interested).toBe(1);
      expect(stats.withdrawn).toBe(0);
    });

    it('handles empty application list without division by zero', () => {
      const stats = calculateJobApplicationStats([]);
      expect(stats.total).toBe(0);
      expect(stats.applied).toBe(0);
      expect(stats.inProgress).toBe(0);
      expect(stats.interview).toBe(0);
      expect(stats.offer).toBe(0);
      expect(stats.rejected).toBe(0);
    });
  });

  describe('Filter and Sort Engine', () => {
    const mockList: JobApplication[] = [
      {
        id: 'app-1',
        userId: 'u1',
        company: 'Alpha Corp',
        jobTitle: 'Backend Dev',
        status: 'applied',
        workArrangement: 'remote',
        dateApplied: '2026-01-10',
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-10T10:00:00Z',
      },
      {
        id: 'app-2',
        userId: 'u1',
        company: 'Beta Systems',
        jobTitle: 'Frontend Dev',
        status: 'interview',
        workArrangement: 'hybrid',
        dateApplied: '2026-02-15',
        createdAt: '2026-02-15T10:00:00Z',
        updatedAt: '2026-02-20T10:00:00Z',
      },
      {
        id: 'app-3',
        userId: 'u1',
        company: 'Gamma Labs',
        jobTitle: 'Fullstack Dev',
        status: 'offer',
        workArrangement: 'onsite',
        dateApplied: '2026-03-01',
        createdAt: '2026-03-01T10:00:00Z',
        updatedAt: '2026-03-05T10:00:00Z',
      },
    ];

    it('filters by status correctly', () => {
      const result = filterAndSortJobApplications(mockList, { status: 'interview' });
      expect(result).toHaveLength(1);
      expect(result[0].company).toBe('Beta Systems');
    });

    it('filters by work arrangement correctly', () => {
      const result = filterAndSortJobApplications(mockList, { workArrangement: 'remote' });
      expect(result).toHaveLength(1);
      expect(result[0].company).toBe('Alpha Corp');
    });

    it('searches by company name and role case-insensitively', () => {
      const resultCompany = filterAndSortJobApplications(mockList, { searchQuery: 'gamma' });
      expect(resultCompany).toHaveLength(1);
      expect(resultCompany[0].company).toBe('Gamma Labs');

      const resultRole = filterAndSortJobApplications(mockList, { searchQuery: 'frontend' });
      expect(resultRole).toHaveLength(1);
      expect(resultRole[0].company).toBe('Beta Systems');
    });

    it('sorts by company name alphabetically and applied date descending', () => {
      const asc = filterAndSortJobApplications(mockList, { sortBy: 'company_asc' });
      expect(asc[0].company).toBe('Alpha Corp');
      expect(asc[2].company).toBe('Gamma Labs');

      const desc = filterAndSortJobApplications(mockList, { sortBy: 'applied_desc' });
      expect(desc[0].company).toBe('Gamma Labs');
      expect(desc[2].company).toBe('Alpha Corp');
    });
  });

  describe('CSV Export Generator', () => {
    it('formats job applications into compliant CSV with headers and quoted fields', () => {
      const mockList: JobApplication[] = [
        {
          id: 'app-1',
          userId: 'u1',
          company: 'Acme, Inc.',
          jobTitle: 'Software "Engineer"',
          status: 'applied',
          dateApplied: '2026-04-01',
          salaryRange: '$120,000 - $140,000',
          createdAt: '2026-04-01T00:00:00Z',
          updatedAt: '2026-04-01T00:00:00Z',
        },
      ];

      const csv = exportApplicationsCSV(mockList);
      expect(csv).toContain('Company,Job Title,Status');
      expect(csv).toContain('"Acme, Inc."');
      expect(csv).toContain('"Software ""Engineer"""');
      expect(csv).toContain('"$120,000 - $140,000"');
    });
  });

  describe('Firestore Persistence Actions', () => {
    it('creates job application with required fields and returns created document', async () => {
      const app = await createJobApplication({
        company: 'Netflix',
        jobTitle: 'Senior UI Engineer',
        status: 'applied',
        dateApplied: '2026-04-10',
      });

      expect(app).toBeDefined();
      expect(app.company).toBe('Netflix');
      expect(app.jobTitle).toBe('Senior UI Engineer');
      expect(app.status).toBe('applied');
      expect(app.id).toBeDefined();
      expect(firestoreModule.setDoc).toHaveBeenCalled();
    });

    it('throws validation error when company or job title is missing', async () => {
      await expect(
        createJobApplication({
          company: '',
          jobTitle: 'Software Engineer',
          status: 'applied',
          dateApplied: '2026-04-10',
        })
      ).rejects.toThrow(JobApplicationError);

      await expect(
        createJobApplication({
          company: 'Google',
          jobTitle: '',
          status: 'applied',
          dateApplied: '2026-04-10',
        })
      ).rejects.toThrow(JobApplicationError);
    });

    it('throws validation error when invalid URL or email is provided', async () => {
      await expect(
        createJobApplication({
          company: 'Google',
          jobTitle: 'Engineer',
          status: 'applied',
          dateApplied: '2026-04-10',
          jobUrl: 'invalid-url',
        })
      ).rejects.toThrow(/valid job posting URL/i);

      await expect(
        createJobApplication({
          company: 'Google',
          jobTitle: 'Engineer',
          status: 'applied',
          dateApplied: '2026-04-10',
          contactEmail: 'not-an-email',
        })
      ).rejects.toThrow(/valid contact email address/i);
    });
  });
});
