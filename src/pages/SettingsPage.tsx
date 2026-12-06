import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Save,
  Key,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  FileText,
  Unlink,
} from 'lucide-react';
import { updateProfile } from 'firebase/auth';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Modal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useAnalysis } from '../context/AnalysisContext';
import { useToast } from '../hooks/useToast';
import { getUserResumes, deleteResume } from '../services/resumeService';
import { formatDate } from '../lib/utils';
import { Resume } from '../types';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    currentUser,
    userProfile,
    updateProfileData,
    updateNotificationSettings,
    changePassword,
    deleteAccount,
    linkGoogle,
    linkPassword,
    unlinkProvider,
    authProviders,
    getUserInitials,
    loading: authLoading,
  } = useAuth();
  const { clearAnalysis } = useAnalysis();

  // Profile Information State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [university, setUniversity] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('Fresher');
  const [isSaving, setIsSaving] = useState(false);

  // Diagnostic Notifications State
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [matchAlerts, setMatchAlerts] = useState(true);
  const [isUpdatingAlerts, setIsUpdatingAlerts] = useState(false);

  // Provider Linking / Unlinking State
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [isUnlinkingProvider, setIsUnlinkingProvider] = useState<'google.com' | 'password' | null>(null);

  // Set Password Modal State (when Google user links a password)
  const [isSetPasswordModalOpen, setIsSetPasswordModalOpen] = useState(false);
  const [setPasswordValue, setSetPasswordValue] = useState('');
  const [confirmSetPasswordValue, setConfirmSetPasswordValue] = useState('');
  const [linkPasswordError, setLinkPasswordError] = useState<string | null>(null);
  const [isSubmittingSetPassword, setIsSubmittingSetPassword] = useState(false);

  // Unlink Confirmation Modal State
  const [unlinkModalProvider, setUnlinkModalProvider] = useState<'google.com' | 'password' | null>(null);

  // Change Password Modal State
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);

  // Delete Account Modal State
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  // Saved Resumes Library State
  const [savedResumes, setSavedResumes] = useState<Resume[]>([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [deletingResumeId, setDeletingResumeId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadSavedResumes() {
      if (!currentUser) {
        setSavedResumes([]);
        return;
      }
      setLoadingResumes(true);
      try {
        const list = await getUserResumes(false, { throwOnError: false });
        if (active) setSavedResumes(list);
      } catch {
        // Keep empty on transient load failure
      } finally {
        if (active) setLoadingResumes(false);
      }
    }
    loadSavedResumes();
    return () => {
      active = false;
    };
  }, [currentUser]);

  const handleDeleteSavedResume = async (resume: Resume) => {
    setDeletingResumeId(resume.id);
    try {
      await deleteResume(resume.id);
      setSavedResumes((prev) => prev.filter((r) => r.id !== resume.id));
      toast.success('Resume Removed', `${resume.fileName} has been removed from your active resumes.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete resume.';
      toast.error('Remove Failed', msg);
    } finally {
      setDeletingResumeId(null);
    }
  };

  // Synchronize state with authenticated profile
  useEffect(() => {
    if (currentUser || userProfile) {
      setName(userProfile?.displayName || currentUser?.displayName || '');
      setEmail(userProfile?.email || currentUser?.email || '');
      setTargetRole(userProfile?.targetRole || '');
      setUniversity(userProfile?.university || '');
      setExperienceLevel(userProfile?.experienceLevel || 'Fresher');
      setMatchAlerts(userProfile?.matchAlerts !== undefined ? userProfile.matchAlerts : true);
      setEmailAlerts(userProfile?.emailAlerts !== undefined ? userProfile.emailAlerts : true);
    }
  }, [currentUser, userProfile]);

  // Handle Profile Form Submission
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      if (currentUser && name.trim() && currentUser.displayName !== name.trim()) {
        await updateProfile(currentUser, { displayName: name.trim() });
      }

      await updateProfileData({
        displayName: name.trim(),
        targetRole: targetRole.trim(),
        university: university.trim(),
        experienceLevel: experienceLevel.trim(),
        matchAlerts,
        emailAlerts,
      });

      toast.success('Settings Saved', 'Your profile and career parameters have been updated.');
    } catch (err) {
      console.error('Failed to update profile:', err);
      toast.error('Save Failed', 'Could not save profile changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Immediate Toggle Handler for High Match Alerts
  const handleToggleMatchAlerts = async (checked: boolean) => {
    setMatchAlerts(checked);
    setIsUpdatingAlerts(true);
    try {
      const res = await updateNotificationSettings({ matchAlerts: checked });
      toast.success(
        'Preferences Updated',
        checked
          ? 'High match job alerts enabled (> 90% skill match).'
          : 'High match job alerts disabled.'
      );
      if (!res.persistedToCloud) {
        toast.info('Local Mode', 'Notification preference saved in local browser storage.');
      }
    } catch (err) {
      console.error('Failed to update match alerts preference:', err);
      setMatchAlerts(!checked); // Rollback optimistic update
      toast.error('Update Failed', 'Could not save notification setting. Please check your connection.');
    } finally {
      setIsUpdatingAlerts(false);
    }
  };

  // Immediate Toggle Handler for Weekly Digest
  const handleToggleEmailAlerts = async (checked: boolean) => {
    setEmailAlerts(checked);
    setIsUpdatingAlerts(true);
    try {
      const res = await updateNotificationSettings({ emailAlerts: checked });
      toast.success(
        'Preferences Updated',
        checked
          ? 'Weekly resume health digest enabled.'
          : 'Weekly resume health digest disabled.'
      );
      if (!res.persistedToCloud) {
        toast.info('Local Mode', 'Notification preference saved in local browser storage.');
      }
    } catch (err) {
      console.error('Failed to update email alerts preference:', err);
      setEmailAlerts(!checked); // Rollback optimistic update
      toast.error('Update Failed', 'Could not save notification setting. Please check your connection.');
    } finally {
      setIsUpdatingAlerts(false);
    }
  };

  // Change Password Submission Handler
  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError('New password cannot be identical to your current password.');
      return;
    }

    setIsSubmittingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      toast.success('Password Changed', 'Your account password has been updated successfully.');
      setIsPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to update password. Please try again.';
      setPasswordError(errorMessage);
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  // Account Deletion Submission Handler
  const handleDeleteAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDeletingAccount) return;
    setDeleteError(null);

    if (deleteConfirmation.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Please type DELETE to confirm account destruction.');
      return;
    }

    if (authProviders.isPasswordUser && !deletePassword) {
      setDeleteError('Please enter your current password to verify authorization.');
      return;
    }

    setIsDeletingAccount(true);
    try {
      await deleteAccount({ currentPassword: deletePassword });
      clearAnalysis();
      setIsDeleteModalOpen(false);
      toast.success(
        'Account & Resumes Deleted',
        'Your account, uploaded resumes, and ATS history have been permanently erased.'
      );
      navigate('/');
    } catch (err: unknown) {
      console.error('Account deletion error:', err);
      const errorMessage =
        err instanceof Error ? err.message : 'Account deletion failed. Please try again.';
      setDeleteError(errorMessage);
      setIsDeletingAccount(false);
    }
  };

  // Handler for linking Google account
  const handleLinkGoogle = async () => {
    if (isLinkingGoogle) return;
    setIsLinkingGoogle(true);
    try {
      await linkGoogle();
      toast.success(
        'Google Account Linked',
        'Your Google account has been successfully linked to your ResumeAI profile.'
      );
    } catch (err: unknown) {
      console.error('Failed to link Google account:', err);
      const message = err instanceof Error ? err.message : 'Failed to link Google account.';
      toast.error('Linking Failed', message);
    } finally {
      setIsLinkingGoogle(false);
    }
  };

  // Handler for setting / linking a password (for accounts created via Google)
  const handleSetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkPasswordError(null);

    if (setPasswordValue.length < 6) {
      setLinkPasswordError('Password must be at least 6 characters long.');
      return;
    }

    if (setPasswordValue !== confirmSetPasswordValue) {
      setLinkPasswordError('Passwords do not match.');
      return;
    }

    setIsSubmittingSetPassword(true);
    try {
      await linkPassword(setPasswordValue);
      toast.success(
        'Password Configured',
        'Email and password sign-in has been enabled for your account.'
      );
      setIsSetPasswordModalOpen(false);
      setSetPasswordValue('');
      setConfirmSetPasswordValue('');
    } catch (err: unknown) {
      console.error('Failed to set password:', err);
      const message = err instanceof Error ? err.message : 'Failed to configure password.';
      setLinkPasswordError(message);
    } finally {
      setIsSubmittingSetPassword(false);
    }
  };

  // Handler for unlinking a provider
  const handleConfirmUnlink = async () => {
    if (!unlinkModalProvider || isUnlinkingProvider) return;
    const providerToUnlink = unlinkModalProvider;
    setIsUnlinkingProvider(providerToUnlink);
    try {
      await unlinkProvider(providerToUnlink);
      const providerName = providerToUnlink === 'google.com' ? 'Google' : 'Password';
      toast.success(
        `${providerName} Unlinked`,
        `${providerName} sign-in method has been removed from your account.`
      );
      setUnlinkModalProvider(null);
    } catch (err: unknown) {
      console.error('Failed to unlink provider:', err);
      const message = err instanceof Error ? err.message : 'Failed to unlink sign-in method.';
      toast.error('Unlink Failed', message);
    } finally {
      setIsUnlinkingProvider(null);
    }
  };

  const initials = getUserInitials();

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title="Profile & Settings"
        description="Manage your personal profile, default career parameters, notification preferences, and account security."
      />

      {/* Main Profile Form */}
      <form onSubmit={handleSave} className="space-y-6">
        {/* Personal Profile Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Personal Profile</CardTitle>
            <CardDescription>
              This information serves as default baseline parameters for your resume analysis and job matching.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="flex items-center gap-4">
              <Avatar
                initials={initials}
                src={userProfile?.photoURL || currentUser?.photoURL || undefined}
                size="xl"
              />
              <div>
                <h4 className="text-sm font-bold text-slate-900">{name || 'User'}</h4>
                <p className="text-xs text-slate-500">{email || 'No email provided'}</p>
                <div className="mt-1.5 flex gap-1.5">
                  <Badge variant="primary" size="sm">
                    {targetRole || 'Candidate'}
                  </Badge>
                  <Badge variant="default" size="sm">
                    {experienceLevel || 'Fresher'}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={authLoading}
              />

              <Input
                label="Email Address"
                type="email"
                value={email}
                disabled
                helperText="Email address is managed via your authentication provider."
              />

              <Input
                label="Primary Target Career / Title"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Full Stack AI Engineer"
                helperText="Default target role applied when scanning new resumes"
              />

              <Input
                label="University / Institution"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. Stanford University or IIT"
              />
            </div>
          </CardContent>
        </Card>

        {/* Diagnostic Notifications Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Diagnostic Notifications</CardTitle>
            <CardDescription>
              Configure updates on job matching scores and automated resume recommendations. Changes persist across sessions.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-colors">
              <div>
                <p className="text-xs font-bold text-slate-900">High Match Job Alerts</p>
                <p className="text-[11px] text-slate-500">
                  Notify when a new position matches &gt; 90% with your analyzed resume skills.
                </p>
              </div>
              <input
                type="checkbox"
                checked={matchAlerts}
                disabled={isUpdatingAlerts}
                onChange={(e) => handleToggleMatchAlerts(e.target.checked)}
                className="h-4 w-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                aria-label="High Match Job Alerts"
              />
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-colors">
              <div>
                <p className="text-xs font-bold text-slate-900">Weekly Resume Health Digest</p>
                <p className="text-[11px] text-slate-500">
                  Summary of trending technical skills and ATS algorithm changes in tech.
                </p>
              </div>
              <input
                type="checkbox"
                checked={emailAlerts}
                disabled={isUpdatingAlerts}
                onChange={(e) => handleToggleEmailAlerts(e.target.checked)}
                className="h-4 w-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                aria-label="Weekly Resume Health Digest"
              />
            </div>
          </CardContent>
        </Card>

        {/* Save Changes Button */}
        <div className="flex justify-end">
          <Button
            type="submit"
            size="lg"
            isLoading={isSaving}
            className="w-full sm:w-auto"
            leftIcon={<Save className="w-4 h-4" />}
          >
            Save Changes
          </Button>
        </div>
      </form>

      {/* Account Security & Linked Providers Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              <CardTitle className="text-base">Account Security & Sign-In Methods</CardTitle>
            </div>
            <Badge variant="primary" size="sm">
              {authProviders.providerCount} {authProviders.providerCount === 1 ? 'Method' : 'Methods'} Linked
            </Badge>
          </div>
          <CardDescription>
            Manage the authentication methods connected to your account. You can log in using any linked provider.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Lockout Prevention Notice when only 1 method is configured */}
          {authProviders.providerCount <= 1 && (
            <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200/80 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <p>
                <strong>Lockout Prevention Active:</strong> Your account currently relies on a single sign-in method. You cannot unlink it without first connecting another provider. Link an additional method to maintain uninterrupted access.
              </p>
            </div>
          )}

          {/* Google OAuth Provider Row */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 shadow-xs flex items-center justify-center shrink-0">
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-slate-900">Google Account</p>
                  {authProviders.isGoogleUser ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      Connected
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400 font-medium">Not Connected</span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {authProviders.isGoogleUser
                    ? 'Enables 1-click authentication using your verified Google credentials.'
                    : 'Link your Google account to log in with 1-click Google OAuth.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
              {authProviders.isGoogleUser ? (
                authProviders.providerCount <= 1 ? (
                  <Badge variant="default" size="sm" className="text-slate-500">
                    Primary Sign-In
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setUnlinkModalProvider('google.com')}
                    disabled={Boolean(isUnlinkingProvider)}
                    leftIcon={<Unlink className="w-3.5 h-3.5 text-rose-500" />}
                    className="hover:border-rose-300 hover:text-rose-600"
                  >
                    Unlink
                  </Button>
                )
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleLinkGoogle}
                  isLoading={isLinkingGoogle}
                  disabled={isLinkingGoogle || authLoading}
                >
                  Connect Google
                </Button>
              )}
            </div>
          </div>

          {/* Email & Password Provider Row */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 shadow-xs flex items-center justify-center shrink-0 text-slate-700">
                <Key className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-slate-900">Email & Password</p>
                  {authProviders.isPasswordUser ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      Configured
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400 font-medium">Not Configured</span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {authProviders.isPasswordUser
                    ? 'Allows sign-in using your email address and password.'
                    : 'Set a password to enable direct email & password authentication.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
              {authProviders.isPasswordUser ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setPasswordError(null);
                      setIsPasswordModalOpen(true);
                    }}
                    leftIcon={<Key className="w-3.5 h-3.5" />}
                  >
                    Change Password
                  </Button>
                  {authProviders.providerCount <= 1 ? (
                    <Badge variant="default" size="sm" className="text-slate-500">
                      Primary Sign-In
                    </Badge>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setUnlinkModalProvider('password')}
                      disabled={Boolean(isUnlinkingProvider)}
                      leftIcon={<Unlink className="w-3.5 h-3.5 text-rose-500" />}
                      className="hover:border-rose-300 hover:text-rose-600"
                    >
                      Unlink
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setLinkPasswordError(null);
                    setSetPasswordValue('');
                    setConfirmSetPasswordValue('');
                    setIsSetPasswordModalOpen(true);
                  }}
                  leftIcon={<Key className="w-3.5 h-3.5" />}
                >
                  Set Password
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Saved Resumes Management Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-sky-600" />
              <CardTitle className="text-base">Saved Resumes ({savedResumes.length})</CardTitle>
            </div>
          </div>
          <CardDescription>
            View where your uploaded resumes are stored and remove duplicate or outdated files.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {loadingResumes ? (
            <p className="text-xs text-slate-500">Loading saved resumes...</p>
          ) : savedResumes.length === 0 ? (
            <p className="text-xs text-slate-500">No active resumes saved yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
              {savedResumes.map((resume) => {
                const isLocalOnly = resume.id.startsWith('local-') || !resume.storageKey;
                return (
                  <div
                    key={resume.id}
                    className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {resume.fileName}
                        </span>
                        <Badge variant="default" size="sm">
                          {isLocalOnly ? 'Local Cache' : 'Private Storage'}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Role: {resume.targetRole || 'General'} • Uploaded {formatDate(resume.createdAt)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      isLoading={deletingResumeId === resume.id}
                      disabled={deletingResumeId === resume.id}
                      onClick={() => handleDeleteSavedResume(resume)}
                      leftIcon={<Trash2 className="w-3.5 h-3.5 text-rose-600" />}
                      className="self-start sm:self-center shrink-0 hover:border-rose-300 hover:text-rose-600"
                    >
                      Remove
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Account & Resumes Block */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-2xl bg-white border border-rose-200/80 shadow-sm">
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-slate-900">Delete Account & Resumes</h4>
          <p className="text-xs text-slate-500 max-w-xl">
            Permanently purge your account, all uploaded resume documents, ATS evaluation history, job matches, and tailored cover letters. This action cannot be reversed.
          </p>
        </div>
        <Button
          type="button"
          variant="danger"
          size="md"
          leftIcon={<Trash2 className="w-4 h-4" />}
          onClick={() => {
            setDeleteError(null);
            setDeleteConfirmation('');
            setDeletePassword('');
            setIsDeleteModalOpen(true);
          }}
          className="w-full sm:w-auto shrink-0"
        >
          Delete Account & Resumes
        </Button>
      </div>

      {/* Change Password Modal */}
      <Modal
        isOpen={isPasswordModalOpen}
        onClose={() => {
          if (!isSubmittingPassword) {
            setIsPasswordModalOpen(false);
            setPasswordError(null);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
          }
        }}
        title="Change Account Password"
        description="Verify your current credentials and provide a new secure password of at least 6 characters."
        maxWidth="md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmittingPassword}
              onClick={() => setIsPasswordModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="change-password-form"
              variant="primary"
              size="sm"
              isLoading={isSubmittingPassword}
              leftIcon={<Key className="w-4 h-4" />}
            >
              Update Password
            </Button>
          </>
        }
      >
        <form
          id="change-password-form"
          onSubmit={handleChangePasswordSubmit}
          className="space-y-4"
        >
          {passwordError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}

          <Input
            label="Current Password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="••••••••"
            required
            autoComplete="current-password"
            disabled={isSubmittingPassword}
          />

          <Input
            label="New Password"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            required
            autoComplete="new-password"
            disabled={isSubmittingPassword}
            helperText="Choose a strong password containing letters, numbers, and symbols."
          />

          <Input
            label="Confirm New Password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            required
            autoComplete="new-password"
            disabled={isSubmittingPassword}
          />
        </form>
      </Modal>

      {/* Delete Account & Resumes Confirmation Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          if (!isDeletingAccount) {
            setIsDeleteModalOpen(false);
            setDeleteError(null);
            setDeleteConfirmation('');
            setDeletePassword('');
          }
        }}
        title="Delete Account & Resumes"
        description="This action is permanent and completely irreversible. Please review the details below."
        maxWidth="lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDeletingAccount}
              onClick={() => setIsDeleteModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="delete-account-form"
              variant="danger"
              size="sm"
              isLoading={isDeletingAccount}
              disabled={
                isDeletingAccount ||
                deleteConfirmation.trim().toUpperCase() !== 'DELETE' ||
                (authProviders.isPasswordUser && !deletePassword)
              }
              leftIcon={<Trash2 className="w-4 h-4" />}
            >
              Permanently Delete Everything
            </Button>
          </>
        }
      >
        <form
          id="delete-account-form"
          onSubmit={handleDeleteAccountSubmit}
          className="space-y-4"
        >
          {deleteError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{deleteError}</span>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-amber-900 text-xs space-y-2">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              The following user resources will be permanently destroyed:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-700">
              <li>All uploaded resume documents (.pdf, .docx) stored in Firebase Cloud Storage.</li>
              <li>All ATS resume audit scores, historical evaluation benchmarks, and extracted text.</li>
              <li>All saved job descriptions, gap match results, and skill compatibility logs.</li>
              <li>All tailored cover letters and customized drafts.</li>
              <li>All prioritized improvement recommendations and action checklists.</li>
              <li>Your user profile, career preferences, and authentication credentials.</li>
            </ul>
          </div>

          {authProviders.isPasswordUser && (
            <Input
              label="Enter Password to Verify Ownership"
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Your current password"
              required
              disabled={isDeletingAccount}
              helperText="Re-authentication is required to authorize permanent account erasure."
            />
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Type <span className="text-rose-600 font-bold select-all">DELETE</span> to Confirm
            </label>
            <input
              type="text"
              value={deleteConfirmation}
              onChange={(e) => setDeleteConfirmation(e.target.value)}
              placeholder="DELETE"
              disabled={isDeletingAccount}
              className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              required
            />
          </div>
        </form>
      </Modal>

      {/* Set Password Modal (for accounts currently linked only via Google) */}
      <Modal
        isOpen={isSetPasswordModalOpen}
        onClose={() => {
          if (!isSubmittingSetPassword) {
            setIsSetPasswordModalOpen(false);
            setLinkPasswordError(null);
            setSetPasswordValue('');
            setConfirmSetPasswordValue('');
          }
        }}
        title="Set Account Password"
        description="Configure a secure password to enable email & password sign-in alongside Google."
        maxWidth="md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmittingSetPassword}
              onClick={() => setIsSetPasswordModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="set-password-form"
              variant="primary"
              size="sm"
              isLoading={isSubmittingSetPassword}
              leftIcon={<Key className="w-4 h-4" />}
            >
              Set Password
            </Button>
          </>
        }
      >
        <form
          id="set-password-form"
          onSubmit={handleSetPasswordSubmit}
          className="space-y-4"
        >
          {linkPasswordError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{linkPasswordError}</span>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs">
            Password sign-in will be linked to your account email: <strong>{currentUser?.email || userProfile?.email}</strong>.
          </div>

          <Input
            label="New Password"
            type="password"
            value={setPasswordValue}
            onChange={(e) => setSetPasswordValue(e.target.value)}
            placeholder="Minimum 6 characters"
            required
            autoComplete="new-password"
            disabled={isSubmittingSetPassword}
            helperText="Choose a strong password with at least 6 characters."
          />

          <Input
            label="Confirm Password"
            type="password"
            value={confirmSetPasswordValue}
            onChange={(e) => setConfirmSetPasswordValue(e.target.value)}
            placeholder="Re-enter password"
            required
            autoComplete="new-password"
            disabled={isSubmittingSetPassword}
          />
        </form>
      </Modal>

      {/* Unlink Provider Confirmation Modal */}
      <Modal
        isOpen={Boolean(unlinkModalProvider)}
        onClose={() => {
          if (!isUnlinkingProvider) {
            setUnlinkModalProvider(null);
          }
        }}
        title={`Unlink ${unlinkModalProvider === 'google.com' ? 'Google Account' : 'Password Sign-In'}`}
        description="Verify removing this authentication method from your ResumeAI profile."
        maxWidth="md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(isUnlinkingProvider)}
              onClick={() => setUnlinkModalProvider(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              isLoading={Boolean(isUnlinkingProvider)}
              onClick={handleConfirmUnlink}
              leftIcon={<Unlink className="w-4 h-4" />}
            >
              Confirm Unlink
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-amber-900 text-xs space-y-2">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Lockout Prevention Verified
            </p>
            <p className="text-slate-600">
              You will continue to have access to your account and all stored resumes through your remaining sign-in method:
              <strong> {unlinkModalProvider === 'google.com' ? 'Email & Password' : 'Google OAuth'}</strong>.
            </p>
          </div>
          <p className="text-xs text-slate-500">
            Are you sure you want to disconnect {unlinkModalProvider === 'google.com' ? 'Google OAuth' : 'password sign-in'}? You can reconnect it again at any time.
          </p>
        </div>
      </Modal>
    </div>
  );
};

export default SettingsPage;

