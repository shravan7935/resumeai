import React from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  FileCode,
  Sparkles,
  HelpCircle,
  ArrowRight,
  UploadCloud,
  CheckCircle2,
  FileText,
  MessageSquare,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';

export const PlaceholderPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const getPageDetails = () => {
    switch (location.pathname) {
      case '/builder':
        return {
          title: 'Resume Builder',
          desc: 'Create an ATS-optimized single column resume from scratch using our standardized templates.',
          icon: <FileCode className="w-8 h-8 text-purple-600" />,
          badgeText: 'Coming in v2.0',
          badgeVariant: 'purple' as const,
          actionText: 'Scan Existing Resume Instead',
          actionHref: '/analyze',
          features: [
            'Standardized single-column ATS compliant typography',
            'Live action verb and metric suggestion widgets',
            'One-click PDF / LaTeX export presets',
          ],
        };
      case '/recommendations':
        return {
          title: 'AI Recommendations',
          desc: 'Personalized career suggestions, skill gap roadmaps, and bullet point rewrites based on your scan results.',
          icon: <Sparkles className="w-8 h-8 text-indigo-600" />,
          badgeText: 'Interactive Guidance',
          badgeVariant: 'primary' as const,
          actionText: 'Run Resume Analysis',
          actionHref: '/analyze',
          features: [
            'Action verb strength scoring per bullet point',
            'Technical keyword density recommendations',
            'Industry standard certifications roadmap',
          ],
        };
      case '/help':
      default:
        return {
          title: 'Help & Documentation',
          desc: 'Learn how ResumeAI parses documents, calculates ATS grades, and protects your personal career data.',
          icon: <HelpCircle className="w-8 h-8 text-emerald-600" />,
          badgeText: 'Documentation & Support',
          badgeVariant: 'success' as const,
          actionText: 'Back to Dashboard',
          actionHref: '/dashboard',
          features: [
            'Understanding ATS parsing errors and font guidelines',
            'How keyword matching percentages are calculated',
            'Frequently asked questions and support contacts',
          ],
        };
    }
  };

  const details = getPageDetails();

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title={details.title}
        description={details.desc}
        badge={
          <Badge variant={details.badgeVariant} size="sm">
            {details.badgeText}
          </Badge>
        }
      />

      <Card className="p-8 text-center sm:text-left space-y-6">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 shrink-0">
            {details.icon}
          </div>
          <div className="space-y-2 flex-1">
            <h3 className="text-xl font-bold text-slate-900">{details.title}</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {details.desc}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
            Core Highlights
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {details.features.map((feat, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-700 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            Frontend foundation ready for AI engine connection.
          </span>
          <Link to={details.actionHref}>
            <Button rightIcon={<ArrowRight className="w-4 h-4" />}>
              {details.actionText}
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
};

export default PlaceholderPage;
