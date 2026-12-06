import React, { useState, useEffect } from 'react';
import {
  FileText,
  Edit3,
  Eye,
  Copy,
  Check,
  Download,
  FileDown,
  RefreshCw,
  AlertCircle,
  Briefcase,
  Building2,
  User,
  Sliders,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../context/AuthContext';
import { Resume, CoverLetterTone, CoverLetterResult, SavedCoverLetter } from '../../types';
import {
  generateCoverLetterWithGemini,
  saveCoverLetter,
  updateCoverLetter,
  exportCoverLetterPdf,
  downloadBlobAsFile,
  downloadCoverLetterText,
  downloadCoverLetterMarkdown,
  CoverLetterError,
} from '../../services/coverLetterService';
import { extractResumeTextFromUrl } from '../../services/resumeParser';
import { resolveResumeText } from '../../services/resumeService';

interface CoverLetterGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  resumes: Resume[];
  initialResumeId?: string;
  initialJobMatchId?: string;
  initialTargetRole?: string;
  initialJobDescription?: string;
  initialCompanyName?: string;
  onLetterSaved?: (savedLetter: SavedCoverLetter) => void;
}

const TONE_OPTIONS: Array<{
  id: CoverLetterTone;
  label: string;
  description: string;
}> = [
  {
    id: 'Formal',
    label: 'Formal',
    description: 'Polished, traditional, respectful executive business tone.',
  },
  {
    id: 'Confident',
    label: 'Confident',
    description: 'Assertive, impact-driven, highlighting leadership and metrics.',
  },
  {
    id: 'Conversational',
    label: 'Conversational',
    description: 'Approachable, modern, authentic, and engaging.',
  },
  {
    id: 'Technical',
    label: 'Technical',
    description: 'Architecture, engineering depth, methodology, and systems.',
  },
];

