import React, { useState, useMemo } from 'react';
import {
  FileText,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Phone,
  Linkedin,
  Github,
  MapPin,
  User,
  Copy,
  Check,
  Trash2,
  Info,
  HelpCircle,
  Eye,
  RefreshCw,
  Layers,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { parseResumeText, STANDARD_SECTION_CATEGORIES } from '../../services/atsParser';
import { SAMPLE_RESUME_TEXT } from '../../data/helpContent';

export const AtsParsingTester: React.FC = () => {
  const [inputText, setInputText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  // Client-side deterministic parse
  const parseResult = useMemo(() => {
    return parseResumeText(inputText);
  }, [inputText]);

  const handleLoadSample = () => {
    setInputText(SAMPLE_RESUME_TEXT);
  };

  const handleClear = () => {
    setInputText('');
  };

  const handleCopyNormalized = async () => {
    if (!parseResult.normalizedText) return;
    try {
      await navigator.clipboard.writeText(parseResult.normalizedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const hasContent = inputText.trim().length > 0;

  return (
    <div className="space-y-6">
      {/* Educational Banner & Privacy Assurance */}
      <div className="bg-indigo-50/70 border border-indigo-200/70 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-indigo-600 text-white rounded-xl shrink-0 mt-0.5 shadow-2xs">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-bold text-slate-900">
                100% Client-Side Educational Sandbox
              </h4>
              <Badge variant="success" size="sm" className="font-semibold">
                Private & Secure
              </Badge>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              See how your resume looks after basic text extraction. All processing occurs locally in your browser: text is never sent to Gemini, never written to a database, and never logged.
            </p>
          </div>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoadSample}
            leftIcon={<Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
          >
            Try an Example
          </Button>
          {hasContent && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClear}
              leftIcon={<Trash2 className="w-3.5 h-3.5 text-slate-500" />}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Input Section */}
      <Card className="border-slate-200/80 shadow-xs">
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="ats-tester-input"
              className="text-xs font-bold text-slate-700 uppercase tracking-wider block"
            >
              Paste Resume Text
            </label>
            <span className="text-xs text-slate-400 font-mono">
              {inputText.length > 0 ? `${inputText.length} characters` : 'Empty'}
            </span>
          </div>

          <div className="relative">
            <textarea
              id="ats-tester-input"
              rows={9}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Paste your raw resume text here to test client-side extraction, contact info identification, and section recognition..."
              className="block w-full rounded-xl border border-slate-200 bg-white p-3.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 font-mono leading-relaxed resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-400" />
              Tip: Copy text directly from your PDF or Word resume using Ctrl+A / Cmd+A and paste here.
            </span>
            {hasContent && (
              <span className="font-semibold text-slate-700">
                {parseResult.lineCount} lines • {parseResult.wordCount} words
              </span>
            )}
          </div>
        </div>
      </Card>

      {/* Parsing Results Area */}
      {!hasContent ? (
        /* Empty State */
        <Card className="p-10 text-center space-y-4 border-dashed border-2 border-slate-200 bg-slate-50/40">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-2xs">
            <Layers className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h4 className="text-base font-bold text-slate-900">
              ATS Parsing Preview Awaiting Input
            </h4>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Paste your resume text above or click &ldquo;Try an Example&rdquo; to see automated detection of candidate contact details, section headings, and linear text extraction.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoadSample}
            leftIcon={<Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
          >
            Load Sample Fictional Resume
          </Button>
        </Card>
      ) : (
        /* Active Results Grid */
        <div className="space-y-6">
          {/* Metadata Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {/* Card 1: Detected Contact Information */}
            <Card className="border-slate-200/80 shadow-xs">
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
                      <User className="w-4 h-4" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Detected Contact Information
                    </h4>
                  </div>
                  <Badge variant="primary" size="sm">
                    Deterministic Heuristics
                  </Badge>
                </div>

                <div className="space-y-2.5 pt-1">
                  {/* Name */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Candidate Name
                    </span>
                    <span className="font-semibold text-slate-900">
                      {parseResult.contactInfo.name || (
                        <span className="text-slate-400 italic">Not clearly identified</span>
                      )}
                    </span>
                  </div>

                  {/* Email */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      Email Address
                    </span>
                    <span className="font-mono text-slate-900 font-medium">
                      {parseResult.contactInfo.email || (
                        <span className="text-amber-600 font-sans italic">Missing or unparsed</span>
                      )}
                    </span>
                  </div>

                  {/* Phone */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      Telephone
                    </span>
                    <span className="font-mono text-slate-900 font-medium">
                      {parseResult.contactInfo.phone || (
                        <span className="text-slate-400 italic">Not detected</span>
                      )}
                    </span>
                  </div>

                  {/* Location */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      Location
                    </span>
                    <span className="font-medium text-slate-900">
                      {parseResult.contactInfo.location || (
                        <span className="text-slate-400 italic">Not detected</span>
                      )}
                    </span>
                  </div>

                  {/* LinkedIn */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <Linkedin className="w-3.5 h-3.5 text-indigo-600" />
                      LinkedIn
                    </span>
                    <span className="font-mono text-slate-800 text-[11px] truncate max-w-[200px]">
                      {parseResult.contactInfo.linkedin || (
                        <span className="text-slate-400 italic">Not detected</span>
                      )}
                    </span>
                  </div>

                  {/* GitHub */}
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="flex items-center gap-2 text-slate-600 font-medium">
                      <Github className="w-3.5 h-3.5 text-slate-700" />
                      GitHub / Portfolio
                    </span>
                    <span className="font-mono text-slate-800 text-[11px] truncate max-w-[200px]">
                      {parseResult.contactInfo.github || (
                        <span className="text-slate-400 italic">Not detected</span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Card 2: Detected Sections */}
            <Card className="border-slate-200/80 shadow-xs">
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Detected Standard Sections
                    </h4>
                  </div>
                  <span className="text-xs font-semibold text-slate-500">
                    {parseResult.detectedSections.length} identified
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  {STANDARD_SECTION_CATEGORIES.map((category) => {
                    const isFound = parseResult.standardSectionsFound.includes(category);
                    const matched = parseResult.detectedSections.find(
                      (s) => s.standardCategory === category
                    );

                    return (
                      <div
                        key={category}
                        className={`p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 text-xs ${
                          isFound
                            ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950 font-medium'
                            : 'bg-slate-50/70 border-slate-100 text-slate-400'
                        }`}
                      >
                        <span className="font-semibold">{category}</span>
                        {isFound ? (
                          <div className="flex items-center gap-1 text-emerald-700">
                            <span className="text-[10px] font-mono">Line {matched?.lineIndex}</span>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">Missing</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Additional non-core detected sections */}
                {parseResult.detectedSections.filter(
                  (s) => !STANDARD_SECTION_CATEGORIES.includes(s.standardCategory as any)
                ).length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                      Additional Detected Headings
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {parseResult.detectedSections
                        .filter((s) => !STANDARD_SECTION_CATEGORIES.includes(s.standardCategory as any))
                        .map((s) => (
                          <Badge key={s.id} variant="default" size="sm">
                            {s.rawHeading} (Line {s.lineIndex})
                          </Badge>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Advisory Warnings Block */}
          {parseResult.warnings.length > 0 ? (
            <Card className="border-amber-200/90 bg-amber-50/40 p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <h4 className="text-sm font-bold">
                  Parsing Observations & Advisory Warnings ({parseResult.warnings.length})
                </h4>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                <em>Note: This structure may be harder for some parsing systems to interpret. These notices are advisory guidelines, not strict failures.</em>
              </p>

              <div className="space-y-2.5 pt-1">
                {parseResult.warnings.map((w) => (
                  <div
                    key={w.id}
                    className="p-3 bg-white rounded-xl border border-amber-200/70 text-xs space-y-1 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={w.severity === 'caution' ? 'warning' : 'default'}
                        size="sm"
                        className="font-bold uppercase tracking-wider"
                      >
                        {w.severity === 'caution' ? 'Attention' : 'Formatting Tip'}
                      </Badge>
                      <strong className="text-slate-900 font-semibold">{w.title}</strong>
                    </div>
                    <p className="text-slate-600 leading-relaxed pl-1">{w.message}</p>
                  </div>
                ))}
              </div>
            </Card>
          ) : (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <strong className="text-xs sm:text-sm font-bold text-emerald-950 block">
                  High Machine Readability Structure
                </strong>
                <p className="text-xs text-emerald-800">
                  No formatting or symbol anomalies detected. Section headings and contact fields follow clean linear extraction standards.
                </p>
              </div>
            </div>
          )}

          {/* Normalized ATS Text Preview */}
          <Card className="border-slate-200/80 shadow-xs overflow-hidden">
            <CardHeader className="bg-slate-50/70 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-500" />
                <CardTitle className="text-sm font-bold text-slate-900">
                  Normalized ATS Extracted Text
                </CardTitle>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyNormalized}
                leftIcon={copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {copied ? 'Copied' : 'Copy Clean Text'}
              </Button>
            </CardHeader>
            <div className="p-4 sm:p-5 bg-slate-900 text-slate-200 overflow-x-auto max-h-96 text-xs font-mono leading-relaxed select-all">
              <pre className="whitespace-pre-wrap">{parseResult.normalizedText}</pre>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
