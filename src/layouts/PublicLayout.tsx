import React, { useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { Menu, X, Sun, Moon } from 'lucide-react';
import { Logo } from '../components/common/Logo';
import { Footer } from '../components/common/Footer';
import { Button } from '../components/ui/Button';
import { PUBLIC_NAV_LINKS } from '../data/navigation';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const PublicLayout: React.FC = () => {
  const location = useLocation();
  const { isAuthenticated, loading, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isAuthPage = location.pathname === '/auth' || location.pathname === '/login' || location.pathname === '/signup';
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handlePublicSignOut = async () => {
    setIsSigningOut(true);
    try {
      await Promise.all([
        signOut(),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    } finally {
      setIsSigningOut(false);
    }
  };

  const resolveLinkHref = (href: string, authenticatedHref?: string) => {
    return isAuthenticated && authenticatedHref ? authenticatedHref : href;
  };

  const handleNavClick = (targetHref: string, closeMobile: boolean = false) => {
    if (closeMobile) {
      setIsMobileMenuOpen(false);
    }

    if (targetHref.startsWith('/#') && location.pathname === '/') {
      const targetId = targetHref.slice(2);
      const element = document.getElementById(targetId);
      if (element && typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else if (!targetHref.includes('#') && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Public Top Navbar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Logo size="lg" />

          {/* Nav links (hidden on auth page) */}
          {!isAuthPage && (
            <nav className="hidden md:flex items-center gap-6 lg:gap-8 text-sm font-medium text-slate-600">
              {PUBLIC_NAV_LINKS.map((link) => {
                const targetHref = resolveLinkHref(link.href, link.authenticatedHref);
                return (
                  <Link
                    key={link.name}
                    to={targetHref}
                    onClick={() => handleNavClick(targetHref)}
                    className="hover:text-slate-900 transition-colors"
                  >
                    {link.name}
                  </Link>
                );
              })}
            </nav>
          )}

          {/* Action buttons & Mobile Hamburger */}
          <div className="flex items-center gap-2 sm:gap-3">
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
            {loading && !isAuthenticated ? (
              <div
                className="h-8 w-28 rounded-xl bg-slate-200/70 animate-pulse"
                aria-hidden="true"
              />
            ) : isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => void handlePublicSignOut()}
                  disabled={isSigningOut}
                  className="hidden sm:inline-flex items-center justify-center font-medium rounded-lg transition-colors duration-150 text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs px-3 py-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isSigningOut ? 'Signing out...' : 'Sign Out'}
                </button>
                <Link to="/dashboard" className="inline-block">
                  <Button variant="primary" size="sm">
                    Go to App
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Link to="/login" className="inline-block">
                  <Button variant="ghost" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link to="/demo" className="hidden sm:inline-block">
                  <Button variant="primary" size="sm">
                    Explore Demo
                  </Button>
                </Link>
              </>
            )}

            {/* Mobile Menu Toggle Button */}
            {!isAuthPage && (
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                className="md:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
                aria-label={isMobileMenuOpen ? 'Close mobile menu' : 'Open mobile menu'}
              >
                {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Navigation Dropdown */}
        {!isAuthPage && isMobileMenuOpen && (
          <div className="md:hidden bg-white/98 border-b border-slate-200/90 shadow-lg px-4 pt-3 pb-5 space-y-3 animate-in fade-in slide-in-from-top-2 duration-150">
            <nav className="flex flex-col space-y-2 text-sm font-semibold text-slate-700">
              {PUBLIC_NAV_LINKS.map((link) => {
                const targetHref = resolveLinkHref(link.href, link.authenticatedHref);
                return (
                  <Link
                    key={link.name}
                    to={targetHref}
                    onClick={() => handleNavClick(targetHref, true)}
                    className="px-3 py-2 rounded-xl hover:bg-slate-100/80 transition-colors"
                  >
                    {link.name}
                  </Link>
                );
              })}
            </nav>

            <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
              {isAuthenticated ? (
                <>
                  <Link to="/dashboard" onClick={() => setIsMobileMenuOpen(false)}>
                    <Button variant="primary" size="sm" className="w-full justify-center">
                      Go to App
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-center"
                    disabled={isSigningOut}
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      void handlePublicSignOut();
                    }}
                  >
                    {isSigningOut ? 'Signing out...' : 'Sign Out'}
                  </Button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setIsMobileMenuOpen(false)}>
                    <Button variant="outline" size="sm" className="w-full justify-center">
                      Sign In
                    </Button>
                  </Link>
                  <Link to="/demo" onClick={() => setIsMobileMenuOpen(false)}>
                    <Button variant="primary" size="sm" className="w-full justify-center">
                      Explore Demo
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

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

      {/* Main Content */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Footer */}
      <Footer />
    </div>
  );
};

export default PublicLayout;
