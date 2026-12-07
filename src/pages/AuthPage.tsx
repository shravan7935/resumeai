import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  Info,
  Sun,
  Moon,
  CheckCircle2,
} from 'lucide-react';
import { formatAuthError } from '../services/authService';
import { getSafeInternalRedirect } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../hooks/useToast';
import { Logo } from '../components/common/Logo';

export interface AuthPageProps {
  initialMode?: 'signin' | 'signup';
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { theme, toggleTheme } = useTheme();
  const {
    isAuthenticated,
    loading: authLoading,
    signUp,
    signIn,
    signInWithGoogle,
    redirectAuthStatus,
    redirectAuthError,
    redirectTargetPath,
    clearRedirectAuthError,
  } = useAuth();

  const isSignupRoute = initialMode === 'signup' || location.pathname === '/signup';
  const [isSignUp, setIsSignUp] = useState(isSignupRoute);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const redirectingActive = isRedirecting || redirectAuthStatus === 'redirecting';
  const googleBusy = isGoogleLoading || redirectingActive;
  const authInProgress = isLoading || googleBusy || isTransitioning;

  // Keep tab state synchronized if route changes
  useEffect(() => {
    if (initialMode) {
      setIsSignUp(initialMode === 'signup');
    } else if (location.pathname === '/signup') {
      setIsSignUp(true);
    } else if (location.pathname === '/login') {
      setIsSignUp(false);
    }
  }, [initialMode, location.pathname]);

  // Surface any redirect authentication error once without duplicate notifications
  useEffect(() => {
    if (redirectAuthError) {
      clearRedirectAuthError?.();
      toast.error('Google Sign In', redirectAuthError);
    }
  }, [redirectAuthError, clearRedirectAuthError, toast]);

  // If already authenticated (and not mid-animated submit), redirect cleanly
  useEffect(() => {
    if (!authLoading && isAuthenticated && !authInProgress) {
      const from = getSafeInternalRedirect(
        redirectTargetPath || (location.state as { from?: { pathname: unknown } })?.from?.pathname
      );
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, authLoading, authInProgress, redirectTargetPath, navigate, location]);

  const isValidEmail = (val: string): boolean => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
  };

