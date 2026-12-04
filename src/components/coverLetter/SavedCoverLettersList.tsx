import React, { useState, useEffect } from 'react';
import {
  Mail,
  Copy,
  Check,
  Download,
  Trash2,
  Calendar,
  Building2,
  FileText,
  Search,
  ExternalLink,
  Sparkles,
  Edit3,
  Save,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  FileDown,
  User,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Modal } from '../ui/Modal';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../context/AuthContext';
import { SavedCoverLetter } from '../../types';
import {
  getUserCoverLetters,
  deleteCoverLetter,
  updateCoverLetter,
  exportCoverLetterPdf,
  downloadBlobAsFile,
  downloadCoverLetterText,
  downloadCoverLetterMarkdown,
} from '../../services/coverLetterService';
import { formatDate } from '../../lib/utils';

interface SavedCoverLettersListProps {
  onOpenGenerator?: () => void;
  refreshKey?: number;
}

export const SavedCoverLettersList: React.FC<SavedCoverLettersListProps> = ({
  onOpenGenerator,
  refreshKey = 0,
}) => {
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const [letters, setLetters] = useState<SavedCoverLetter[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Selected Detail & In-Place Editor State
  const [selectedLetter, setSelectedLetter] = useState<SavedCoverLetter | null>(null);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editedBody, setEditedBody] = useState<string>('');
  const [editedTargetRole, setEditedTargetRole] = useState<string>('');
  const [editedCompanyName, setEditedCompanyName] = useState<string>('');
  const [editedRecipientName, setEditedRecipientName] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Unsaved changes confirmation state
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);
  const [pendingCloseModal, setPendingCloseModal] = useState<boolean>(false);

  // Deletion modal state
  const [letterToDelete, setLetterToDelete] = useState<SavedCoverLetter | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Copy and export feedback states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);

  const fetchLetters = async () => {
    setIsLoading(true);
    try {
      const result = await getUserCoverLetters(50);
      setLetters(result);
    } catch (err) {
      console.error('Failed to load saved cover letters:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLetters();
  }, [refreshKey]);

  // Open modal and initialize edit state
  const handleOpenDetail = (letter: SavedCoverLetter) => {
    setSelectedLetter(letter);
    setEditedBody(letter.letterBody);
    setEditedTargetRole(letter.targetRole);
    setEditedCompanyName(letter.companyName || '');
    setEditedRecipientName(letter.recipientName || '');
    setIsEditing(false);
    setSaveError(null);
    setShowDiscardConfirm(false);
    setPendingCloseModal(false);
  };

  // Check if editor has unsaved changes compared to selectedLetter
  const hasUnsavedChanges = Boolean(
    selectedLetter &&
      isEditing &&
      (editedBody !== selectedLetter.letterBody ||
        editedTargetRole !== selectedLetter.targetRole ||
        editedCompanyName !== (selectedLetter.companyName || '') ||
        editedRecipientName !== (selectedLetter.recipientName || ''))
  );

  // Close modal with unsaved changes guard
  const handleRequestClose = () => {
    if (hasUnsavedChanges) {
      setPendingCloseModal(true);
      setShowDiscardConfirm(true);
    } else {
      setSelectedLetter(null);
      setIsEditing(false);
      setSaveError(null);
    }
  };

  // Start editing mode
  const handleStartEditing = () => {
    if (!selectedLetter) return;
    setEditedBody(selectedLetter.letterBody);
    setEditedTargetRole(selectedLetter.targetRole);
    setEditedCompanyName(selectedLetter.companyName || '');
    setEditedRecipientName(selectedLetter.recipientName || '');
    setSaveError(null);
    setIsEditing(true);
  };

  // Cancel editing mode
  const handleCancelEditing = () => {
    if (hasUnsavedChanges) {
      setPendingCloseModal(false);
      setShowDiscardConfirm(true);
    } else {
      if (selectedLetter) {
        setEditedBody(selectedLetter.letterBody);
        setEditedTargetRole(selectedLetter.targetRole);
        setEditedCompanyName(selectedLetter.companyName || '');
        setEditedRecipientName(selectedLetter.recipientName || '');
      }
      setIsEditing(false);
      setSaveError(null);
    }
  };

  // Confirm discarding unsaved changes
  const handleConfirmDiscard = () => {
    if (selectedLetter) {
      setEditedBody(selectedLetter.letterBody);
      setEditedTargetRole(selectedLetter.targetRole);
      setEditedCompanyName(selectedLetter.companyName || '');
      setEditedRecipientName(selectedLetter.recipientName || '');
    }
    setIsEditing(false);
    setSaveError(null);
    setShowDiscardConfirm(false);
    if (pendingCloseModal) {
      setSelectedLetter(null);
      setPendingCloseModal(false);
    }
  };

  // Save edits to existing record
  const handleSaveEdit = async () => {
    if (!selectedLetter?.id) return;

    const trimmedBody = editedBody.trim();
    if (!trimmedBody) {
      setSaveError('Cover letter content cannot be empty.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const activeWordCount = trimmedBody.split(/\s+/).filter(Boolean).length;
      const updated = await updateCoverLetter(selectedLetter.id, {
        letterBody: trimmedBody,
        targetRole: editedTargetRole.trim() || selectedLetter.targetRole,
        companyName: editedCompanyName.trim() || undefined,
        recipientName: editedRecipientName.trim() || undefined,
        wordCount: activeWordCount,
      });

      // Update in-place state
      setSelectedLetter(updated);
      setEditedBody(updated.letterBody);
      setEditedTargetRole(updated.targetRole);
      setEditedCompanyName(updated.companyName || '');
      setEditedRecipientName(updated.recipientName || '');

      // Update in local list so card previews update without full reload
      setLetters((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));

      setIsEditing(false);
      toast.success('Cover letter updated successfully!');
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error ? err.message : 'Failed to update cover letter. Please try again.';
      setSaveError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsSaving(false);
    }
  };

  // Quick Card copy
  const handleCopy = async (letter: SavedCoverLetter) => {
    try {
      await navigator.clipboard.writeText(letter.letterBody);
      setCopiedId(letter.id || 'current');
      toast.success('Cover letter copied to clipboard!');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      toast.error('Failed to copy to clipboard.');
    }
  };

  // Quick Card PDF download
  const handleDownloadPdf = async (letter: SavedCoverLetter) => {
    if (!letter.id) return;
    setExportingPdfId(letter.id);
    try {
      const blob = await exportCoverLetterPdf({
        letterBody: letter.letterBody,
        candidateName: currentUser?.displayName || undefined,
        recipientName: letter.recipientName,
        companyName: letter.companyName,
        targetRole: letter.targetRole,
        tone: letter.tone,
      });

      const safeRole = (letter.targetRole || 'Cover_Letter').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Cover_Letter_${safeRole}.pdf`;
      downloadBlobAsFile(blob, filename);
      toast.success('Cover letter PDF downloaded!');
    } catch {
      toast.error('Failed to export PDF.');
    } finally {
      setExportingPdfId(null);
    }
  };

  // Modal active content copy & downloads
  const activeBody = isEditing ? editedBody : selectedLetter?.letterBody || '';
  const activeRole = (isEditing ? editedTargetRole : selectedLetter?.targetRole) || 'Cover_Letter';
  const activeCompany = isEditing ? editedCompanyName : selectedLetter?.companyName;
  const activeRecipient = isEditing ? editedRecipientName : selectedLetter?.recipientName;
  const activeTone = selectedLetter?.tone || 'Formal';

  const handleModalCopy = async () => {
    if (!activeBody) return;
    try {
      await navigator.clipboard.writeText(activeBody);
      setCopiedId('modal-active');
      toast.success('Cover letter copied to clipboard!');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      toast.error('Failed to copy to clipboard.');
    }
  };

  const handleModalDownloadPdf = async () => {
    if (!activeBody) return;
    setExportingPdfId('modal-active');
    try {
      const blob = await exportCoverLetterPdf({
        letterBody: activeBody,
        candidateName: currentUser?.displayName || undefined,
        recipientName: activeRecipient || undefined,
        companyName: activeCompany || undefined,
        targetRole: activeRole,
        tone: activeTone,
      });
      const safeRole = activeRole.replace(/[^a-zA-Z0-9_-]/g, '_');
      downloadBlobAsFile(blob, `Cover_Letter_${safeRole}.pdf`);
      toast.success('Cover letter PDF downloaded!');
    } catch {
      toast.error('Failed to export PDF.');
    } finally {
      setExportingPdfId(null);
    }
  };

  const handleModalDownloadTxt = () => {
    if (!activeBody) return;
    const safeRole = activeRole.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCoverLetterText(activeBody, `Cover_Letter_${safeRole}.txt`);
    toast.success('Cover letter downloaded as text!');
  };

  const handleModalDownloadMd = () => {
    if (!activeBody) return;
    const safeRole = activeRole.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCoverLetterMarkdown(
      {
        role: activeRole,
        company: activeCompany,
        recipient: activeRecipient || 'Hiring Team',
        letterBody: activeBody,
        toneApplied: activeTone,
        highlightsUsed: selectedLetter?.highlightsUsed || [],
      },
      `Cover_Letter_${safeRole}.md`
    );
    toast.success('Cover letter downloaded as Markdown!');
  };

  const confirmDelete = async () => {
    if (!letterToDelete?.id) return;
    setIsDeleting(true);
    try {
      await deleteCoverLetter(letterToDelete.id);
      setLetters((prev) => prev.filter((l) => l.id !== letterToDelete.id));
      if (selectedLetter?.id === letterToDelete.id) {
        setSelectedLetter(null);
        setIsEditing(false);
      }
      toast.success('Cover letter removed.');
      setLetterToDelete(null);
    } catch {
      toast.error('Failed to delete cover letter.');
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredLetters = letters.filter((l) => {
    const term = searchTerm.toLowerCase();
    return (
      l.targetRole.toLowerCase().includes(term) ||
      (l.companyName && l.companyName.toLowerCase().includes(term)) ||
      l.tone.toLowerCase().includes(term) ||
      (l.resumeFileName && l.resumeFileName.toLowerCase().includes(term))
    );
  });

  const getToneBadgeVariant = (tone: string) => {
    switch (tone.toLowerCase()) {
      case 'confident':
        return 'indigo';
      case 'conversational':
        return 'success';
      case 'technical':
        return 'warning';
      default:
        return 'neutral';
    }
  };

  const liveWordCount = editedBody.split(/\s+/).filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Header with Search and New Button */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search saved cover letters..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 text-xs h-9"
          />
        </div>
        {onOpenGenerator && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
            onClick={onOpenGenerator}
          >
            Create New Cover Letter
          </Button>
        )}
      </div>

      {/* List / Cards */}
      {isLoading ? (
        <div className="py-8 text-center">
          <LoadingIndicator size="sm" text="Loading saved cover letters..." />
        </div>
      ) : filteredLetters.length === 0 ? (
        <div className="p-8 border-2 border-dashed border-slate-200 rounded-xl text-center space-y-3 bg-slate-50/50">
          <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-800">No cover letters saved yet</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Generate a tailored cover letter from any completed Job Match report to build your library.
            </p>
          </div>
          {onOpenGenerator && (
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Sparkles className="w-3.5 h-3.5" />}
              onClick={onOpenGenerator}
            >
              Generate First Cover Letter
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredLetters.map((letter) => {
            const isCopied = copiedId === letter.id;
            const isExporting = exportingPdfId === letter.id;

            return (
              <Card
                key={letter.id}
                className="hover:border-slate-300 transition-all flex flex-col justify-between p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 line-clamp-1">
                        {letter.targetRole}
                      </h4>
                      {letter.companyName ? (
                        <p className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                          <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{letter.companyName}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-slate-400 mt-0.5">General Application</p>
                      )}
                    </div>
                    <Badge variant={getToneBadgeVariant(letter.tone)} size="sm">
                      {letter.tone}
                    </Badge>
                  </div>

                  {/* Letter Snippet Preview */}
                  <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed bg-slate-50/70 p-2.5 rounded-lg border border-slate-100">
                    {letter.letterBody}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {letter.updatedAt
                        ? `Updated ${formatDate(
                            typeof letter.updatedAt === 'object' && 'toMillis' in (letter.updatedAt as { toMillis: () => number })
                              ? (letter.updatedAt as { toMillis: () => number }).toMillis()
                              : String(letter.updatedAt)
                          )}`
                        : letter.createdAt
                        ? formatDate(
                            typeof letter.createdAt === 'object' && 'toMillis' in (letter.createdAt as { toMillis: () => number })
                              ? (letter.createdAt as { toMillis: () => number }).toMillis()
                              : String(letter.createdAt)
                          )
                        : 'Recently'}
                    </span>
                    <span>{letter.wordCount || 0} words</span>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-slate-100">
                  <Button
                    variant="ghost"
                    size="xs"
                    leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
                    onClick={() => handleOpenDetail(letter)}
                  >
                    Read & Edit
                  </Button>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      leftIcon={isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      onClick={() => handleCopy(letter)}
                    >
                      {isCopied ? 'Copied' : 'Copy'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      leftIcon={<Download className="w-3 h-3 text-indigo-600" />}
                      disabled={isExporting}
                      onClick={() => handleDownloadPdf(letter)}
                    >
                      {isExporting ? '...' : 'PDF'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                      leftIcon={<Trash2 className="w-3 h-3" />}
                      onClick={() => setLetterToDelete(letter)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* IN-PLACE COVER LETTER DETAIL & EDITOR MODAL */}
      {/* ========================================================================= */}
      {selectedLetter && (
        <Modal
          isOpen={!!selectedLetter}
          onClose={handleRequestClose}
          maxWidth="3xl"
          title={
            <div className="flex items-center justify-between gap-3 pr-6 w-full">
              {isEditing ? (
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
                    <Edit3 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Edit Cover Letter</h3>
                    <p className="text-xs text-slate-500 font-normal">
                      Update your content in-place. Changes are saved to this existing record.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      {selectedLetter.targetRole}
                    </h3>
                    <Badge variant={getToneBadgeVariant(selectedLetter.tone)} size="sm">
                      {selectedLetter.tone} Tone
                    </Badge>
                  </div>
                  {selectedLetter.companyName && (
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>{selectedLetter.companyName}</span>
                      {selectedLetter.recipientName && (
                        <>
                          <span className="text-slate-300">•</span>
                          <span>Attn: {selectedLetter.recipientName}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
              )}

              {!isEditing && (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                  onClick={handleStartEditing}
                >
                  Edit Letter
                </Button>
              )}
            </div>
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3 w-full">
              {/* Left Side: Word count & status */}
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-800">
                  {isEditing ? liveWordCount : selectedLetter.wordCount || liveWordCount} words
                </span>
                <span>•</span>
                {isEditing ? (
                  <span className={hasUnsavedChanges ? 'text-amber-600 font-medium' : 'text-slate-400'}>
                    {hasUnsavedChanges ? 'Unsaved edits' : 'No changes yet'}
                  </span>
                ) : (
                  <span>
                    {selectedLetter.updatedAt
                      ? `Updated ${formatDate(
                          typeof selectedLetter.updatedAt === 'object' && 'toMillis' in (selectedLetter.updatedAt as { toMillis: () => number })
                            ? (selectedLetter.updatedAt as { toMillis: () => number }).toMillis()
                            : String(selectedLetter.updatedAt)
                        )}`
                      : selectedLetter.createdAt
                      ? `Created ${formatDate(
                          typeof selectedLetter.createdAt === 'object' && 'toMillis' in (selectedLetter.createdAt as { toMillis: () => number })
                            ? (selectedLetter.createdAt as { toMillis: () => number }).toMillis()
                            : String(selectedLetter.createdAt)
                        )}`
                      : 'Saved'}
                  </span>
                )}
              </div>

              {/* Right Side: Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {isEditing ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCancelEditing}
                      disabled={isSaving}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={
                        isSaving ? (
                          <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )
                      }
                      onClick={handleSaveEdit}
                      disabled={isSaving || !editedBody.trim()}
                    >
                      {isSaving ? 'Saving Changes...' : 'Save Changes'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={
                        copiedId === 'modal-active' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )
                      }
                      onClick={handleModalCopy}
                    >
                      {copiedId === 'modal-active' ? 'Copied!' : 'Copy Text'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={
                        exportingPdfId === 'modal-active' ? (
                          <RotateCcw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-indigo-600" />
                        )
                      }
                      disabled={exportingPdfId === 'modal-active'}
                      onClick={handleModalDownloadPdf}
                    >
                      {exportingPdfId === 'modal-active' ? 'Exporting...' : 'Download PDF'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<FileDown className="w-3.5 h-3.5 text-slate-500" />}
                      onClick={handleModalDownloadTxt}
                    >
                      Text (.txt)
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<FileText className="w-3.5 h-3.5 text-slate-500" />}
                      onClick={handleModalDownloadMd}
                    >
                      Markdown (.md)
                    </Button>
                  </>
                )}
              </div>
            </div>
          }
        >
          <div className="space-y-4 py-2">
            {/* Error Message Banner */}
            {saveError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2.5 text-xs text-rose-700">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="flex-1">{saveError}</span>
              </div>
            )}

            {/* Highlights Strengths Badges */}
            {selectedLetter.highlightsUsed && selectedLetter.highlightsUsed.length > 0 && (
              <div className="space-y-1.5 pb-2 border-b border-slate-100">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Featured Strengths
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {selectedLetter.highlightsUsed.map((h, i) => (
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

            {/* ========================================================================= */}
            {/* EDIT MODE: METADATA & TEXTAREA */}
            {/* ========================================================================= */}
            {isEditing ? (
              <div className="space-y-3.5">
                {/* Editable Metadata Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-50/70 rounded-lg border border-slate-200/80">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Target Role
                    </label>
                    <Input
                      value={editedTargetRole}
                      onChange={(e) => setEditedTargetRole(e.target.value)}
                      placeholder="e.g. Senior Software Engineer"
                      className="text-xs h-8 bg-white"
                      disabled={isSaving}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Company Name (Optional)
                    </label>
                    <Input
                      value={editedCompanyName}
                      onChange={(e) => setEditedCompanyName(e.target.value)}
                      placeholder="e.g. Acme Corp"
                      className="text-xs h-8 bg-white"
                      disabled={isSaving}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Recipient / Hiring Manager
                    </label>
                    <Input
                      value={editedRecipientName}
                      onChange={(e) => setEditedRecipientName(e.target.value)}
                      placeholder="e.g. Jane Doe or Hiring Team"
                      className="text-xs h-8 bg-white"
                      disabled={isSaving}
                    />
                  </div>
                </div>

                {/* Multiline Body Editor */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                      Cover Letter Content
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Edit greeting, paragraphs, metrics, and sign-off directly
                    </span>
                  </div>
                  <Textarea
                    value={editedBody}
                    onChange={(e) => {
                      setEditedBody(e.target.value);
                      if (saveError) setSaveError(null);
                    }}
                    rows={16}
                    disabled={isSaving}
                    placeholder="Write your cover letter content here..."
                    className="font-sans text-xs leading-relaxed text-slate-800 p-4 border-slate-300 focus:border-indigo-500 shadow-inner bg-white min-h-[360px]"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                    <span>
                      {liveWordCount} words • {editedBody.length} characters
                    </span>
                    <span>Standard target: 250–400 words</span>
                  </div>
                </div>
              </div>
            ) : (
              /* ========================================================================= */
              /* VIEW MODE: ELEGANT FORMATTED LETTER CANVAS */
              /* ========================================================================= */
              <div className="space-y-3">
                <div className="bg-white p-6 sm:p-8 rounded-xl border border-slate-200 shadow-sm text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-sans space-y-4">
                  {selectedLetter.letterBody}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* UNSAVED CHANGES DISCARD CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      {showDiscardConfirm && (
        <Modal
          isOpen={showDiscardConfirm}
          onClose={() => setShowDiscardConfirm(false)}
          maxWidth="sm"
          title="Discard Unsaved Changes?"
          description="You have made edits to this cover letter that haven't been saved yet. If you proceed, your unsaved changes will be lost."
          footer={
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDiscardConfirm(false)}
              >
                Keep Editing
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white"
                onClick={handleConfirmDiscard}
              >
                Discard Changes
              </Button>
            </div>
          }
        >
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
            The cover letter will be restored to its previously saved version.
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* DELETE CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      {letterToDelete && (
        <Modal
          isOpen={!!letterToDelete}
          onClose={() => setLetterToDelete(null)}
          title="Delete Saved Cover Letter?"
          description="Are you sure you want to delete this cover letter? This action cannot be undone."
          footer={
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLetterToDelete(null)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white"
                onClick={confirmDelete}
                disabled={isDeleting}
              >
                {isDeleting ? 'Deleting...' : 'Delete Cover Letter'}
              </Button>
            </div>
          }
        >
          <div className="p-3 bg-slate-50 rounded-lg text-xs text-slate-700">
            <p className="font-semibold text-slate-900">{letterToDelete.targetRole}</p>
            {letterToDelete.companyName && <p>{letterToDelete.companyName}</p>}
          </div>
        </Modal>
      )}
    </div>
  );
};
