import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  FileSearch,
  Briefcase,
  History,
  FileCode,
  SlidersHorizontal,
  Compass,
  ClipboardList,
  BookOpen,
  FileCheck,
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
import { SIDEBAR_NAV_SECTIONS } from '../../data/navigation';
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
        isActive ? 'text-slate-900 dark:text-neutral-100' : 'text-slate-500 group-hover:text-slate-800'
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
      case 'SlidersHorizontal':
        return <SlidersHorizontal {...iconProps} />;
      case 'Compass':
        return <Compass {...iconProps} />;
      case 'ClipboardList':
        return <ClipboardList {...iconProps} />;
      case 'BookOpen':
        return <BookOpen {...iconProps} />;
      case 'FileCheck':
        return <FileCheck {...iconProps} />;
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
        ? 'bg-slate-100 text-slate-900 font-semibold border border-slate-200/80'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70 border border-transparent',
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
            <Logo href="/" size="lg" />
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
            <Logo href="/" size="sm" />
          </div>
        )}
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {SIDEBAR_NAV_SECTIONS.map((section, sectionIdx) => (
          <React.Fragment key={section.title || `section-${sectionIdx}`}>
            {sectionIdx > 0 && <div className="h-px bg-slate-100 mx-2" />}
            <div className="space-y-1">
              {section.title && !isCollapsed && (
                <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {section.title}
                </div>
              )}

              {section.items.map((item) => {
                const isPrefixMatch = Boolean(
                  item.activeMatchPrefixes?.some((prefix) =>
                    location.pathname.startsWith(prefix)
                  )
                );

                return (
                  <NavLink
                    key={item.href}
                    to={item.href}
                    onClick={onCloseMobile}
                    className={({ isActive }) =>
                      navItemClass(isActive || isPrefixMatch)
                    }
                    title={isCollapsed ? item.name : undefined}
                  >
                    {({ isActive }) => (
                      <>
                        {getIcon(item.iconName, isActive || isPrefixMatch)}
                        {!isCollapsed &&
                          (item.badge ? (
                            <div className="flex items-center justify-between w-full">
                              <span>{item.name}</span>
                              <Badge variant="purple" size="sm">
                                {item.badge}
                              </Badge>
                            </div>
                          ) : (
                            <span>{item.name}</span>
                          ))}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </React.Fragment>
        ))}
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
              <div className="flex items-center gap-1.5 mt-1">
                <span className="inline-flex items-center text-[11px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded-md border border-slate-200/80 leading-none">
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
