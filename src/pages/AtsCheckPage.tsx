import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Info } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui/Card';
import { AtsParsingTester } from '../components/help/AtsParsingTester';

export const AtsCheckPage: React.FC = () => {
  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <PageHeader
        title="ATS Text Preview"
        description="See how company hiring software reads your resume text before you submit an application."
      />

      {/* Plain-English Explanation Card */}
      <Card className="p-4 sm:p-5 bg-slate-50/70 border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-sky-50 text-sky-600 border border-sky-200/70 shrink-0 mt-0.5">
              <Info className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                What does ATS Text Preview do?
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
                Most companies use software (an Applicant Tracking System, or ATS) to read your resume before a person reviews it. Fancy layouts, multi-column tables, or text inside graphics can hide your phone number, skills, or experience. Paste your resume text below to preview what the software sees—everything runs privately in your browser.
              </p>
            </div>
          </div>
          <Link
            to="/guides"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline shrink-0 self-start sm:self-center"
          >
            <span>Formatting Guide</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </Card>

      <AtsParsingTester />
    </div>
  );
};

export default AtsCheckPage;
