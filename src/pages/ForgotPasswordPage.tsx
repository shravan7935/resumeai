import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Mail, Sun, Moon } from 'lucide-react';
import { Logo } from '../components/common/Logo';
import { formatAuthError } from '../lib/firebase/auth';
import { resetPassword } from '../services/authService';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../hooks/useToast';

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export const ForgotPasswordPage: React.FC = () => {
  const location = useLocation();
  const { toast } = useToast();
  const { theme, toggleTheme } = useTheme();
  const initialEmail =
    typeof (location.state as { email?: unknown } | null)?.email === 'string'
      ? ((location.state as { email: string }).email || '').trim()
      : '';

  const [email, setEmail] = useState(initialEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      const msg = 'Please enter your email address.';
      setErrorMessage(msg);
      toast.warning('Email Required', msg);
      return;
    }

    if (!isValidEmail(normalizedEmail)) {
      const msg = 'Please enter a valid email address.';
      setErrorMessage(msg);
      toast.warning('Invalid Email', msg);
      return;
    }

    setErrorMessage('');
    setIsSubmitting(true);

    try {
      await resetPassword(normalizedEmail);
      setSubmittedEmail(normalizedEmail);
      toast.success(
        'Reset Link Dispatched',
        'If an account exists for that email, password reset instructions have been sent.'
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/user-not-found') {
        setSubmittedEmail(normalizedEmail);
        toast.success(
          'Reset Link Dispatched',
          'If an account exists for that email, password reset instructions have been sent.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        const msg =
          'Email/Password sign-in is currently disabled in Firebase Console (Authentication > Sign-in method). Enable Email/Password authentication or sign in with Google.';
        setErrorMessage(msg);
        toast.error('Password Reset Unavailable', msg);
      } else {
        const msg = formatAuthError(err);
        setErrorMessage(msg);
        toast.error('Password Reset Error', msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-slate-50/70">
      {/* Top Bar with Brand & Theme Toggle */}
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Logo size="lg" href="/" />
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-[440px] bg-white rounded-xl border border-slate-200/90 p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Reset password
            </h1>
            <p className="text-sm text-slate-500 leading-relaxed">
              Enter your account email address and we will send you a link to set a new password.
            </p>
          </div>

          {submittedEmail ? (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200/80 text-xs text-emerald-900 leading-relaxed flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">Check your inbox</p>
                  <p>
                    If an account is registered for{' '}
                    <span className="font-semibold">{submittedEmail}</span>, password reset
                    instructions have been sent. Open only the <span className="font-semibold">most recent</span>{' '}
                    email link once (older links expire automatically).
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedEmail(null);
                    setErrorMessage('');
                  }}
                  className="w-full py-2.5 px-4 rounded-lg border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Send to a different email
                </button>
                <Link
                  to="/login"
                  className="w-full py-2.5 px-4 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-950 font-semibold rounded-lg text-sm text-center transition-colors"
                >
                  Back to Sign In
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    placeholder="you@example.com"
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors"
                  />
                </div>
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200/80 rounded-lg px-3.5 py-2.5 leading-relaxed"
                >
                  {errorMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-950 font-semibold rounded-lg text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                    <span>Sending reset link...</span>
                  </>
                ) : (
                  'Send Reset Link'
                )}
              </button>

              <div className="pt-1 text-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default ForgotPasswordPage;
