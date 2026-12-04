import { NavSection } from '../types';

export interface PublicNavLink {
  name: string;
  href: string;
  authenticatedHref?: string;
}

export const SIDEBAR_NAV_SECTIONS: NavSection[] = [
  {
    items: [
      {
        name: 'Dashboard',
        href: '/dashboard',
        iconName: 'LayoutDashboard',
      },
      {
        name: 'Resume Analyzer',
        href: '/analyze',
        iconName: 'FileSearch',
        activeMatchPrefixes: ['/analyze', '/analyzing', '/results'],
      },
      {
        name: 'Job Match',
        href: '/job-match',
        iconName: 'Briefcase',
        activeMatchPrefixes: ['/job-match'],
      },
      {
        name: 'Analysis History',
        href: '/history',
        iconName: 'History',
        activeMatchPrefixes: ['/history', '/compare'],
      },
    ],
  },
  {
    title: 'Tools',
    items: [
      {
        name: 'Resume Builder',
        href: '/builder',
        iconName: 'FileCode',
        badge: 'Beta',
      },
      {
        name: 'AI Recommendations',
        href: '/recommendations',
        iconName: 'Sparkles',
      },
      {
        name: 'Skill Gap & Roadmap',
        href: '/skill-gap',
        iconName: 'Compass',
        activeMatchPrefixes: ['/skill-gap'],
      },
      {
        name: 'Application Tracker',
        href: '/applications',
        iconName: 'ClipboardList',
        activeMatchPrefixes: ['/applications', '/tracker'],
      },
    ],
  },
  {
    title: 'Preferences',
    items: [
      {
        name: 'Settings',
        href: '/settings',
        iconName: 'Settings',
      },
      {
        name: 'Help & Support',
        href: '/help',
        iconName: 'HelpCircle',
      },
    ],
  },
];

export const PUBLIC_NAV_LINKS: PublicNavLink[] = [
  { name: 'Features', href: '/#features' },
  { name: 'How It Works', href: '/#how-it-works' },
  { name: 'Resume Analyzer', href: '/demo/analysis', authenticatedHref: '/analyze' },
  { name: 'Job Match', href: '/demo/job-match', authenticatedHref: '/job-match' },
  { name: 'Knowledge Hub', href: '/help' },
];
