import React, { createContext, useContext, useState, useEffect, ReactNode, useMemo, useCallback } from 'react';
import {
  auth,
  onAuthStateChanged,
  formatAuthError,
  FirebaseUser,
} from '../lib/firebase/auth';
import {
  signUpWithEmail,
  signInWithEmail,
  signInWithGoogle as authSignInWithGoogle,
  completeGoogleRedirectSignIn,
  signOutUser,
  getUserAuthProviders,
  changeUserPassword as authChangePassword,
  deleteUserAccount as authDeleteAccount,
  linkGoogleAccount,
  linkPasswordAccount,
  unlinkAuthProvider,
} from '../services/authService';
import {
  ensureUserProfile,
  getUserProfile,
  updateUserProfile as updateFirestoreProfile,
  updateNotificationPreferences as updateFirestoreNotifications,
} from '../services/userService';
import { UserProfileData, UserAuthProvidersInfo, DeleteAccountOptions } from '../types';

export interface AuthContextType {
  currentUser: FirebaseUser | null;
  userProfile: UserProfileData | null;
  isAuthenticated: boolean;
  loading: boolean;
  authProviders: UserAuthProvidersInfo;
  signUp: (name: string, email: string, pass: string) => Promise<void>;
  signIn: (email: string, pass: string, rememberMe?: boolean) => Promise<void>;
  signInWithGoogle: (redirectPath?: string) => Promise<{ redirected: boolean } | void>;
  signOut: () => Promise<void>;
  redirectAuthStatus?: 'idle' | 'redirecting' | 'completing';
  redirectAuthError?: string | null;
  redirectTargetPath?: string | null;
  clearRedirectAuthError?: () => void;
  linkGoogle: () => Promise<void>;
  linkPassword: (password: string) => Promise<void>;
  unlinkProvider: (providerId: 'google.com' | 'password') => Promise<void>;
  updateProfileData: (updates: Partial<UserProfileData>) => Promise<void>;
  updateNotificationSettings: (preferences: {
    matchAlerts?: boolean;
    emailAlerts?: boolean;
  }) => Promise<{ persistedToCloud: boolean }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  deleteAccount: (options?: DeleteAccountOptions) => Promise<void>;
  reloadUserProfile: () => Promise<void>;
  getUserInitials: () => string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [redirectAuthStatus, setRedirectAuthStatus] = useState<'idle' | 'redirecting' | 'completing'>('idle');
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);
  const [redirectTargetPath, setRedirectTargetPath] = useState<string | null>(null);

  const clearRedirectAuthError = useCallback(() => {
    setRedirectAuthError(null);
  }, []);

  // Subscribe to Firebase Auth state changes and process any pending Google OAuth redirect result
  useEffect(() => {
    let isMounted = true;
    let authInitialized = false;
    let redirectChecked = false;
    let redirectCompletedProfileUid: string | null = null;

    const finalizeInitialization = () => {
      if (isMounted && authInitialized && redirectChecked) {
        setLoading(false);
      }
    };

    const processStartupRedirect = async () => {
      setRedirectAuthStatus('completing');
      try {
        // Also warms up Firebase BrowserPopupRedirectResolver before user clicks Google Sign-In
        const outcome = await completeGoogleRedirectSignIn();
        if (!isMounted) return;
        if (outcome) {
          redirectCompletedProfileUid = outcome.user.uid;
          setCurrentUser(outcome.user);
          setUserProfile(outcome.profile);
          if (outcome.redirectPath) {
            setRedirectTargetPath(outcome.redirectPath);
          }
          setRedirectAuthError(null);
        }
      } catch (err) {
        console.error('Failed to complete Google redirect sign-in:', err);
        if (isMounted) {
          setRedirectAuthError(formatAuthError(err));
        }
      } finally {
        redirectChecked = true;
        if (isMounted) {
          setRedirectAuthStatus('idle');
          finalizeInitialization();
        }
      }
    };

    void processStartupRedirect();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!isMounted) return;

      setCurrentUser(user);

      if (user) {
        if (redirectCompletedProfileUid !== user.uid) {
          try {
            // Synchronize profile: ensure document exists and get canonical data
            const providerId = user.providerData?.[0]?.providerId || 'password';
            const profile = await ensureUserProfile(user.uid, {
              displayName: user.displayName || 'User',
              name: user.displayName || 'User',
              email: user.email || '',
              photoURL: user.photoURL || '',
              provider: providerId,
            });
            if (isMounted) {
              setUserProfile(profile);
            }
          } catch (err) {
            console.error('Failed to synchronize user profile:', err);
            if (isMounted) {
              setUserProfile(null);
            }
          }
        }
      } else {
        if (isMounted) {
          setUserProfile(null);
        }
      }

      authInitialized = true;
      finalizeInitialization();
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const reloadUserProfile = useCallback(async () => {
    if (currentUser) {
      try {
        const profile = await getUserProfile(currentUser.uid);
        setUserProfile(profile);
      } catch (err) {
        console.error('Error reloading profile:', err);
      }
    }
  }, [currentUser]);

  const signUp = useCallback(async (name: string, email: string, pass: string) => {
    const { user, profile } = await signUpWithEmail(name, email, pass);
    setCurrentUser(user);
    setUserProfile(profile);
  }, []);

  const signIn = useCallback(async (email: string, pass: string, rememberMe: boolean = true) => {
    const { user, profile } = await signInWithEmail(email, pass, rememberMe);
    setCurrentUser(user);
    setUserProfile(profile);
  }, []);

  const signInWithGoogleHandler = useCallback(async (redirectPath?: string) => {
    setRedirectAuthError(null);
    const outcome = await authSignInWithGoogle({ redirectPath });
    if (outcome.redirected) {
      setRedirectAuthStatus('redirecting');
      return { redirected: true };
    }
    if (outcome.user) {
      setCurrentUser(outcome.user);
      setUserProfile(outcome.profile);
    }
    setRedirectAuthStatus('idle');
    return { redirected: false };
  }, []);

  const signOutHandler = useCallback(async () => {
    await signOutUser();
    try {
      window.sessionStorage.removeItem('resumeai_dashboard_session_choice');
    } catch {
      // Ignore storage errors
    }
    setCurrentUser(null);
    setUserProfile(null);
    setRedirectTargetPath(null);
    setRedirectAuthError(null);
  }, []);

  const updateProfileData = useCallback(
    async (updates: Partial<UserProfileData>) => {
      if (!currentUser) throw new Error('No user is currently authenticated.');
      await updateFirestoreProfile(updates);
      setUserProfile((prev) => (prev ? { ...prev, ...updates } : null));
    },
    [currentUser]
  );

  const updateNotificationSettings = useCallback(
    async (preferences: { matchAlerts?: boolean; emailAlerts?: boolean }) => {
      const result = await updateFirestoreNotifications(preferences);
      setUserProfile((prev) => (prev ? { ...prev, ...preferences } : null));
      return result;
    },
    []
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await authChangePassword(currentPassword, newPassword);
    },
    []
  );

  const deleteAccount = useCallback(
    async (options?: DeleteAccountOptions) => {
      await authDeleteAccount(options);
      setCurrentUser(null);
      setUserProfile(null);
    },
    []
  );

  const linkGoogle = useCallback(async () => {
    const { user, profile } = await linkGoogleAccount();
    setCurrentUser(user);
    setUserProfile(profile);
  }, []);

  const linkPassword = useCallback(async (password: string) => {
    const { user, profile } = await linkPasswordAccount(password);
    setCurrentUser(user);
    setUserProfile(profile);
  }, []);

  const unlinkProvider = useCallback(async (providerId: 'google.com' | 'password') => {
    const { user, profile } = await unlinkAuthProvider(providerId);
    setCurrentUser(user);
    setUserProfile(profile);
  }, []);

  const authProviders = useMemo(() => getUserAuthProviders(), [currentUser]);

  const getUserInitials = useCallback((): string => {
    const name = userProfile?.displayName || currentUser?.displayName || currentUser?.email || 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  }, [userProfile, currentUser]);

  const value = useMemo(
    () => ({
      currentUser,
      userProfile,
      isAuthenticated: Boolean(currentUser),
      loading,
      authProviders,
      signUp,
      signIn,
      signInWithGoogle: signInWithGoogleHandler,
      signOut: signOutHandler,
      redirectAuthStatus,
      redirectAuthError,
      redirectTargetPath,
      clearRedirectAuthError,
      linkGoogle,
      linkPassword,
      unlinkProvider,
      updateProfileData,
      updateNotificationSettings,
      changePassword,
      deleteAccount,
      reloadUserProfile,
      getUserInitials,
    }),
    [
      currentUser,
      userProfile,
      loading,
      authProviders,
      signUp,
      signIn,
      signInWithGoogleHandler,
      signOutHandler,
      redirectAuthStatus,
      redirectAuthError,
      redirectTargetPath,
      clearRedirectAuthError,
      linkGoogle,
      linkPassword,
      unlinkProvider,
      updateProfileData,
      updateNotificationSettings,
      changePassword,
      deleteAccount,
      reloadUserProfile,
      getUserInitials,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
