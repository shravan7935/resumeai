import React from 'react';
import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import { useAuth } from '../../context/AuthContext';

export const Footer: React.FC = () => {
  const { isAuthenticated } = useAuth();
  return (
    <footer className="bg-white border-t border-slate-200/80 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-4">
            <Logo size="lg" />
            <p className="text-sm text-slate-500 max-w-sm leading-relaxed">
              Next-generation AI resume scoring, ATS compliance diagnostics, and personalized job matching architecture.
            </p>
            <p className="text-xs text-slate-400">
              © {new Date().getFullYear()} ResumeAI. All rights reserved.
            </p>
          </div>

          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">
              Platform
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link
                  to={isAuthenticated ? '/analyze' : '/demo/analysis'}
                  className="text-slate-600 hover:text-indigo-600 transition-colors"
                >
                  Resume Analyzer
                </Link>
              </li>
              <li>
                <Link
                  to={isAuthenticated ? '/job-match' : '/demo/job-match'}
                  className="text-slate-600 hover:text-indigo-600 transition-colors"
                >
                  Job Match Engine
                </Link>
              </li>
              <li>
                <Link
                  to={isAuthenticated ? '/dashboard' : '/demo'}
                  className="text-slate-600 hover:text-indigo-600 transition-colors"
                >
                  {isAuthenticated ? 'Candidate Dashboard' : 'Demo Dashboard'}
                </Link>
              </li>
              <li>
                <Link to="/history" className="text-slate-600 hover:text-indigo-600 transition-colors">
                  Audit History
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">
              Account
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/login" className="text-slate-600 hover:text-indigo-600 transition-colors">
                  Sign In / Register
                </Link>
              </li>
              <li>
                <Link to="/settings" className="text-slate-600 hover:text-indigo-600 transition-colors">
                  Settings & Profile
                </Link>
              </li>
              <li>
                <Link to="/help" className="text-slate-600 hover:text-indigo-600 transition-colors">
                  Help & Documentation
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
