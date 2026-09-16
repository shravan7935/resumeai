import { NavSection } from '../types';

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
      },
      {
        name: 'Job Match',
        href: '/job-match',
        iconName: 'Briefcase',
      },
      {
        name: 'Analysis History',
        href: '/history',
        iconName: 'History',
      },
    ],
  },
  {
    title: 'Tools & Insights',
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
    ],
  },
  {
    title: 'Account',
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

export const PUBLIC_NAV_LINKS = [
  { name: 'Features', href: '/#features' },
  { name: 'How It Works', href: '/#how-it-works' },
  { name: 'ATS Checker', href: '/analyze' },
  { name: 'Pricing', href: '/#pricing' },
];
