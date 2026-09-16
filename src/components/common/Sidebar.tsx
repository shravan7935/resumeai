import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  FileSearch,
  Briefcase,
  History,
  FileCode,
  Sparkles,
  Settings,
  HelpCircle,
  LogOut,
  ChevronRight,
  ChevronLeft,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/utils';

export interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isMobileOpen = false,
  onCloseMobile,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const location = useLocation();
  const { currentUser, userProfile, getUserInitials } = useAuth();

  const displayName = userProfile?.displayName || userProfile?.name || currentUser?.displayName || 'User';
  const photoURL = userProfile?.photoURL || currentUser?.photoURL || undefined;
  const role = userProfile?.targetRole || 'Candidate';
  const initials = getUserInitials();

  const getIcon = (name: string, isActive: boolean) => {
    const iconProps = {
      className: cn(
        'w-5 h-5 shrink-0 transition-colors',
        isActive ? 'text-indigo-600' : 'text-slate-500 group-hover:text-slate-800'
      ),
    };

    switch (name) {
      case 'LayoutDashboard':
        return <LayoutDashboard {...iconProps} />;
      case 'FileSearch':
        return <FileSearch {...iconProps} />;
      case 'Briefcase':
        return <Briefcase {...iconProps} />;
      case 'History':
        return <History {...iconProps} />;
      case 'FileCode':
        return <FileCode {...iconProps} />;
      case 'Sparkles':
        return <Sparkles {...iconProps} />;
      case 'Settings':
        return <Settings {...iconProps} />;
      case 'HelpCircle':
      default:
        return <HelpCircle {...iconProps} />;
    }
  };

  const navItemClass = (isActive: boolean) =>
    cn(
      'group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 relative select-none',
      isActive
        ? 'bg-indigo-50/80 text-indigo-700 font-semibold shadow-2xs'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70',
      isCollapsed && 'justify-center px-2'
    );

  const sidebarContent = (
    <aside
      className={cn(
        'flex flex-col h-full bg-white border-r border-slate-200/80 select-none transition-all duration-300',
        isCollapsed ? 'w-20' : 'w-64'
      )}
    >
      {/* Sidebar Header with Exact Reusable Logo */}
      <div className="h-16 flex items-center justify-between px-5 border-b border-slate-100 shrink-0">
        {!isCollapsed ? (
          <div className="flex items-center justify-between w-full">
            <Logo href="/dashboard" size="lg" />
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="lg:hidden p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        ) : (
          <div className="mx-auto">
            <Logo href="/dashboard" size="sm" />
          </div>
        )}
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Main Group */}
        <div className="space-y-1">
          <NavLink
            to="/dashboard"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Dashboard' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('LayoutDashboard', isActive)}
                {!isCollapsed && <span>Dashboard</span>}
              </>
            )}
          </NavLink>

          <NavLink
            to="/analyze"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              navItemClass(
                isActive ||
                  location.pathname.startsWith('/analyze') ||
                  location.pathname.startsWith('/analyzing') ||
                  location.pathname.startsWith('/results')
              )
            }
            title={isCollapsed ? 'Resume Analyzer' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon(
                  'FileSearch',
                  isActive ||
                    location.pathname.startsWith('/analyze') ||
                    location.pathname.startsWith('/analyzing') ||
                    location.pathname.startsWith('/results')
                )}
                {!isCollapsed && <span>Resume Analyzer</span>}
              </>
            )}
          </NavLink>

          <NavLink
            to="/job-match"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Job Match' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('Briefcase', isActive)}
                {!isCollapsed && <span>Job Match</span>}
              </>
            )}
          </NavLink>

          <NavLink
            to="/history"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Analysis History' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('History', isActive)}
                {!isCollapsed && <span>Analysis History</span>}
              </>
            )}
          </NavLink>
        </div>

        {/* Divider */}
        <div className="h-px bg-slate-100 mx-2" />

        {/* Tools & Recommendations Group */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Tools
            </div>
          )}

          <NavLink
            to="/builder"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Resume Builder' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('FileCode', isActive)}
                {!isCollapsed && (
                  <div className="flex items-center justify-between w-full">
                    <span>Resume Builder</span>
                    <Badge variant="purple" size="sm">
                      Beta
                    </Badge>
                  </div>
                )}
              </>
            )}
          </NavLink>

          <NavLink
            to="/recommendations"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'AI Recommendations' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('Sparkles', isActive)}
                {!isCollapsed && <span>AI Recommendations</span>}
              </>
            )}
          </NavLink>
        </div>

        {/* Divider */}
        <div className="h-px bg-slate-100 mx-2" />

        {/* Settings & Support Group */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Preferences
            </div>
          )}

          <NavLink
            to="/settings"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Settings' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('Settings', isActive)}
                {!isCollapsed && <span>Settings</span>}
              </>
            )}
          </NavLink>

          <NavLink
            to="/help"
            onClick={onCloseMobile}
            className={({ isActive }) => navItemClass(isActive)}
            title={isCollapsed ? 'Help & Support' : undefined}
          >
            {({ isActive }) => (
              <>
                {getIcon('HelpCircle', isActive)}
                {!isCollapsed && <span>Help & Support</span>}
              </>
            )}
          </NavLink>
        </div>
      </div>

      {/* Collapse Toggle Button for Tablet/Desktop */}
      {onToggleCollapse && (
        <div className="hidden lg:flex items-center justify-center p-2 border-t border-slate-100 bg-slate-50/50">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="w-full flex items-center justify-center gap-2 py-1.5 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* User Profile Section at bottom */}
      <div className="p-3 border-t border-slate-100 bg-slate-50/50 shrink-0">
        <div
          className={cn(
            'flex items-center rounded-xl p-2 transition-colors hover:bg-slate-100/80 group',
            isCollapsed ? 'justify-center' : 'gap-3'
          )}
        >
          <Avatar
            initials={initials}
            src={photoURL}
            size="md"
            status="online"
          />
          {!isCollapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate leading-tight">
                {displayName}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[11px] font-medium text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-100/80">
                  {role}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop & Tablet Sidebar */}
      <div className="hidden md:flex shrink-0 h-screen sticky top-0 z-30">
        {sidebarContent}
      </div>

      {/* Mobile Drawer Overlay */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity"
            aria-hidden="true"
          />

          {/* Drawer Panel */}
          <div className="relative flex-1 flex flex-col max-w-xs w-full bg-white z-10 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
