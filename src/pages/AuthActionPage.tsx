import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock, RefreshCw } from 'lucide-react';
import { auth, formatAuthError } from '../lib/firebase/auth';
import { Logo } from '../components/common/Logo';
import { useToast } from '../hooks/useToast';

const EXPIRED_OR_INVALID_MESSAGE =
  'Your password reset link is invalid or has expired. Please request a new password reset link.';

// Deduplicate concurrent verifyPasswordResetCode calls for the same oobCode under React StrictMode
const inFlightCodeVerifications = new Map<string, Promise<string>>();

function verifyResetCodeDeduplicated(oobCode: string): Promise<string> {
  const existing = inFlightCodeVerifications.get(oobCode);
  if (existing) {
    return existing;
  }
  const promise = verifyPasswordResetCode(auth, oobCode).finally(() => {
    inFlightCodeVerifications.delete(oobCode);
  });
  inFlightCodeVerifications.set(oobCode, promise);
  return promise;
}

export const AuthActionPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const mode = (searchParams.get('mode') || '').trim();
  const oobCode = (searchParams.get('oobCode') || '').trim();

  const [verifying, setVerifying] = useState(true);
  const [verifiedEmail, setVerifiedEmail] = useState<string>('');
  const [verifyError, setVerifyError] = useState<string>('');
  const [isRetryableError, setIsRetryableError] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  const runVerification = useCallback(async () => {
    if (mode !== 'resetPassword' || !oobCode) {
      setVerifyError(EXPIRED_OR_INVALID_MESSAGE);
      setIsRetryableError(false);
      setVerifying(false);
      return;
    }

    setVerifying(true);
    setVerifyError('');
    setIsRetryableError(false);

    try {
      const accountEmail = await verifyResetCodeDeduplicated(oobCode);
      setVerifiedEmail(accountEmail);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = (err as { message?: string })?.message || '';

      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setVerifyError(EXPIRED_OR_INVALID_MESSAGE);
      } else if (code === 'auth/network-request-failed') {
        setIsRetryableError(true);
        setVerifyError(
          'Network error while verifying your password reset link. Please check your connection and try again.'
        );
      } else if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/invalid-api-key' ||
        code === 'auth/api-key-not-valid' ||
        rawMsg.includes('PASSWORD_LOGIN_DISABLED')
      ) {
        setVerifyError(
          'Email/Password authentication is currently disabled in Firebase Authentication settings for this project. Enable Email/Password sign-in in Firebase Console or use Google Sign-In.'
        );
      } else {
        setVerifyError(formatAuthError(err));
      }
    } finally {
      setVerifying(false);
    }
  }, [mode, oobCode]);

  useEffect(() => {
    let active = true;
    if (!active) return;
    void runVerification();
    return () => {
      active = false;
    };
  }, [runVerification]);

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || completed) return;

    if (newPassword.length < 6) {
      const msg = 'Password must be at least 6 characters long.';
      setFormError(msg);
      toast.warning('Password Too Short', msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = 'Passwords do not match. Please enter the same password in both fields.';
      setFormError(msg);
      toast.warning('Passwords Do Not Match', msg);
      return;
    }

    setFormError('');
    setSubmitting(true);

    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setCompleted(true);
      toast.success('Password Updated', 'Your password has been reset. You can now sign in.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setVerifyError(EXPIRED_OR_INVALID_MESSAGE);
      } else {
        const msg = formatAuthError(err);
        setFormError(msg);
        toast.error('Reset Failed', msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <Logo size="xl" href="/" />
          <h1 className="text-xl font-bold text-slate-900 pt-2">Reset Your Password</h1>
          {verifiedEmail && !completed && !verifyError && (
            <p className="text-xs text-slate-500">
              Setting a new password for{' '}
              <span className="font-semibold text-slate-700">{verifiedEmail}</span>
            </p>
          )}
        </div>

        {verifying ? (
          <div className="py-8 flex flex-col items-center gap-3" role="status" aria-live="polite">
            <div className="w-8 h-8 border-3 border-indigo-600/30 border-t-indigo-600 rounded-full animate-spin" />
            <p className="text-xs font-medium text-slate-500">Verifying your reset link...</p>
          </div>
        ) : completed ? (
          <div className="space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="text-sm text-slate-600">
              Your password has been updated successfully. Sign in with your new password to
              continue.
            </p>
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="w-full py-2.5 px-4 bg-[#3e3ce8] hover:bg-[#3432d0] text-white font-semibold rounded-xl text-sm transition-colors cursor-pointer"
            >
              Back to Sign In
            </button>
          </div>
        ) : verifyError ? (
          <div className="space-y-4 text-center" role="alert">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <AlertCircle className="w-6 h-6" />
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">{verifyError}</p>
            <div className="flex flex-col gap-2.5">
              {isRetryableError && (
                <button
                  type="button"
                  onClick={() => void runVerification()}
                  className="w-full py-2.5 px-4 border border-slate-200 text-slate-700 font-semibold rounded-xl text-sm hover:bg-slate-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Try Again</span>
                </button>
              )}
              <Link
                to="/forgot-password"
                className="block w-full py-2.5 px-4 bg-[#3e3ce8] hover:bg-[#3432d0] text-white font-semibold rounded-xl text-sm transition-colors text-center"
              >
                Request New Reset Link
              </Link>
              <Link
                to="/login"
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 pt-1"
              >
                Back to Sign In
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="new-password" className="block text-xs font-semibold text-slate-700">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="At least 6 characters"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#3e3ce8]/30 focus:border-[#3e3ce8]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-new-password"
                className="block text-xs font-semibold text-slate-700"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="confirm-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="Re-enter your new password"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#3e3ce8]/30 focus:border-[#3e3ce8]"
                />
              </div>
            </div>

            {formError && (
              <p
                role="alert"
                className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200/80 rounded-xl px-3.5 py-2.5"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-[#3e3ce8] hover:bg-[#3432d0] text-white font-semibold rounded-xl text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Update Password</span>
              )}
            </button>

            <div className="text-center pt-1">
              <Link to="/login" className="text-xs font-semibold text-slate-500 hover:text-slate-800">
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default AuthActionPage;