export const CoverLetterGeneratorModal: React.FC<CoverLetterGeneratorModalProps> = ({
  isOpen,
  onClose,
  resumes,
  initialResumeId,
  initialJobMatchId,
  initialTargetRole,
  initialJobDescription,
  initialCompanyName,
  onLetterSaved,
}) => {
  const { currentUser } = useAuth();
  const { toast } = useToast();

  // Configuration state
  const [selectedResumeId, setSelectedResumeId] = useState<string>(initialResumeId || '');
  const [targetRole, setTargetRole] = useState<string>(initialTargetRole || '');
  const [companyName, setCompanyName] = useState<string>(initialCompanyName || '');
  const [recipientName, setRecipientName] = useState<string>('');
  const [jobDescription, setJobDescription] = useState<string>(initialJobDescription || '');
  const [selectedTone, setSelectedTone] = useState<CoverLetterTone>('Formal');
  const [customNotes, setCustomNotes] = useState<string>('');
  const [showAdvancedOptions, setShowAdvancedOptions] = useState<boolean>(false);

  // Generation & Result state
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationStage, setGenerationStage] = useState<string>('Preparing...');
  const [generatedLetter, setGeneratedLetter] = useState<CoverLetterResult | null>(null);
  const [editedLetterBody, setEditedLetterBody] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Action states
  const [hasCopied, setHasCopied] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [savedLetterId, setSavedLetterId] = useState<string | null>(null);
  const [isEditingLetter, setIsEditingLetter] = useState<boolean>(false);

  // Sync initial props when modal opens or initial values change
  useEffect(() => {
    if (isOpen) {
      if (initialResumeId) setSelectedResumeId(initialResumeId);
      else if (resumes.length > 0 && !selectedResumeId) setSelectedResumeId(resumes[0].id);

      if (initialTargetRole) setTargetRole(initialTargetRole);
      if (initialCompanyName) setCompanyName(initialCompanyName);
      if (initialJobDescription) setJobDescription(initialJobDescription);
      setErrorMessage(null);
    }
  }, [isOpen, initialResumeId, initialTargetRole, initialCompanyName, initialJobDescription, resumes]);

  // Update edited text when letter is generated
  useEffect(() => {
    if (generatedLetter) {
      setEditedLetterBody(generatedLetter.letterBody);
      setIsEditingLetter(false);
      setIsSaved(false);
      setSavedLetterId(null);
    }
  }, [generatedLetter]);

  // Helper to extract candidate resume text
  const getResumeContent = async (resume: Resume): Promise<string> => {
    return resolveResumeText(resume);
  };

  const handleGenerate = async () => {
    setErrorMessage(null);

    const activeResume = resumes.find((r) => r.id === selectedResumeId);
    if (!activeResume) {
      setErrorMessage('Please select a resume to base your cover letter on.');
      return;
    }

    if (!jobDescription.trim() || jobDescription.trim().length < 20) {
      setErrorMessage('Please paste or provide a job description with at least 20 characters.');
      return;
    }

    setIsGenerating(true);
    setGenerationStage('Reading resume text...');
    try {
      const resumeText = await getResumeContent(activeResume);
      setGenerationStage('Writing tailored cover letter...');

      const candidateName =
        currentUser?.displayName ||
        'Candidate';

      const result = await generateCoverLetterWithGemini({
        resumeId: activeResume.id,
        jobMatchId: initialJobMatchId,
        targetRole: targetRole.trim() || activeResume.targetRole || 'Target Role',
        jobDescription: jobDescription.trim(),
        resumeText,
        tone: selectedTone,
        recipientName: recipientName.trim() || undefined,
        companyName: companyName.trim() || undefined,
        customNotes: customNotes.trim() || undefined,
        candidateName,
      });

      setGeneratedLetter(result);
      toast.success('Tailored cover letter generated successfully!');
    } catch (err: unknown) {
      const errorMsg =
        err instanceof CoverLetterError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Unable to generate cover letter right now. Please try again.';
      setErrorMessage(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!editedLetterBody) return;
    try {
      await navigator.clipboard.writeText(editedLetterBody);
      setHasCopied(true);
      toast.success('Cover letter copied to clipboard!');
      setTimeout(() => setHasCopied(false), 2500);
    } catch {
      toast.error('Failed to copy to clipboard.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!editedLetterBody) return;
    setIsExportingPdf(true);
    try {
      const candidateName =
        currentUser?.displayName ||
        'Candidate';

      const blob = await exportCoverLetterPdf({
        letterBody: editedLetterBody,
        candidateName,
        recipientName: recipientName.trim() || generatedLetter?.recipient || 'Hiring Team',
        companyName: companyName.trim() || generatedLetter?.company || undefined,
        targetRole: targetRole.trim() || generatedLetter?.role || 'Application',
        tone: selectedTone,
      });

      const safeRole = (targetRole || generatedLetter?.role || 'Cover_Letter')
        .replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Cover_Letter_${safeRole}.pdf`;
      downloadBlobAsFile(blob, filename);
      toast.success('Cover letter PDF downloaded!');
    } catch (err) {
      toast.error('Failed to generate PDF. Please try downloading as text or markdown.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadTxt = () => {
    if (!editedLetterBody) return;
    const safeRole = (targetRole || generatedLetter?.role || 'Cover_Letter')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCoverLetterText(editedLetterBody, `Cover_Letter_${safeRole}.txt`);
    toast.success('Cover letter downloaded as text!');
  };

  const handleDownloadMd = () => {
    if (!editedLetterBody) return;
    const safeRole = (targetRole || generatedLetter?.role || 'Cover_Letter')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCoverLetterMarkdown(
      {
        role: targetRole || generatedLetter?.role || 'Candidate',
        company: companyName || generatedLetter?.company,
        recipient: recipientName || generatedLetter?.recipient || 'Hiring Team',
        letterBody: editedLetterBody,
        toneApplied: selectedTone,
        highlightsUsed: generatedLetter?.highlightsUsed || [],
      },
      `Cover_Letter_${safeRole}.md`
    );
    toast.success('Cover letter downloaded as Markdown!');
  };

  const handleSaveToLibrary = async () => {
    if (!editedLetterBody || !selectedResumeId) return;
    setIsSaving(true);
    try {
      const activeResume = resumes.find((r) => r.id === selectedResumeId);

      if (savedLetterId) {
        // Update existing saved cover letter record in-place without duplicating
        const updated = await updateCoverLetter(savedLetterId, {
          targetRole: targetRole.trim() || generatedLetter?.role || 'Target Role',
          companyName: companyName.trim() || generatedLetter?.company || undefined,
          recipientName: recipientName.trim() || generatedLetter?.recipient || undefined,
          tone: selectedTone,
          letterBody: editedLetterBody,
          wordCount: editedLetterBody.split(/\s+/).filter(Boolean).length,
          customNotes: customNotes.trim() || undefined,
        });

        setIsSaved(true);
        toast.success('Cover letter updated in your library!');
        if (onLetterSaved) {
          onLetterSaved(updated);
        }
      } else {
        // Create initial saved cover letter record
        const saved = await saveCoverLetter({
          resumeId: selectedResumeId,
          resumeFileName: activeResume?.fileName,
          jobMatchId: initialJobMatchId,
          targetRole: targetRole.trim() || generatedLetter?.role || 'Target Role',
          companyName: companyName.trim() || generatedLetter?.company || undefined,
          recipientName: recipientName.trim() || generatedLetter?.recipient || undefined,
          tone: selectedTone,
          letterBody: editedLetterBody,
          highlightsUsed: generatedLetter?.highlightsUsed || [],
          wordCount: editedLetterBody.split(/\s+/).filter(Boolean).length,
          customNotes: customNotes.trim() || undefined,
        });

        setSavedLetterId(saved.id);
        setIsSaved(true);
        toast.success('Cover letter saved to your library!');
        if (onLetterSaved) {
          onLetterSaved(saved);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save cover letter to library.';
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const currentWordCount = editedLetterBody
    ? editedLetterBody.split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="3xl"
      title={
        <div className="flex items-center gap-2 text-slate-900">
          <div className="p-2 rounded-lg bg-sky-50 text-sky-600">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Tailored Cover Letter Generator</h3>
            <p className="text-xs text-slate-500 font-normal">
              Craft a targeted, executive cover letter tailored to this specific job posting and your genuine resume accomplishments.
            </p>
          </div>
        </div>
      }
    >
      <div className="space-y-6 py-1">
        {/* Error Notification */}
        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="flex-1">{errorMessage}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* CONFIGURATION / INPUT SECTION */}
        {/* ========================================================================= */}
        <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Resume Selector */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Source Resume
              </label>
              <select
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                value={selectedResumeId}
                onChange={(e) => setSelectedResumeId(e.target.value)}
                disabled={isGenerating}
              >
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fileName} {r.targetRole ? `(${r.targetRole})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Target Role */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Target Role
              </label>
              <Input
                placeholder="e.g. Senior Software Engineer"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                disabled={isGenerating}
                className="text-xs h-9"
              />
            </div>

            {/* Target Company */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Target Company (Optional)
              </label>
              <Input
                placeholder="e.g. Acme Corp"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                disabled={isGenerating}
                className="text-xs h-9"
              />
            </div>
          </div>

          {/* Tone Selector */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-2">
              Select Tone
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {TONE_OPTIONS.map((opt) => {
                const isSelected = selectedTone === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedTone(opt.id)}
                    disabled={isGenerating}
                    className={`p-2.5 rounded-lg border text-left transition-all ${
                      isSelected
                        ? 'border-indigo-600 bg-white ring-2 ring-indigo-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-bold ${isSelected ? 'text-indigo-600' : 'text-slate-800'}`}>
                        {opt.label}
                      </span>
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />}
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Advanced / Optional Accordion */}
          <div className="pt-2 border-t border-slate-200/60">
            <button
              type="button"
              onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
              className="flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{showAdvancedOptions ? 'Hide' : 'Add'} Recipient & Custom Instructions</span>
              {showAdvancedOptions ? (
                <ChevronUp className="w-3.5 h-3.5 ml-1" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 ml-1" />
              )}
            </button>

            {showAdvancedOptions && (
              <div className="mt-3 space-y-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Addressed Recipient (Optional)
                  </label>
                  <Input
                    placeholder="e.g. Jane Doe, VP of Engineering, or Hiring Team"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    disabled={isGenerating}
                    className="text-xs h-9"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Custom Focus / Instructions (Optional)
                  </label>
                  <Textarea
                    placeholder="e.g., Emphasize my experience leading distributed teams, scaling GraphQL APIs, and my interest in climate tech."
                    value={customNotes}
                    onChange={(e) => setCustomNotes(e.target.value)}
                    disabled={isGenerating}
                    rows={2}
                    className="text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Job Description (collapsible if initial job description exists) */}
          {!initialJobDescription && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Target Job Description
              </label>
              <Textarea
                placeholder="Paste the target job description here..."
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                disabled={isGenerating}
                rows={4}
                className="text-xs"
              />
            </div>
          )}

          {/* Generate Button */}
          <div className="flex justify-end pt-1">
            <Button
              variant="primary"
              size="md"
              leftIcon={
                isGenerating ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <FileText className="w-4 h-4" />
                )
              }
              disabled={isGenerating || !selectedResumeId || !jobDescription.trim()}
              onClick={handleGenerate}
            >
              {isGenerating
                ? 'Synthesizing Cover Letter...'
                : generatedLetter
                ? 'Regenerate Cover Letter'
                : 'Generate Tailored Cover Letter'}
            </Button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* GENERATED LETTER & INTERACTIVE REVIEW CANVAS */}
        {/* ========================================================================= */}
        {isGenerating && (
          <div className="py-12 text-center space-y-3 bg-white border border-slate-200/80 rounded-xl">
            <LoadingIndicator size="md" text={generationStage} />
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Matching your experience and skills to this job description.
            </p>
          </div>
        )}

        {!isGenerating && generatedLetter && (
          <div className="space-y-4">
            {/* Letter Metadata & Word Count Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-indigo-50/50 border border-indigo-100 rounded-lg">
              <div className="flex items-center gap-2">
                <Badge variant="indigo" size="sm">
                  {selectedTone} Tone
                </Badge>
                <span className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">{currentWordCount}</span> words
                  <span className="text-slate-400 text-[11px] ml-1">
                    (Standard target: 250–380 words)
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Fact-checked against verified resume</span>
              </div>
            </div>

            {/* Highlights Used Badges */}
            {generatedLetter.highlightsUsed && generatedLetter.highlightsUsed.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Featured Resume Strengths
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {generatedLetter.highlightsUsed.map((h, i) => (
                    <span
                      key={i}
                      className="text-xs bg-slate-100 text-slate-800 border border-slate-200/70 px-2 py-0.5 rounded-md flex items-center gap-1"
                    >
                      <Check className="w-3 h-3 text-indigo-600" />
                      {h}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Formatted Letter Preview & Inline Editor */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  {isEditingLetter ? 'Edit Cover Letter' : 'Formatted Cover Letter'}
                </label>
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setIsEditingLetter(false)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      !isEditingLetter
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingLetter(true)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      isEditingLetter
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              </div>

              {isEditingLetter ? (
                <Textarea
                  value={editedLetterBody}
                  onChange={(e) => {
                    setEditedLetterBody(e.target.value);
                    if (isSaved) setIsSaved(false);
                  }}
                  rows={14}
                  className="font-sans text-sm leading-relaxed text-slate-800 p-4 border-slate-300 focus:border-indigo-500 bg-white"
                />
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-4 max-h-[420px] overflow-y-auto">
                  {(companyName || targetRole) && (
                    <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">
                        {targetRole || generatedLetter.role || 'Cover Letter'}
                        {companyName ? ` — ${companyName}` : ''}
                      </span>
                      <span>
                        {new Date().toLocaleDateString('en-US', {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  )}
                  <div className="space-y-3.5 text-sm leading-7 text-slate-800 font-serif">
                    {editedLetterBody
                      .split(/\n{2,}/)
                      .map((para) => para.trim())
                      .filter(Boolean)
                      .map((para, idx) => (
                        <p key={idx} className="whitespace-pre-line">
                          {para}
                        </p>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Action Buttons Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={hasCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  onClick={handleCopy}
                >
                  {hasCopied ? 'Copied!' : 'Copy Letter'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={
                    isExportingPdf ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
                    ) : (
                      <Download className="w-4 h-4 text-indigo-600" />
                    )
                  }
                  disabled={isExportingPdf}
                  onClick={handleDownloadPdf}
                >
                  {isExportingPdf ? 'Exporting PDF...' : 'Download PDF'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<FileDown className="w-4 h-4 text-slate-500" />}
                  onClick={handleDownloadTxt}
                >
                  Text (.txt)
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<FileText className="w-4 h-4 text-slate-500" />}
                  onClick={handleDownloadMd}
                >
                  Markdown (.md)
                </Button>
              </div>

              <Button
                variant={isSaved ? 'outline' : 'primary'}
                size="sm"
                leftIcon={isSaved ? <Check className="w-4 h-4 text-emerald-600" /> : <Bookmark className="w-4 h-4" />}
                disabled={isSaving || isSaved}
                onClick={handleSaveToLibrary}
              >
                {isSaving
                  ? 'Saving...'
                  : isSaved
                  ? (savedLetterId ? 'Updated in Library' : 'Saved to Library')
                  : savedLetterId
                  ? 'Update in Library'
                  : 'Save to Library'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