  const completeWithTransition = async (fromPath: string) => {
    setIsTransitioning(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    navigate(fromPath, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (authInProgress) return;

    if (isSignUp && !name.trim()) {
      toast.warning('Name Required', 'Please enter your full name.');
      return;
    }

    if (!email.trim()) {
      toast.warning('Email Required', 'Please enter your email address.');
      return;
    }

    if (!isValidEmail(email)) {
      toast.warning('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    if (!password) {
      toast.warning('Password Required', 'Please enter your password.');
      return;
    }

    if (isSignUp) {
      if (password.length < 6) {
        toast.warning('Weak Password', 'Password must be at least 6 characters long.');
        return;
      }
      if (!confirmPassword) {
        toast.warning('Confirm Password', 'Please confirm your password.');
        return;
      }
      if (password !== confirmPassword) {
        toast.warning('Passwords Do Not Match', 'Please make sure your passwords match.');
        return;
      }
    }

    setIsLoading(true);

    try {
      if (isSignUp) {
        await signUp(name, email, password);
        toast.success('Account Created', 'Welcome to ResumeAI! Your account is ready.');
      } else {
        await signIn(email, password, rememberMe);
        toast.success('Welcome Back!', 'Signed in to your ResumeAI dashboard.');
      }
      const from = getSafeInternalRedirect(
        (location.state as { from?: { pathname: unknown } })?.from?.pathname
      );
      await completeWithTransition(from);
    } catch (err: unknown) {
      setIsTransitioning(false);
      toast.error(
        isSignUp ? 'Registration Failed' : 'Sign In Failed',
        formatAuthError(err)
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (authInProgress) return;

    const from = getSafeInternalRedirect(
      (location.state as { from?: { pathname: unknown } })?.from?.pathname
    );

    setIsGoogleLoading(true);
    let didRedirect = false;

    try {
      // Initiate Google Sign-In directly from user click gesture (no preceding awaits)
      const outcome = await signInWithGoogle(from);
      if (outcome && outcome.redirected) {
        didRedirect = true;
        setIsRedirecting(true);
        toast.info(
          'Redirecting to Google',
          'Popups were blocked by your browser. Continuing with Google redirect sign-in...'
        );
        return;
      }

      toast.success('Google Authentication', 'Signed in successfully with Google.');
      await completeWithTransition(from);
    } catch (err: unknown) {
      setIsTransitioning(false);
      setIsRedirecting(false);
      toast.error('Google Sign In', formatAuthError(err));
    } finally {
      if (!didRedirect) {
        setIsGoogleLoading(false);
      }
    }
  };

  const handleForgotPassword = (e: React.MouseEvent) => {
    e.preventDefault();
    navigate('/forgot-password', {
      state: email.trim() ? { email: email.trim() } : undefined,
    });
  };

  const handleTabChange = (signUpMode: boolean) => {
    setIsSignUp(signUpMode);
    navigate(signUpMode ? '/signup' : '/login', { replace: true, state: location.state });
  };

  const redirectPath = (location.state as { from?: { pathname: string } })?.from?.pathname;
  const getAuthContextMessage = (): string | null => {
    if (!redirectPath || redirectPath === '/') return null;
    if (redirectPath.startsWith('/analyze')) {
      return 'Sign in or create a free account to upload your resume and run personalized ATS analysis.';
    }
    if (redirectPath.startsWith('/job-match')) {
      return 'Sign in or create an account to match your saved resumes against job descriptions.';
    }
    if (redirectPath.startsWith('/dashboard')) {
      return 'Sign in to access your personal ResumeAI dashboard and saved analysis history.';
    }
    if (redirectPath.startsWith('/skill-gap')) {
      return 'Sign in to generate and save personalized skill gap learning roadmaps.';
    }
    if (redirectPath.startsWith('/applications') || redirectPath.startsWith('/tracker')) {
      return 'Sign in to manage your private job application tracker.';
    }
    if (redirectPath.startsWith('/settings')) {
      return 'Sign in to view and manage your account settings.';
    }
    return 'Please sign in or create a free account to access this feature.';
  };
  const authContextMessage = getAuthContextMessage();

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

      {/* Main Centered Container */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <div
          className={`w-full max-w-[440px] bg-white rounded-xl border border-slate-200/90 p-6 sm:p-8 space-y-6 transition-all duration-300 ${
            isTransitioning ? 'scale-[0.98] opacity-75' : 'scale-100 opacity-100'
          }`}
        >
          {isTransitioning ? (
            <div className="py-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto animate-pulse">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900">
                  {isSignUp ? 'Setting up your workspace...' : 'Opening your dashboard...'}
                </h2>
                <p className="text-xs text-slate-500">Redirecting smoothly</p>
              </div>
            </div>
          ) : (
            <>
              {/* Top Switcher Tabs */}
              <div className="bg-slate-100 border border-slate-200/80 p-1 rounded-lg flex items-center text-sm font-medium">
                <button
                  type="button"
                  id="switch-to-signin-tab"
                  onClick={() => handleTabChange(false)}
                  className={`flex-1 py-2 text-center rounded-md transition-colors cursor-pointer ${
                    !isSignUp
                      ? 'bg-white text-slate-900 font-semibold border border-slate-200/70'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  id="switch-to-signup-tab"
                  onClick={() => handleTabChange(true)}
                  className={`flex-1 py-2 text-center rounded-md transition-colors cursor-pointer ${
                    isSignUp
                      ? 'bg-white text-slate-900 font-semibold border border-slate-200/70'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {/* Contextual Redirect Prompt */}
              {authContextMessage && (
                <div className="rounded-lg bg-sky-50 border border-sky-200/80 p-3 flex items-start gap-2.5 text-xs text-slate-700">
                  <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="leading-relaxed">{authContextMessage}</p>
                    <Link
                      to="/demo"
                      className="inline-block font-semibold text-sky-600 hover:underline"
                    >
                      Or explore the interactive demo →
                    </Link>
                  </div>
                </div>
              )}

              {/* Heading & Subtitle */}
              <div className="space-y-1">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  {isSignUp ? 'Create your account' : 'Welcome back'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 font-normal">
                  {isSignUp
                    ? 'Sign up to start improving your resume with ResumeAI.'
                    : 'Sign in to continue to your ResumeAI workspace.'}
                </p>
              </div>

              {/* Auth Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                {isSignUp && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-name"
                        type="text"
                        required
                        autoComplete="name"
                        placeholder="Enter your full name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="Enter your email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={isSignUp ? 'new-password' : 'current-password'}
                      placeholder={isSignUp ? 'Create a password (min 6 characters)' : 'Enter your password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-10 pr-10 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors"
                    />
                    <button
                      type="button"
                      id="toggle-password-visibility"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-0.5 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {isSignUp && (
                    <p className="text-[11px] text-slate-400 mt-1">Must be at least 6 characters</p>
                  )}
                </div>

                {/* Confirm Password (Signup only) */}
                {isSignUp && (
                  <div>
                    <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        placeholder="Re-enter your password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors"
                      />
                      <button
                        type="button"
                        id="toggle-confirm-password-visibility"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-0.5 cursor-pointer"
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {!isSignUp && (
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-neutral-900 focus:ring-sky-500 cursor-pointer"
                      />
                      <span>Remember me</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      disabled={authInProgress}
                      className="font-semibold text-sky-600 hover:underline cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {/* Primary Submit Button */}
                <div className="pt-1">
                  <button
                    id="auth-submit-btn"
                    type="submit"
                    disabled={authInProgress}
                    className="w-full py-2.5 px-4 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-950 font-semibold rounded-lg text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                        <span>{isSignUp ? 'Creating account...' : 'Signing in...'}</span>
                      </>
                    ) : isSignUp ? (
                      'Create Account'
                    ) : (
                      'Sign In'
                    )}
                  </button>
                </div>
              </form>

              {/* OR Divider */}
              <div className="relative my-3 text-center">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <span className="relative px-3 bg-white text-xs font-medium text-slate-400 uppercase tracking-wider">
                  OR
                </span>
              </div>

              {/* Google Sign In Button */}
              <button
                id="google-signin-btn"
                type="button"
                onClick={handleGoogleAuth}
                disabled={authInProgress}
                className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold rounded-lg text-sm transition-colors flex items-center justify-center gap-2.5 cursor-pointer hover:border-slate-300 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {googleBusy ? (
                  <>
                    <div className="w-4 h-4 border-2 border-slate-300 border-t-sky-600 rounded-full animate-spin" />
                    <span>
                      {redirectingActive ? 'Redirecting to Google...' : 'Connecting to Google...'}
                    </span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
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
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              {/* Footer Switcher */}
              <div className="pt-1 text-center">
                <p className="text-xs text-slate-600">
                  {isSignUp ? (
                    <>
                      Already have an account?{' '}
                      <button
                        id="switch-to-signin-link"
                        type="button"
                        onClick={() => handleTabChange(false)}
                        className="font-semibold text-sky-600 hover:underline cursor-pointer"
                      >
                        Sign in
                      </button>
                    </>
                  ) : (
                    <>
                      Don&apos;t have an account?{' '}
                      <button
                        id="switch-to-signup-link"
                        type="button"
                        onClick={() => handleTabChange(true)}
                        className="font-semibold text-sky-600 hover:underline cursor-pointer"
                      >
                        Create account
                      </button>
                    </>
                  )}
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
