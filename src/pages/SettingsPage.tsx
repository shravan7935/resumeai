import React, { useState, useEffect } from 'react';
import {
  Save,
} from 'lucide-react';
import { updateProfile } from 'firebase/auth';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';

export const SettingsPage: React.FC = () => {
  const { toast } = useToast();
  const { currentUser, userProfile, updateProfileData, getUserInitials } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [university, setUniversity] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('Fresher');
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [matchAlerts, setMatchAlerts] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (currentUser || userProfile) {
      setName(userProfile?.displayName || currentUser?.displayName || '');
      setEmail(userProfile?.email || currentUser?.email || '');
      setTargetRole(userProfile?.targetRole || '');
      setUniversity(userProfile?.university || '');
      setExperienceLevel(userProfile?.experienceLevel || 'Student / Candidate');
    }
  }, [currentUser, userProfile]);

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
      });

      toast.success('Settings Saved', 'Your profile and preferences have been updated.');
    } catch (err) {
      console.error('Failed to update profile:', err);
      toast.error('Save Failed', 'Could not save profile changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const initials = getUserInitials();

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title="Profile & Settings"
        description="Manage your account information, default target career preferences, and notification rules."
      />

      <form onSubmit={handleSave} className="space-y-6">
        {/* Profile Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Personal Profile</CardTitle>
            <CardDescription>
              This information will be used as default baseline parameters for your resume analysis and job matching.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="flex items-center gap-4">
              <Avatar initials={initials} src={userProfile?.photoURL || currentUser?.photoURL || undefined} size="xl" />
              <div>
                <h4 className="text-sm font-bold text-slate-900">{name || 'User'}</h4>
                <p className="text-xs text-slate-500">{email || 'No email provided'}</p>
                <div className="mt-1.5 flex gap-1.5">
                  <Badge variant="primary" size="sm">
                    {targetRole || 'Candidate'}
                  </Badge>
                  <Badge variant="default" size="sm">
                    {experienceLevel || 'Student'}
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
              />

              <Input
                label="Email Address"
                type="email"
                value={email}
                disabled
                helperText="Email is managed via Firebase Authentication"
              />

              <Input
                label="Primary Target Career / Title"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Full Stack AI Engineer"
                helperText="Default role when evaluating new resumes"
              />

              <Input
                label="University / Institution"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. Computer Science & Engineering"
              />
            </div>
          </CardContent>
        </Card>

        {/* Notifications & AI Preferences */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Diagnostic Notifications</CardTitle>
            <CardDescription>
              Configure updates on job matching scores and automated resume recommendations.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  High Match Job Alerts
                </p>
                <p className="text-[11px] text-slate-500">
                  Notify when a new position matches &gt; 90% with your analyzed resume skills.
                </p>
              </div>
              <input
                type="checkbox"
                checked={matchAlerts}
                onChange={(e) => setMatchAlerts(e.target.checked)}
                className="h-4 w-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Weekly Resume Health Digest
                </p>
                <p className="text-[11px] text-slate-500">
                  Summary of trending technical skills and ATS algorithm changes in tech.
                </p>
              </div>
              <input
                type="checkbox"
                checked={emailAlerts}
                onChange={(e) => setEmailAlerts(e.target.checked)}
                className="h-4 w-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* Action Button */}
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
    </div>
  );
};

export default SettingsPage;
