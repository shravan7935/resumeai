import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  Info,
} from 'lucide-react';
import { resetPassword, formatAuthError } from '../services/authService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { Logo } from '../components/common/Logo';

export interface AuthPageProps {
  initialMode?: 'signin' | 'signup';
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isAuthenticated, loading: authLoading, signUp, signIn, signInWithGoogle } = useAuth();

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

  // If already authenticated, redirect to dashboard or requested page
  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard';
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, authLoading, navigate, location]);

  const isValidEmail = (val: string): boolean => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isLoading || isGoogleLoading) return;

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
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard';
      navigate(from, { replace: true });
    } catch (err: unknown) {
      toast.error(
        isSignUp ? 'Registration Failed' : 'Sign In Failed',
        formatAuthError(err)
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (isLoading || isGoogleLoading) return;

    setIsGoogleLoading(true);
    try {
      await signInWithGoogle();
      toast.success('Google Authentication', 'Signed in successfully with Google.');
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard';
      navigate(from, { replace: true });
    } catch (err: unknown) {
      toast.error('Google Sign In', formatAuthError(err));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      toast.warning('Email Required', 'Please enter your email address in the field above to receive password reset instructions.');
      return;
    }
    if (!isValidEmail(email)) {
      toast.warning('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    try {
      await resetPassword(email.trim());
      toast.success(
        'Reset Link Dispatched',
        `Password reset instructions have been sent to ${email.trim()}.`
      );
    } catch (err: unknown) {
      toast.error('Password Reset Error', formatAuthError(err));
    }
  };

  const handleTabChange = (signUpMode: boolean) => {
    setIsSignUp(signUpMode);
    navigate(signUpMode ? '/signup' : '/login', { replace: true, state: location.state });
  };

  const redirectPath = (location.state as { from?: { pathname: string } })?.from?.pathname;
  const getAuthContextMessage = (): string | null => {
    if (!redirectPath || redirectPath === '/') return null;
    if (redirectPath.startsWith('/analyze')) {
      return 'Sign in or create a free account to upload your resume and run personalized AI ATS analysis.';
    }
    if (redirectPath.startsWith('/job-match')) {
      return 'Sign in or create an account to match your saved resumes against target job descriptions.';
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
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-8 bg-slate-50/50">
      {/* Brand Header */}
      <div className="mb-6 text-center">
        <Logo size="xl" href="/" />
      </div>

      {/* Main Authentication Card */}
      <div className="w-full max-w-[440px] bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 sm:p-8 space-y-6">
        {/* Top Switcher Tabs */}
        <div className="bg-[#eef3ff] p-1 rounded-xl flex items-center text-sm font-semibold">
          <button
            type="button"
            id="switch-to-signin-tab"
            onClick={() => handleTabChange(false)}
            className={`flex-1 py-2 text-center rounded-lg transition-all cursor-pointer ${
              !isSignUp
                ? 'bg-white text-[#3e3ce8] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            id="switch-to-signup-tab"
            onClick={() => handleTabChange(true)}
            className={`flex-1 py-2 text-center rounded-lg transition-all cursor-pointer ${
              isSignUp
                ? 'bg-white text-[#3e3ce8] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Contextual Redirect Prompt */}
        {authContextMessage && (
          <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/80 p-3 flex items-start gap-2.5 text-xs text-slate-700">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="leading-relaxed">{authContextMessage}</p>
              <Link
                to="/demo"
                className="inline-block font-semibold text-[#3e3ce8] hover:underline"
              >
                Or explore the interactive demo without signing in →
              </Link>
            </div>
          </div>
        )}

        {/* Heading & Subtitle */}
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {isSignUp ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-normal">
            {isSignUp
              ? 'Sign up to start optimizing your resume with ResumeAI.'
              : 'Sign in to continue to your ResumeAI dashboard.'}
          </p>
        </div>

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {isSignUp && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-bold text-slate-800 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3e3ce8] focus:border-transparent transition-all"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-bold text-slate-800 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3e3ce8] focus:border-transparent transition-all"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-bold text-slate-800 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                placeholder={isSignUp ? 'Create a password (min 6 characters)' : 'Enter your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-10 py-3 bg-white border border-slate-200 rounded-xl text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3e3ce8] focus:border-transparent transition-all"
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
              <label htmlFor="auth-confirm-password" className="block text-xs font-bold text-slate-800 mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-3 bg-white border border-slate-200 rounded-xl text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3e3ce8] focus:border-transparent transition-all"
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
                  className="w-4 h-4 rounded border-slate-300 text-[#3e3ce8] focus:ring-[#3e3ce8] cursor-pointer"
                />
                <span>Remember me</span>
              </label>
              <button
                type="button"
                onClick={handleForgotPassword}
                className="font-semibold text-[#3e3ce8] hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
          )}

          {/* Primary Submit Button */}
          <div className="pt-2">
            <button
              id="auth-submit-btn"
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="w-full py-3 px-4 bg-[#3e3ce8] hover:bg-[#3432d0] text-white font-semibold rounded-xl text-sm shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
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
        <div className="relative my-4 text-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200" />
          </div>
          <span className="relative px-3 bg-white text-xs font-semibold text-slate-400 uppercase tracking-wider">
            OR
          </span>
        </div>

        {/* Google Sign In Button */}
        <button
          id="google-signin-btn"
          type="button"
          onClick={handleGoogleAuth}
          disabled={isLoading || isGoogleLoading}
          className="w-full py-3 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold rounded-xl text-sm transition-all flex items-center justify-center gap-2.5 shadow-2xs cursor-pointer hover:border-slate-300 disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {isGoogleLoading ? (
            <>
              <div className="w-4 h-4 border-2 border-slate-300 border-t-[#3e3ce8] rounded-full animate-spin" />
              <span>Connecting to Google...</span>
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
        <div className="pt-2 text-center">
          <p className="text-xs text-slate-600">
            {isSignUp ? (
              <>
                Already have an account?{' '}
                <button
                  id="switch-to-signin-link"
                  type="button"
                  onClick={() => handleTabChange(false)}
                  className="font-semibold text-[#3e3ce8] hover:underline cursor-pointer"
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
                  className="font-semibold text-[#3e3ce8] hover:underline cursor-pointer"
                >
                  Create account
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
