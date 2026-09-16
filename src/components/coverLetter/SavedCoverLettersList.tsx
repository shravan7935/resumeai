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
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { useToast } from '../../hooks/useToast';
import { SavedCoverLetter } from '../../types';
import {
  getUserCoverLetters,
  deleteCoverLetter,
  exportCoverLetterPdf,
  downloadBlobAsFile,
  downloadCoverLetterText,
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
  const { toast } = useToast();
  const [letters, setLetters] = useState<SavedCoverLetter[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedLetter, setSelectedLetter] = useState<SavedCoverLetter | null>(null);
  const [letterToDelete, setLetterToDelete] = useState<SavedCoverLetter | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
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

  const handleDownloadPdf = async (letter: SavedCoverLetter) => {
    if (!letter.id) return;
    setExportingPdfId(letter.id);
    try {
      const blob = await exportCoverLetterPdf({
        letterBody: letter.letterBody,
        candidateName: undefined,
        recipientName: letter.recipientName,
        companyName: letter.companyName,
        targetRole: letter.targetRole,
        tone: letter.tone,
      });

      const safeRole = (letter.targetRole || 'Cover_Letter').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Cover_Letter_${safeRole}.pdf`;
      downloadBlobAsFile(blob, filename);
      toast.success('Cover letter PDF downloaded!');
    } catch (err) {
      toast.error('Failed to export PDF.');
    } finally {
      setExportingPdfId(null);
    }
  };

  const confirmDelete = async () => {
    if (!letterToDelete?.id) return;
    setIsDeleting(true);
    try {
      await deleteCoverLetter(letterToDelete.id);
      setLetters((prev) => prev.filter((l) => l.id !== letterToDelete.id));
      if (selectedLetter?.id === letterToDelete.id) {
        setSelectedLetter(null);
      }
      toast.success('Cover letter removed.');
      setLetterToDelete(null);
    } catch (err) {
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
                      {letter.createdAt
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
                    onClick={() => setSelectedLetter(letter)}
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

      {/* View / Read Modal */}
      {selectedLetter && (
        <Modal
          isOpen={!!selectedLetter}
          onClose={() => setSelectedLetter(null)}
          maxWidth="2xl"
          title={
            <div className="flex items-center justify-between gap-2 pr-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedLetter.targetRole}
                </h3>
                {selectedLetter.companyName && (
                  <p className="text-xs text-slate-500">{selectedLetter.companyName}</p>
                )}
              </div>
              <Badge variant={getToneBadgeVariant(selectedLetter.tone)} size="sm">
                {selectedLetter.tone} Tone
              </Badge>
            </div>
          }
          footer={
            <div className="flex items-center justify-between w-full">
              <span className="text-xs text-slate-500">
                {selectedLetter.wordCount || selectedLetter.letterBody.split(/\s+/).filter(Boolean).length} words
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Copy className="w-3.5 h-3.5" />}
                  onClick={() => handleCopy(selectedLetter)}
                >
                  Copy Text
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  onClick={() => handleDownloadPdf(selectedLetter)}
                >
                  Download PDF
                </Button>
              </div>
            </div>
          }
        >
          <div className="space-y-4 py-2">
            {selectedLetter.highlightsUsed && selectedLetter.highlightsUsed.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-2 border-b border-slate-100">
                {selectedLetter.highlightsUsed.map((h, i) => (
                  <span
                    key={i}
                    className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md"
                  >
                    ✓ {h}
                  </span>
                ))}
              </div>
            )}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-sans">
              {selectedLetter.letterBody}
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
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
                className="bg-rose-600 hover:bg-rose-700"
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
