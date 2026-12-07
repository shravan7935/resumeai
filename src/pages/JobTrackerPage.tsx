import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Briefcase,
  Building2,
  Send,
  Calendar,
  Clock,
  MapPin,
  DollarSign,
  ExternalLink,
  Plus,
  Search,
  ArrowUpDown,
  Trash2,
  Edit3,
  Eye,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Download,
  FileText,
  Mail,
  User,
  LayoutGrid,
  List,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Textarea } from '../components/ui/Textarea';
import { Modal } from '../components/ui/Modal';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import {
  JobApplication,
  JobApplicationStatus,
  WorkArrangement,
  JobApplicationCreateInput,
  JobApplicationSortOption,
  Resume,
  SavedCoverLetter,
} from '../types';
import {
  getUserJobApplications,
  createJobApplication,
  updateJobApplication,
  updateJobApplicationStatus,
  deleteJobApplication,
  calculateJobApplicationStats,
  filterAndSortJobApplications,
  downloadApplicationsCSV,
  formatFriendlyDate,
  isUpcomingDate,
  isValidUrl,
  isValidEmail,
} from '../services/jobApplicationService';
import { getActiveResumes } from '../services/resumeService';
import { getUserCoverLetters } from '../services/coverLetterService';
import { sanitizeExternalUrl } from '../lib/utils';

const STATUS_LABELS: Record<JobApplicationStatus, string> = {
  interested: 'Interested',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

const STATUS_BADGE_VARIANTS: Record<
  JobApplicationStatus,
  'default' | 'primary' | 'purple' | 'warning' | 'success' | 'danger' | 'outline'
> = {
  interested: 'default',
  applied: 'primary',
  assessment: 'purple',
  interview: 'warning',
  offer: 'success',
  rejected: 'danger',
  withdrawn: 'outline',
};

const WORK_ARRANGEMENT_LABELS: Record<WorkArrangement, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
};

