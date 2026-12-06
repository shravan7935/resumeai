import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu,
  Bell,
  Search,
  HelpCircle,
  LogOut,
  User,
  Settings,
  Sun,
  Moon,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Avatar } from '../ui/Avatar';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../hooks/useToast';
import { getUserAnalyses } from '../../services/analysisService';
import { Analysis } from '../../types';

export interface HeaderProps {
  onOpenMobileMenu?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenMobileMenu }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { currentUser, userProfile, getUserInitials, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [latestAnalysis, setLatestAnalysis] = useState<Analysis | null>(null);
  const [hasUnread, setHasUnread] = useState(false);

  const notificationsRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Close menus on outside click or Escape key
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setShowNotifications(false);
      }
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target as Node)
      ) {
        setShowUserMenu(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setShowNotifications(false);
        setShowUserMenu(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const displayName = userProfile?.displayName || userProfile?.name || currentUser?.displayName || 'User';
  const email = userProfile?.email || currentUser?.email || '';
  const photoURL = userProfile?.photoURL || currentUser?.photoURL || undefined;
  const initials = getUserInitials();
  const lastNotifCheckRef = React.useRef<{ uid: string | null; time: number }>({
    uid: null,
    time: 0,
  });

  useEffect(() => {
    let isMounted = true;
    async function loadNotifications() {
      if (!currentUser) {
        setLatestAnalysis(null);
        setHasUnread(false);
        lastNotifCheckRef.current = { uid: null, time: 0 };
        return;
      }

      const now = Date.now();
      const isNewUser = lastNotifCheckRef.current.uid !== currentUser.uid;
      const isRecentScan = location.pathname.startsWith('/results');
      const isFresh = now - lastNotifCheckRef.current.time < 30000;

      // Skip redundant fetching if checked within last 30s and not completing a scan
      if (!isNewUser && !isRecentScan && isFresh) {
        return;
      }

      try {
        const analyses = await getUserAnalyses(1);
        if (!isMounted) return;
        lastNotifCheckRef.current = { uid: currentUser.uid, time: now };

        if (analyses.length > 0) {
          const latest = analyses[0];
          setLatestAnalysis(latest);
          const readIds: string[] = JSON.parse(
            localStorage.getItem(`read_notifs_${currentUser.uid}`) || '[]'
          );
          setHasUnread(!readIds.includes(latest.id));
        } else {
          setLatestAnalysis(null);
          setHasUnread(false);
        }
      } catch (err) {
        console.warn('Could not load user notifications:', err);
      }
    }
    loadNotifications();
    return () => {
      isMounted = false;
    };
  }, [currentUser, location.pathname]);

  const handleMarkAllRead = () => {
    setShowNotifications(false);
    if (currentUser && latestAnalysis) {
      const readIds: string[] = JSON.parse(
        localStorage.getItem(`read_notifs_${currentUser.uid}`) || '[]'
      );
      if (!readIds.includes(latestAnalysis.id)) {
        readIds.push(latestAnalysis.id);
        localStorage.setItem(`read_notifs_${currentUser.uid}`, JSON.stringify(readIds));
      }
    }
    setHasUnread(false);
    toast.info('Notifications marked as read');
  };

  const handleSignOut = async () => {
    setShowUserMenu(false);
    setIsSigningOut(true);
    try {
      await Promise.all([
        signOut(),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
      toast.info('Signed out successfully');
      navigate('/login');
    } catch (err) {
      setIsSigningOut(false);
      toast.error('Sign Out Failed', 'Could not sign out. Please try again.');
    }
  };

  const getPageTitle = () => {
    const path = location.pathname;
    if (path === '/dashboard') return 'Dashboard';
    if (path.startsWith('/analyze')) return 'Resume Analyzer';
    if (path.startsWith('/analyzing')) return 'AI Processing';
    if (path.startsWith('/results')) return 'Analysis Results';
    if (path.startsWith('/job-match')) return 'Job Match Engine';
    if (path.startsWith('/history')) return 'Analysis History';
    if (path.startsWith('/compare')) return 'Compare Analyses';
    if (path.startsWith('/skill-gap')) return 'Skill Gap & Roadmap';
    if (path.startsWith('/applications') || path.startsWith('/tracker')) return 'Application Tracker';
    if (path.startsWith('/settings')) return 'Settings & Profile';
    if (path.startsWith('/guides')) return 'Resume Guides';
    if (path.startsWith('/ats-check')) return 'ATS Text Preview';
    if (path.startsWith('/recommendations')) return 'Recommendations';
    if (path.startsWith('/help')) return 'Help & Support';
    return 'Workspace';
  };

  return (
    <header className="h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200/80 sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between transition-all">
      {/* Left side: Mobile menu toggle + breadcrumbs */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="md:hidden p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
          aria-label="Open sidebar menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-800 tracking-tight hidden sm:inline">
            {getPageTitle()}
          </span>
          <span className="sm:hidden text-sm font-bold text-slate-900">
            {getPageTitle()}
          </span>
        </div>
      </div>

      {/* Right side: Theme Toggle, Notifications, Profile */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-lg border border-slate-200/80 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {/* Notifications Icon Button */}
        <div className="relative" ref={notificationsRef}>
          <button
            type="button"
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowUserMenu(false);
            }}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors relative"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {hasUnread && (
              <span
                className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-white dark:ring-[#0a0a0a]"
                aria-label="1 unread notification"
              >
                1
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-slate-200/80 p-4 z-40 animate-in fade-in zoom-in-95 duration-100">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Notifications
                </h4>
                <span className="text-[10px] text-indigo-600 font-semibold bg-indigo-50 px-1.5 py-0.5 rounded-full">
                  {hasUnread ? '1 New' : '0 New'}
                </span>
              </div>
              <div className="py-3 space-y-2.5">
                {latestAnalysis ? (
                  <div
                    onClick={() => {
                      setShowNotifications(false);
                      if (currentUser) {
                        const readIds: string[] = JSON.parse(
                          localStorage.getItem(`read_notifs_${currentUser.uid}`) || '[]'
                        );
                        if (!readIds.includes(latestAnalysis.id)) {
                          readIds.push(latestAnalysis.id);
                          localStorage.setItem(`read_notifs_${currentUser.uid}`, JSON.stringify(readIds));
                          setHasUnread(false);
                        }
                      }
                      navigate(`/results/${latestAnalysis.id}`);
                    }}
                    className="p-2.5 rounded-xl bg-indigo-50/50 hover:bg-indigo-50 transition-colors cursor-pointer border border-indigo-100/50"
                  >
                    <p className="text-xs font-semibold text-slate-900">
                      Latest Resume Analysis Completed
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Your resume {latestAnalysis.resumeFileName} scored {latestAnalysis.overallScore}/100 for {latestAnalysis.targetRole}.
                    </p>
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Click to review diagnostics
                    </span>
                  </div>
                ) : (
                  <div className="p-3 text-center space-y-1">
                    <p className="text-xs font-medium text-slate-600">No new notifications</p>
                    <p className="text-[11px] text-slate-400">
                      Completed resume analyses and alerts will appear here.
                    </p>
                  </div>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-full text-xs text-indigo-600"
                onClick={handleMarkAllRead}
              >
                Mark all as read
              </Button>
            </div>
          )}
        </div>

        {/* User Profile Menu */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => {
              setShowUserMenu(!showUserMenu);
              setShowNotifications(false);
            }}
            className="flex items-center gap-2 p-1 rounded-full hover:ring-2 hover:ring-indigo-100 transition-all focus:outline-none"
            aria-label="User profile menu"
          >
            <Avatar initials={initials} src={photoURL} size="sm" />
          </button>

          {/* User Menu Dropdown */}
          {showUserMenu && (
            <div className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-slate-200/80 p-2 z-40 animate-in fade-in zoom-in-95 duration-100">
              <div className="p-3 border-b border-slate-100 mb-1">
                <p className="text-xs font-bold text-slate-900 truncate">
                  {displayName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {email}
                </p>
              </div>

              <Link
                to="/settings"
                onClick={() => setShowUserMenu(false)}
                className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <User className="w-4 h-4 text-slate-400" />
                Profile Settings
              </Link>

              <Link
                to="/help"
                onClick={() => setShowUserMenu(false)}
                className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <HelpCircle className="w-4 h-4 text-slate-400" />
                Help & Documentation
              </Link>

              <div className="h-px bg-slate-100 my-1" />

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-rose-500" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Smooth Animated Sign Out Overlay */}
      {isSigningOut && (
        <div
          className="fixed inset-0 z-50 bg-white/80 dark:bg-black/80 backdrop-blur-xs flex items-center justify-center transition-opacity duration-200"
          role="status"
          aria-live="polite"
        >
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 flex items-center gap-3 shadow-lg">
            <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-900 dark:border-neutral-700 dark:border-t-white rounded-full animate-spin" />
            <span className="text-sm font-semibold text-slate-900">Signing out...</span>
          </div>
        </div>
      )}
    </header>
  );
};

export default Header;