export const JobTrackerPage: React.FC = () => {
  const { currentUser } = useAuth();

  // Primary State
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [coverLetters, setCoverLetters] = useState<SavedCoverLetter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // View & Filter State
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<JobApplicationStatus | 'all'>('all');
  const [arrangementFilter, setArrangementFilter] = useState<WorkArrangement | 'all'>('all');
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'upcoming_interview' | 'upcoming_followup'>('all');
  const [sortBy, setSortBy] = useState<JobApplicationSortOption>('updated_desc');

  // Modals
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [editingApplication, setEditingApplication] = useState<JobApplication | null>(null);
  const [viewingApplication, setViewingApplication] = useState<JobApplication | null>(null);
  const [deletingApplication, setDeletingApplication] = useState<JobApplication | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form State for Add / Edit
  const [formCompany, setFormCompany] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formStatus, setFormStatus] = useState<JobApplicationStatus>('applied');
  const [formJobUrl, setFormJobUrl] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formWorkArrangement, setFormWorkArrangement] = useState<WorkArrangement | ''>('');
  const [formDateApplied, setFormDateApplied] = useState('');
  const [formSalaryRange, setFormSalaryRange] = useState('');
  const [formJobDescription, setFormJobDescription] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formFollowUpDate, setFormFollowUpDate] = useState('');
  const [formInterviewDate, setFormInterviewDate] = useState('');
  const [formContactName, setFormContactName] = useState('');
  const [formContactEmail, setFormContactEmail] = useState('');
  const [formResumeId, setFormResumeId] = useState('');
  const [formCoverLetterId, setFormCoverLetterId] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Inline Note Editor State in Detail Modal
  const [inlineNote, setInlineNote] = useState('');
  const [isSavingInlineNote, setIsSavingInlineNote] = useState(false);

  // Load User Data
  const loadData = useCallback(async () => {
    setIsLoading(true);
    setActionError(null);
    try {
      const [apps, fetchedResumes, fetchedCoverLetters] = await Promise.all([
        getUserJobApplications(150),
        getActiveResumes().catch(() => []),
        getUserCoverLetters(50).catch(() => []),
      ]);
      setApplications(apps);
      setResumes(fetchedResumes);
      setCoverLetters(fetchedCoverLetters);
    } catch (err: unknown) {
      console.error('Error loading job applications:', err);
      setActionError('Failed to load job applications. Please try refreshing.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, currentUser]);

  // Derived Statistics
  const stats = useMemo(() => {
    return calculateJobApplicationStats(applications);
  }, [applications]);

  // Filtered and Sorted Applications
  const filteredApplications = useMemo(() => {
    return filterAndSortJobApplications(applications, {
      status: statusFilter,
      workArrangement: arrangementFilter,
      timeline: timelineFilter,
      searchQuery,
      sortBy,
    });
  }, [applications, statusFilter, arrangementFilter, timelineFilter, searchQuery, sortBy]);

  // Handle Form Open for Adding
  const handleOpenAddModal = () => {
    setEditingApplication(null);
    setFormCompany('');
    setFormJobTitle('');
    setFormStatus('applied');
    setFormJobUrl('');
    setFormLocation('');
    setFormWorkArrangement('');
    setFormDateApplied(new Date().toISOString().split('T')[0]);
    setFormSalaryRange('');
    setFormJobDescription('');
    setFormNotes('');
    setFormFollowUpDate('');
    setFormInterviewDate('');
    setFormContactName('');
    setFormContactEmail('');
    setFormResumeId(resumes.length > 0 ? resumes[0].id : '');
    setFormCoverLetterId('');
    setFormErrors({});
    setIsAddEditModalOpen(true);
  };

  // Handle Form Open for Editing
  const handleOpenEditModal = (app: JobApplication) => {
    setEditingApplication(app);
    setFormCompany(app.company);
    setFormJobTitle(app.jobTitle);
    setFormStatus(app.status);
    setFormJobUrl(app.jobUrl || '');
    setFormLocation(app.location || '');
    setFormWorkArrangement(app.workArrangement || '');
    setFormDateApplied(app.dateApplied || '');
    setFormSalaryRange(app.salaryRange || '');
    setFormJobDescription(app.jobDescription || '');
    setFormNotes(app.notes || '');
    setFormFollowUpDate(app.followUpDate || '');
    setFormInterviewDate(app.interviewDate || '');
    setFormContactName(app.contactName || '');
    setFormContactEmail(app.contactEmail || '');
    setFormResumeId(app.resumeId || '');
    setFormCoverLetterId(app.coverLetterId || '');
    setFormErrors({});
    setIsAddEditModalOpen(true);
  };

  // Handle View Application Details
  const handleOpenDetailModal = (app: JobApplication) => {
    setViewingApplication(app);
    setInlineNote(app.notes || '');
  };

  // Validate Add/Edit Form
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!formCompany.trim()) {
      errors.company = 'Company name is required.';
    }
    if (!formJobTitle.trim()) {
      errors.jobTitle = 'Job title is required.';
    }
    if (formJobUrl.trim() && !isValidUrl(formJobUrl)) {
      errors.jobUrl = 'Please enter a valid URL starting with http:// or https://';
    }
    if (formContactEmail.trim() && !isValidEmail(formContactEmail)) {
      errors.contactEmail = 'Please enter a valid email address.';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Handle Save (Create or Update)
  const handleSaveApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSaving(true);
    setActionError(null);
    setActionSuccess(null);

    const linkedResume = resumes.find((r) => r.id === formResumeId);
    const linkedCoverLetter = coverLetters.find((c) => c.id === formCoverLetterId);

    const inputData: JobApplicationCreateInput = {
      company: formCompany.trim(),
      jobTitle: formJobTitle.trim(),
      status: formStatus,
      jobUrl: formJobUrl.trim() || undefined,
      location: formLocation.trim() || undefined,
      workArrangement: (formWorkArrangement as WorkArrangement) || undefined,
      dateApplied: formDateApplied.trim() || undefined,
      salaryRange: formSalaryRange.trim() || undefined,
      jobDescription: formJobDescription.trim() || undefined,
      notes: formNotes.trim() || undefined,
      followUpDate: formFollowUpDate.trim() || undefined,
      interviewDate: formInterviewDate.trim() || undefined,
      contactName: formContactName.trim() || undefined,
      contactEmail: formContactEmail.trim() || undefined,
      resumeId: formResumeId || undefined,
      resumeFileName: linkedResume?.fileName || undefined,
      coverLetterId: formCoverLetterId || undefined,
      coverLetterTitle: linkedCoverLetter?.jobTitle || linkedCoverLetter?.companyName || undefined,
    };

    try {
      if (editingApplication) {
        const updated = await updateJobApplication(editingApplication.id, inputData);
        setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        if (viewingApplication?.id === updated.id) {
          setViewingApplication(updated);
        }
        setActionSuccess(`Updated application for ${updated.jobTitle} at ${updated.company}.`);
      } else {
        const created = await createJobApplication(inputData);
        setApplications((prev) => [created, ...prev]);
        setActionSuccess(`Recorded new application for ${created.jobTitle} at ${created.company}.`);
      }
      setIsAddEditModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save application. Please try again.';
      setActionError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Quick Status Transition Handler
  const handleQuickStatusChange = async (appId: string, newStatus: JobApplicationStatus) => {
    setActionError(null);
    try {
      const updated = await updateJobApplicationStatus(appId, newStatus);
      setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      if (viewingApplication?.id === updated.id) {
        setViewingApplication(updated);
      }
      setActionSuccess(`Status updated to ${STATUS_LABELS[newStatus]}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update status.';
      setActionError(msg);
    }
  };

  // Inline Note Save in Detail Modal
  const handleSaveInlineNote = async () => {
    if (!viewingApplication) return;
    setIsSavingInlineNote(true);
    try {
      const updated = await updateJobApplication(viewingApplication.id, {
        notes: inlineNote.trim() || undefined,
      });
      setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setViewingApplication(updated);
      setActionSuccess('Notes saved.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update note.';
      setActionError(msg);
    } finally {
      setIsSavingInlineNote(false);
    }
  };

  // Delete Handler
  const handleDeleteConfirm = async () => {
    if (!deletingApplication) return;
    setIsDeleting(true);
    setActionError(null);

    try {
      await deleteJobApplication(deletingApplication.id);
      setApplications((prev) => prev.filter((a) => a.id !== deletingApplication.id));
      if (viewingApplication?.id === deletingApplication.id) {
        setViewingApplication(null);
      }
      setActionSuccess(`Deleted application for ${deletingApplication.company}.`);
      setDeletingApplication(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete application.';
      setActionError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  // Reset Filters Handler
  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setArrangementFilter('all');
    setTimelineFilter('all');
    setSortBy('updated_desc');
  };

  const isFilterActive =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    arrangementFilter !== 'all' ||
    timelineFilter !== 'all' ||
    sortBy !== 'updated_desc';

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <PageHeader
        title="Job Application Tracker"
        description="Record, monitor, and manage your job applications, upcoming interviews, and recruiter follow-ups in one place."
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {applications.length > 0 && (
              <Button
                variant="outline"
                size="md"
                onClick={() => downloadApplicationsCSV(applications)}
                leftIcon={<Download className="w-4 h-4" />}
                title="Export all applications to CSV"
              >
                Export CSV
              </Button>
            )}
            <Button
              variant="primary"
              size="md"
              onClick={handleOpenAddModal}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Add Application
            </Button>
          </div>
        }
      />

      {/* Action Notification Banners */}
      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start justify-between gap-3 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
          <button
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700 text-xs font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start justify-between gap-3 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{actionSuccess}</span>
          </div>
          <button
            onClick={() => setActionSuccess(null)}
            className="text-emerald-500 hover:text-emerald-700 text-xs font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Statistics Cards (6 Cards) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {/* Total Applications */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'all'
              ? 'border-indigo-400 ring-2 ring-indigo-500/10 shadow-sm bg-indigo-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('all')}
          title="Click to view all applications"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total</p>
            <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600">
              <Briefcase className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 mt-2">{stats.total}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Tracked roles</p>
        </Card>

        {/* Applied */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'applied'
              ? 'border-indigo-400 ring-2 ring-indigo-500/10 shadow-sm bg-indigo-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('applied')}
          title="Click to filter by Applied"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider">Applied</p>
            <div className="w-7 h-7 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-600">
              <Send className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-indigo-700 mt-2">{stats.applied}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Submitted</p>
        </Card>

        {/* In Progress (Assessment & Interview) */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'assessment'
              ? 'border-purple-400 ring-2 ring-purple-500/10 shadow-sm bg-purple-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('assessment')}
          title="Click to filter by Assessment phase"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-purple-600 uppercase tracking-wider">In Progress</p>
            <div className="w-7 h-7 rounded-lg bg-purple-50 flex items-center justify-center text-purple-600">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-purple-700 mt-2">{stats.inProgress}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Assessment & stages</p>
        </Card>

        {/* Interviews */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'interview'
              ? 'border-amber-400 ring-2 ring-amber-500/10 shadow-sm bg-amber-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('interview')}
          title="Click to filter by Interview"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">Interviews</p>
            <div className="w-7 h-7 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
              <Calendar className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-amber-700 mt-2">{stats.interview}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Active rounds</p>
        </Card>

        {/* Offers */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'offer'
              ? 'border-emerald-400 ring-2 ring-emerald-500/10 shadow-sm bg-emerald-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('offer')}
          title="Click to filter by Offers"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider">Offers</p>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-emerald-700 mt-2">{stats.offer}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Offers received</p>
        </Card>

        {/* Rejected */}
        <Card
          className={`p-4 transition-all cursor-pointer border ${
            statusFilter === 'rejected'
              ? 'border-rose-400 ring-2 ring-rose-500/10 shadow-sm bg-rose-50/20'
              : 'hover:border-slate-300'
          }`}
          onClick={() => setStatusFilter('rejected')}
          title="Click to filter by Rejected"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-rose-600 uppercase tracking-wider">Rejected</p>
            <div className="w-7 h-7 rounded-lg bg-rose-50 flex items-center justify-center text-rose-600">
              <XCircle className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-black text-rose-700 mt-2">{stats.rejected}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-0.5">Archived</p>
        </Card>
      </div>

      {/* Filter and Control Bar */}
      <Card className="p-4 bg-white shadow-2xs">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search company, job title, notes, or location..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
            />
          </div>

          {/* Filters & Actions Group */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Status Dropdown Filter */}
            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as JobApplicationStatus | 'all')}
                className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">Status: All</option>
                <option value="interested">Interested</option>
                <option value="applied">Applied</option>
                <option value="assessment">Assessment</option>
                <option value="interview">Interview</option>
                <option value="offer">Offer</option>
                <option value="rejected">Rejected</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>

            {/* Work Arrangement Filter */}
            <div className="relative">
              <select
                value={arrangementFilter}
                onChange={(e) => setArrangementFilter(e.target.value as WorkArrangement | 'all')}
                className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">Arrangement: All</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </select>
            </div>

            {/* Timeline Filter */}
            <div className="relative">
              <select
                value={timelineFilter}
                onChange={(e) => setTimelineFilter(e.target.value as 'all' | 'upcoming_interview' | 'upcoming_followup')}
                className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">Timeline: All</option>
                <option value="upcoming_interview">Upcoming Interviews</option>
                <option value="upcoming_followup">Upcoming Follow-ups</option>
              </select>
            </div>

            {/* Sort Dropdown */}
            <div className="relative">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as JobApplicationSortOption)}
                className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
              >
                <option value="updated_desc">Sort: Last Updated</option>
                <option value="applied_desc">Sort: Date Applied (Newest)</option>
                <option value="applied_asc">Sort: Date Applied (Oldest)</option>
                <option value="company_asc">Sort: Company (A-Z)</option>
                <option value="interview_soonest">Sort: Interview (Soonest)</option>
              </select>
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/60">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all ${
                  viewMode === 'grid' ? 'bg-white text-indigo-600 shadow-2xs font-semibold' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Grid view"
                aria-label="Grid view"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all ${
                  viewMode === 'table' ? 'bg-white text-indigo-600 shadow-2xs font-semibold' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Table view"
                aria-label="Table view"
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            {/* Reset Filter Button */}
            {isFilterActive && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                title="Clear all active filters"
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-4">
          <LoadingIndicator size="lg" text="Loading your job applications..." />
        </div>
      ) : applications.length === 0 ? (
        /* Empty State: Zero Applications Added */
        <Card className="p-12 text-center border-dashed border-2 border-slate-200 bg-slate-50/50">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mx-auto shadow-2xs">
            <Building2 className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 mt-4">No Job Applications Tracked Yet</h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-2 leading-relaxed">
            Record every job opportunity you apply for. Monitor application statuses, schedule upcoming interviews,
            log recruiter notes, and attach your resumes and tailored cover letters.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              variant="primary"
              size="md"
              onClick={handleOpenAddModal}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Add First Application
            </Button>
          </div>
        </Card>
      ) : filteredApplications.length === 0 ? (
        /* Empty State: Filters Returned Zero Results */
        <Card className="p-10 text-center border-slate-200 bg-slate-50/50">
          <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500 mx-auto">
            <Search className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-800 mt-3">No Applications Found</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            No tracked applications match your current search and filter settings.
          </p>
          <div className="mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetFilters}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Reset Filters
            </Button>
          </div>
        </Card>
      ) : viewMode === 'grid' ? (
        /* Card Grid View */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredApplications.map((app) => {
            const hasUpcomingInterview = app.interviewDate && isUpcomingDate(app.interviewDate);
            const hasUpcomingFollowUp = app.followUpDate && isUpcomingDate(app.followUpDate);

            return (
              <Card
                key={app.id}
                className="hover:border-slate-300 hover:shadow-md transition-all duration-200 flex flex-col justify-between"
              >
                <div className="p-5 space-y-4">
                  {/* Card Header: Role & Status Dropdown */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h4 className="text-base font-bold text-slate-900 tracking-tight leading-snug truncate">
                        {app.jobTitle}
                      </h4>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 truncate">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{app.company}</span>
                        {(() => {
                          const safeJobUrl = sanitizeExternalUrl(app.jobUrl);
                          return safeJobUrl ? (
                            <a
                              href={safeJobUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-400 hover:text-indigo-600 transition-colors shrink-0 ml-1"
                              title="Open job posting"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : null;
                        })()}
                      </div>
                    </div>

                    {/* Quick Status Pill / Select */}
                    <div className="shrink-0">
                      <select
                        value={app.status}
                        onChange={(e) => handleQuickStatusChange(app.id, e.target.value as JobApplicationStatus)}
                        className={`text-xs font-semibold rounded-full px-2.5 py-1 border transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
                          STATUS_BADGE_VARIANTS[app.status] === 'primary'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : STATUS_BADGE_VARIANTS[app.status] === 'purple'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : STATUS_BADGE_VARIANTS[app.status] === 'warning'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : STATUS_BADGE_VARIANTS[app.status] === 'success'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : STATUS_BADGE_VARIANTS[app.status] === 'danger'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                        title="Change application status"
                      >
                        <option value="interested">Interested</option>
                        <option value="applied">Applied</option>
                        <option value="assessment">Assessment</option>
                        <option value="interview">Interview</option>
                        <option value="offer">Offer</option>
                        <option value="rejected">Rejected</option>
                        <option value="withdrawn">Withdrawn</option>
                      </select>
                    </div>
                  </div>

                  {/* Metadata Tags: Location & Work Arrangement */}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {app.workArrangement && (
                      <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-medium">
                        {WORK_ARRANGEMENT_LABELS[app.workArrangement]}
                      </span>
                    )}
                    {app.location && (
                      <span className="inline-flex items-center gap-1 text-slate-500 truncate max-w-[150px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{app.location}</span>
                      </span>
                    )}
                    {app.salaryRange && (
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <DollarSign className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{app.salaryRange}</span>
                      </span>
                    )}
                  </div>

                  {/* Key Dates Badge Box */}
                  <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Applied:
                      </span>
                      <span className="font-semibold text-slate-700">
                        {formatFriendlyDate(app.dateApplied)}
                      </span>
                    </div>

                    {app.interviewDate && (
                      <div
                        className={`flex items-center justify-between p-2 rounded-lg ${
                          hasUpcomingInterview
                            ? 'bg-amber-50/80 border border-amber-200/80 text-amber-900 font-medium'
                            : 'bg-slate-50 text-slate-600'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <Calendar className={`w-3.5 h-3.5 ${hasUpcomingInterview ? 'text-amber-600' : 'text-slate-400'}`} />
                          Interview:
                        </span>
                        <span className="font-bold">
                          {formatFriendlyDate(app.interviewDate, true)}
                          {hasUpcomingInterview && (
                            <span className="ml-1.5 text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-black uppercase">
                              Upcoming
                            </span>
                          )}
                        </span>
                      </div>
                    )}

                    {app.followUpDate && !app.interviewDate && (
                      <div
                        className={`flex items-center justify-between p-2 rounded-lg ${
                          hasUpcomingFollowUp
                            ? 'bg-indigo-50/80 border border-indigo-200/80 text-indigo-900 font-medium'
                            : 'bg-slate-50 text-slate-600'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <Clock className={`w-3.5 h-3.5 ${hasUpcomingFollowUp ? 'text-indigo-600' : 'text-slate-400'}`} />
                          Follow-up:
                        </span>
                        <span className="font-bold">
                          {formatFriendlyDate(app.followUpDate)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Linked Resume / Cover Letter Badges */}
                  {(app.resumeFileName || app.coverLetterTitle) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                      {app.resumeFileName && (
                        <span className="inline-flex items-center gap-1 bg-indigo-50/80 text-indigo-700 border border-indigo-200/60 px-2 py-0.5 rounded-md font-medium truncate max-w-[160px]" title={app.resumeFileName}>
                          <FileText className="w-3 h-3 shrink-0" />
                          <span className="truncate">{app.resumeFileName}</span>
                        </span>
                      )}
                      {app.coverLetterTitle && (
                        <span className="inline-flex items-center gap-1 bg-purple-50/80 text-purple-700 border border-purple-200/60 px-2 py-0.5 rounded-md font-medium truncate max-w-[160px]" title={app.coverLetterTitle}>
                          <FileText className="w-3 h-3 shrink-0" />
                          <span className="truncate">Cover Letter</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between rounded-b-xl">
                  <button
                    type="button"
                    onClick={() => handleOpenDetailModal(app)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Details</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(app)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
                      title="Edit application"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingApplication(app)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      title="Delete application"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <Card className="overflow-hidden border-slate-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Role & Company</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Arrangement & Location</th>
                  <th className="py-3 px-4">Date Applied</th>
                  <th className="py-3 px-4">Next Interview / Follow-up</th>
                  <th className="py-3 px-4">Linked Docs</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-normal">
                {filteredApplications.map((app) => {
                  const hasUpcomingInterview = app.interviewDate && isUpcomingDate(app.interviewDate);

                  return (
                    <tr key={app.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* Role & Company */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 leading-tight">
                          {app.jobTitle}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span>{app.company}</span>
                          {app.jobUrl && (
                            <a
                              href={app.jobUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-400 hover:text-indigo-600 inline-flex items-center"
                              title="External Job Posting"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </td>

                      {/* Status Dropdown */}
                      <td className="py-3.5 px-4">
                        <select
                          value={app.status}
                          onChange={(e) => handleQuickStatusChange(app.id, e.target.value as JobApplicationStatus)}
                          className={`text-xs font-semibold rounded-full px-2.5 py-1 border transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
                            STATUS_BADGE_VARIANTS[app.status] === 'primary'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : STATUS_BADGE_VARIANTS[app.status] === 'purple'
                              ? 'bg-purple-50 text-purple-700 border-purple-200'
                              : STATUS_BADGE_VARIANTS[app.status] === 'warning'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : STATUS_BADGE_VARIANTS[app.status] === 'success'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : STATUS_BADGE_VARIANTS[app.status] === 'danger'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          <option value="interested">Interested</option>
                          <option value="applied">Applied</option>
                          <option value="assessment">Assessment</option>
                          <option value="interview">Interview</option>
                          <option value="offer">Offer</option>
                          <option value="rejected">Rejected</option>
                          <option value="withdrawn">Withdrawn</option>
                        </select>
                      </td>

                      {/* Arrangement & Location */}
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {app.workArrangement ? (
                          <span className="font-medium text-slate-800">
                            {WORK_ARRANGEMENT_LABELS[app.workArrangement]}
                          </span>
                        ) : (
                          '--'
                        )}
                        {app.location && (
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[140px]">
                            {app.location}
                          </div>
                        )}
                      </td>

                      {/* Date Applied */}
                      <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                        {formatFriendlyDate(app.dateApplied)}
                      </td>

                      {/* Next Key Date */}
                      <td className="py-3.5 px-4 text-xs">
                        {app.interviewDate ? (
                          <div
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold ${
                              hasUpcomingInterview
                                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                : 'text-slate-600'
                            }`}
                          >
                            <Calendar className="w-3.5 h-3.5 text-amber-600" />
                            <span>{formatFriendlyDate(app.interviewDate, true)}</span>
                          </div>
                        ) : app.followUpDate ? (
                          <div className="inline-flex items-center gap-1 text-slate-600">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{formatFriendlyDate(app.followUpDate)}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>

                      {/* Linked Docs */}
                      <td className="py-3.5 px-4 text-xs">
                        <div className="flex flex-col gap-1">
                          {app.resumeFileName && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline truncate max-w-[140px]" title={app.resumeFileName}>
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate">{app.resumeFileName}</span>
                            </span>
                          )}
                          {app.coverLetterTitle && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-purple-600 truncate max-w-[140px]">
                              <Mail className="w-3 h-3 shrink-0" />
                              <span>Cover Letter</span>
                            </span>
                          )}
                          {!app.resumeFileName && !app.coverLetterTitle && (
                            <span className="text-slate-400">--</span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenDetailModal(app)}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="View details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(app)}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingApplication(app)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ========================================================================= */}
      {/* ADD / EDIT APPLICATION MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={isAddEditModalOpen}
        onClose={() => setIsAddEditModalOpen(false)}
        title={editingApplication ? `Edit Application: ${editingApplication.company}` : 'Track New Job Application'}
        description="Record your job application details, interview schedules, and relevant application materials."
        maxWidth="2xl"
      >
        <form onSubmit={handleSaveApplication} className="space-y-5 text-sm">
          {/* Section 1: Role & Company */}
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              1. Job Details
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Input
                  label="Company Name *"
                  placeholder="e.g., Google, Stripe, Microsoft"
                  value={formCompany}
                  onChange={(e) => setFormCompany(e.target.value)}
                  error={formErrors.company}
                  required
                />
              </div>
              <div>
                <Input
                  label="Job Title *"
                  placeholder="e.g., Software Engineer, Frontend Dev"
                  value={formJobTitle}
                  onChange={(e) => setFormJobTitle(e.target.value)}
                  error={formErrors.jobTitle}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Application Status *
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as JobApplicationStatus)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="interested">Interested</option>
                  <option value="applied">Applied</option>
                  <option value="assessment">Assessment</option>
                  <option value="interview">Interview</option>
                  <option value="offer">Offer</option>
                  <option value="rejected">Rejected</option>
                  <option value="withdrawn">Withdrawn</option>
                </select>
              </div>

              <div>
                <Input
                  label="Job Posting URL"
                  placeholder="https://company.com/careers/..."
                  value={formJobUrl}
                  onChange={(e) => setFormJobUrl(e.target.value)}
                  error={formErrors.jobUrl}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Location, Arrangement & Salary */}
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              2. Work Setup & Compensation
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Work Arrangement
                </label>
                <select
                  value={formWorkArrangement}
                  onChange={(e) => setFormWorkArrangement(e.target.value as WorkArrangement | '')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="">Unspecified</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">On-site</option>
                </select>
              </div>

              <div>
                <Input
                  label="Location"
                  placeholder="e.g., Seattle, WA / New York"
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                />
              </div>

              <div>
                <Input
                  label="Salary Range"
                  placeholder="e.g., $110k - $130k"
                  value={formSalaryRange}
                  onChange={(e) => setFormSalaryRange(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Section 3: Important Dates */}
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              3. Timeline & Next Rounds
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <Input
                  type="date"
                  label="Date Applied"
                  value={formDateApplied}
                  onChange={(e) => setFormDateApplied(e.target.value)}
                />
              </div>

              <div>
                <Input
                  type="date"
                  label="Next Follow-up Date"
                  value={formFollowUpDate}
                  onChange={(e) => setFormFollowUpDate(e.target.value)}
                />
              </div>

              <div>
                <Input
                  type="datetime-local"
                  label="Next Interview Date"
                  value={formInterviewDate}
                  onChange={(e) => setFormInterviewDate(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Section 4: Contact & Linked Documents */}
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              4. Recruiter Contact & ResumeAI Documents
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Input
                  label="Recruiter / Contact Name"
                  placeholder="e.g., Sarah Jenkins"
                  value={formContactName}
                  onChange={(e) => setFormContactName(e.target.value)}
                />
              </div>

              <div>
                <Input
                  type="email"
                  label="Contact Email"
                  placeholder="recruiter@company.com"
                  value={formContactEmail}
                  onChange={(e) => setFormContactEmail(e.target.value)}
                  error={formErrors.contactEmail}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Link Uploaded Resume
                </label>
                <select
                  value={formResumeId}
                  onChange={(e) => setFormResumeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="">None (No resume linked)</option>
                  {resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fileName} {r.targetRole ? `(${r.targetRole})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Link Saved Cover Letter
                </label>
                <select
                  value={formCoverLetterId}
                  onChange={(e) => setFormCoverLetterId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="">None (No cover letter linked)</option>
                  {coverLetters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName ? `${c.companyName} - ` : ''}
                      {c.jobTitle}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Section 5: Notes & Job Description */}
          <div className="space-y-3">
            <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              5. Job Description & Personal Notes
            </h5>
            <div>
              <Textarea
                label="Personal Notes / Interview Prep"
                placeholder="Questions to ask, interviewer background, salary discussions, referral info..."
                rows={3}
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
              />
            </div>
            <div>
              <Textarea
                label="Job Description"
                placeholder="Paste key responsibilities or requirements from the posting..."
                rows={3}
                value={formJobDescription}
                onChange={(e) => setFormJobDescription(e.target.value)}
              />
            </div>
          </div>

          {/* Footer Submit Buttons */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsAddEditModalOpen(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isSaving}
              leftIcon={isSaving ? <LoadingIndicator size="sm" /> : undefined}
            >
              {isSaving
                ? 'Saving...'
                : editingApplication
                ? 'Update Application'
                : 'Save Application'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================= */}
      {/* APPLICATION DETAIL MODAL */}
      {/* ========================================================================= */}
      {viewingApplication && (
        <Modal
          isOpen={Boolean(viewingApplication)}
          onClose={() => setViewingApplication(null)}
          title={
            <div className="flex items-center gap-2 flex-wrap">
              <span>{viewingApplication.jobTitle}</span>
              <span className="text-slate-400 font-normal">at</span>
              <span className="text-indigo-600">{viewingApplication.company}</span>
            </div>
          }
          description="Detailed breakdown of this tracked opportunity and associated materials."
          maxWidth="2xl"
        >
          <div className="space-y-5 text-sm">
            {/* Quick Status Bar */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Current Status:
                </span>
                <Badge
                  variant={STATUS_BADGE_VARIANTS[viewingApplication.status]}
                  size="md"
                  dot
                >
                  {STATUS_LABELS[viewingApplication.status]}
                </Badge>
              </div>

              {/* Status Stepper Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500 font-medium">Update:</span>
                <select
                  value={viewingApplication.status}
                  onChange={(e) =>
                    handleQuickStatusChange(
                      viewingApplication.id,
                      e.target.value as JobApplicationStatus
                    )
                  }
                  className="text-xs font-semibold rounded-lg px-2.5 py-1 bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                >
                  <option value="interested">Interested</option>
                  <option value="applied">Applied</option>
                  <option value="assessment">Assessment</option>
                  <option value="interview">Interview</option>
                  <option value="offer">Offer</option>
                  <option value="rejected">Rejected</option>
                  <option value="withdrawn">Withdrawn</option>
                </select>
              </div>
            </div>

            {/* Role & Work Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl border border-slate-100 bg-white shadow-2xs">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Arrangement
                </p>
                <p className="text-sm font-semibold text-slate-800 mt-1">
                  {viewingApplication.workArrangement
                    ? WORK_ARRANGEMENT_LABELS[viewingApplication.workArrangement]
                    : 'Unspecified'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Location
                </p>
                <p className="text-sm font-semibold text-slate-800 mt-1 truncate">
                  {viewingApplication.location || 'Not specified'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Compensation
                </p>
                <p className="text-sm font-semibold text-slate-800 mt-1">
                  {viewingApplication.salaryRange || 'Not specified'}
                </p>
              </div>
            </div>

            {/* Timeline Dates Box */}
            <div className="space-y-2 p-4 rounded-xl border border-slate-100 bg-slate-50/50">
              <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Key Dates & Rounds
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                  <span className="text-[11px] text-slate-400 block font-medium">Date Applied</span>
                  <span className="text-xs font-bold text-slate-800 mt-0.5 block">
                    {formatFriendlyDate(viewingApplication.dateApplied)}
                  </span>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-slate-200/70">
                  <span className="text-[11px] text-slate-400 block font-medium">Follow-Up Date</span>
                  <span className="text-xs font-bold text-slate-800 mt-0.5 block">
                    {formatFriendlyDate(viewingApplication.followUpDate)}
                  </span>
                </div>

                <div
                  className={`p-2.5 rounded-lg border ${
                    viewingApplication.interviewDate && isUpcomingDate(viewingApplication.interviewDate)
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-white border-slate-200/70 text-slate-800'
                  }`}
                >
                  <span className="text-[11px] text-slate-400 block font-medium">Next Interview</span>
                  <span className="text-xs font-bold mt-0.5 block">
                    {formatFriendlyDate(viewingApplication.interviewDate, true)}
                  </span>
                </div>
              </div>
            </div>

            {/* Recruiter / Contact & External Links */}
            {(viewingApplication.contactName || viewingApplication.contactEmail || viewingApplication.jobUrl) && (
              <div className="p-4 rounded-xl border border-slate-100 bg-white space-y-2 shadow-2xs">
                <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Contact & Posting Details
                </h5>
                <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
                  {viewingApplication.contactName && (
                    <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>{viewingApplication.contactName}</span>
                    </div>
                  )}
                  {viewingApplication.contactEmail && (
                    <a
                      href={`mailto:${viewingApplication.contactEmail}`}
                      className="flex items-center gap-1.5 text-indigo-600 hover:underline font-medium"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>{viewingApplication.contactEmail}</span>
                    </a>
                  )}
                  {(() => {
                    const safeJobUrl = sanitizeExternalUrl(viewingApplication.jobUrl);
                    return safeJobUrl ? (
                      <a
                        href={safeJobUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>View Original Job Posting</span>
                      </a>
                    ) : null;
                  })()}
                </div>
              </div>
            )}

            {/* Linked Materials */}
            {(viewingApplication.resumeFileName || viewingApplication.coverLetterTitle) && (
              <div className="p-4 rounded-xl border border-slate-100 bg-white space-y-2 shadow-2xs">
                <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Linked Application Materials
                </h5>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {viewingApplication.resumeFileName && (
                    <div className="flex items-center gap-2 p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-100 text-xs text-indigo-900 font-medium">
                      <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Resume: {viewingApplication.resumeFileName}</span>
                    </div>
                  )}
                  {viewingApplication.coverLetterTitle && (
                    <div className="flex items-center gap-2 p-2.5 rounded-lg bg-purple-50/70 border border-purple-100 text-xs text-purple-900 font-medium">
                      <FileText className="w-4 h-4 text-purple-600 shrink-0" />
                      <span>Cover Letter: {viewingApplication.coverLetterTitle}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Notes Section with Inline Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Personal Notes & Interview Prep
                </h5>
                {inlineNote !== (viewingApplication.notes || '') && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleSaveInlineNote}
                    disabled={isSavingInlineNote}
                    leftIcon={isSavingInlineNote ? <LoadingIndicator size="sm" /> : undefined}
                  >
                    {isSavingInlineNote ? 'Saving...' : 'Save Notes'}
                  </Button>
                )}
              </div>
              <Textarea
                rows={3}
                placeholder="Add private recruiter notes, interview feedback, or preparation checklist..."
                value={inlineNote}
                onChange={(e) => setInlineNote(e.target.value)}
              />
            </div>

            {/* Saved Job Description */}
            {viewingApplication.jobDescription && (
              <div className="space-y-1.5 pt-2">
                <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Saved Job Description
                </h5>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {viewingApplication.jobDescription}
                </div>
              </div>
            )}

            {/* Modal Actions Footer */}
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                className="text-rose-600 border-rose-200 hover:bg-rose-50"
                onClick={() => {
                  setDeletingApplication(viewingApplication);
                  setViewingApplication(null);
                }}
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Delete
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingApplication(null)}
                >
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    handleOpenEditModal(viewingApplication);
                    setViewingApplication(null);
                  }}
                  leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                >
                  Edit Application
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* DELETE CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      {deletingApplication && (
        <Modal
          isOpen={Boolean(deletingApplication)}
          onClose={() => setDeletingApplication(null)}
          title="Delete Job Application?"
          maxWidth="sm"
        >
          <div className="space-y-4 text-sm">
            <p className="text-slate-600 leading-relaxed">
              Are you sure you want to permanently delete your application for{' '}
              <strong className="text-slate-900">{deletingApplication.jobTitle}</strong> at{' '}
              <strong className="text-slate-900">{deletingApplication.company}</strong>?
            </p>
            <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-100">
              This action removes only this application record from your tracker. Any linked resumes or cover letters will remain safely stored in your account.
            </p>
            <div className="flex items-center justify-end gap-3 pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeletingApplication(null)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white border-transparent"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
                leftIcon={isDeleting ? <LoadingIndicator size="sm" /> : undefined}
              >
                {isDeleting ? 'Deleting...' : 'Delete Application'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default JobTrackerPage;
