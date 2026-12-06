import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UploadCloud,
  FileText,
  X,
  ArrowRight,
  Info,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Edit3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Textarea } from '../components/ui/Textarea';
import { Badge } from '../components/ui/Badge';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../context/AuthContext';
import { useAnalysis } from '../context/AnalysisContext';
import { AnalysisInput, ExtractionStatus } from '../types';
import { extractResumeText } from '../services/resumeParser';
import { uploadResume, updateResume, validateResumeFile } from '../services/resumeService';
import { saveLocalResume } from '../lib/storage/localStore';

interface UploadedFileInfo {
  rawFile?: File;
  name: string;
  type: string;
  size: string;
  sizeBytes: number;
}

const POPULAR_ROLES = [
  'Software Engineer',
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Data Analyst',
  'Data Scientist',
  'Cybersecurity Analyst',
  'UI/UX Designer',
];

const EXPERIENCE_OPTIONS = [
  'Fresher',
  '0–2 Years',
  '2–5 Years',
  '5+ Years',
];

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const SAMPLE_EXTRACTED_RESUME = `SHRAVAN CHAUDHARY
Software Engineer | Full Stack & Frontend Specialist
Email: shravan.chaudhary@example.com | Phone: +1 (555) 019-2834 | GitHub: github.com/shravanchaudhary | LinkedIn: linkedin.com/in/shravanchaudhary

SUMMARY
Energetic and detail-oriented Software Engineer with strong foundations in React, TypeScript, Node.js, and modern cloud architectures. Passionate about building high-performance web applications, clean component design systems, and robust developer tools.

TECHNICAL SKILLS
• Programming Languages: TypeScript, JavaScript (ES6+), Python, SQL, HTML5, CSS3
• Frontend Development: React.js, Next.js, Tailwind CSS, Vite, Redux Toolkit, React Query
• Backend & Cloud: Node.js, Express, RESTful APIs, PostgreSQL, MongoDB, Docker, Git
• Tools & Methodologies: Jest, Playwright, CI/CD pipelines, Agile/Scrum, Web Performance Optimization

EDUCATION
Bachelor of Science in Computer Science & Engineering
Apex Institute of Technology, 2020 – 2024
• GPA: 3.85 / 4.0
• Relevant Coursework: Data Structures & Algorithms, Database Systems, Web Systems Architecture, Software Engineering

EXPERIENCE & INTERNSHIPS
Software Engineering Intern | DevCore Technologies (Jun 2023 – Dec 2023)
• Architected dynamic client-side dashboard using React and TypeScript, boosting page rendering speed by 35%.
• Integrated 12+ REST API endpoints with robust error boundary wrappers and optimistic UI state caching.
• Designed automated test suites achieving 88% unit test coverage across core calculation engines.
• Collaborated in bi-weekly agile sprints, code reviews, and cross-functional design handoffs.

KEY PROJECTS
ResumeAI – Intelligent ATS Resume Optimizer & Match Engine
• Developed responsive single-page application with real-time text parsing for PDF and DOCX documents.
• Engineered comprehensive ATS scoring algorithms evaluating keyword density, formatting consistency, and action verb impact.
• Designed clean typography hierarchies and accessible form controllers with zero client-side latency.

CloudDocs – Real-time Collaborative Document Platform
• Implemented operational transformation algorithms supporting multi-user concurrent edits with WebSockets.
• Built secure role-based access control and persistent cloud storage connectors.

AWARDS & CERTIFICATIONS
• AWS Certified Cloud Practitioner
• Meta Certified Frontend Developer Specialization`;

export const AnalyzePage: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currentUser, userProfile } = useAuth();
  const { setCurrentAnalysis, currentAnalysis } = useAnalysis();

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form states initialized with existing context if present or clean defaults
  const [file, setFile] = useState<UploadedFileInfo | null>(() => {
    if (currentAnalysis?.resumeFileName) {
      return {
        rawFile: currentAnalysis.resumeFile || undefined,
        name: currentAnalysis.resumeFileName,
        type: currentAnalysis.resumeFileType || 'PDF Document',
        size: currentAnalysis.resumeFileSize || '245 KB',
        sizeBytes: 250000,
      };
    }
    return null;
  });

  const [extractedText, setExtractedText] = useState<string>(() => {
    return currentAnalysis?.extractedText || '';
  });

  const [extractionStatus, setExtractionStatus] = useState<ExtractionStatus>(() => {
    return currentAnalysis?.extractedText ? 'completed' : 'idle';
  });

  const [isUploading, setIsUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [targetRole, setTargetRole] = useState<string>(
    currentAnalysis?.targetRole || userProfile?.targetRole || ''
  );
  const [targetRoleError, setTargetRoleError] = useState<string | null>(null);
  const [experienceLevel, setExperienceLevel] = useState<string>(
    currentAnalysis?.experienceLevel || userProfile?.experienceLevel || 'Fresher'
  );
  const [jobDescription, setJobDescription] = useState<string>(
    currentAnalysis?.jobDescription || ''
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isEditingText, setIsEditingText] = useState(false);

  // If user profile loads later and field was empty, populate defaults seamlessly
  useEffect(() => {
    if (!targetRole && userProfile?.targetRole) {
      setTargetRole(userProfile.targetRole);
    }
    if (experienceLevel === 'Fresher' && userProfile?.experienceLevel) {
      setExperienceLevel(userProfile.experienceLevel);
    }
  }, [userProfile, targetRole, experienceLevel]);

  // File validation & extraction handler
  const processAndExtractFile = async (selectedFile: File) => {
    setFileError(null);
    setExtractionStatus('preparing');

    const fileNameLower = selectedFile.name.toLowerCase();
    const isPdf = fileNameLower.endsWith('.pdf') || selectedFile.type === 'application/pdf';
    const isDocx =
      fileNameLower.endsWith('.docx') ||
      selectedFile.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    if (!isPdf && !isDocx) {
      setExtractionStatus('failed');
      setFileError('Unsupported file format. Please upload a PDF or DOCX file.');
      toast.error('Invalid Format', 'Unsupported file format. Please upload a PDF or DOCX file.');
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setExtractionStatus('failed');
      setFileError('File size exceeds the 5 MB limit.');
      toast.error('File Too Large', 'File size exceeds the 5 MB limit.');
      return;
    }

    const formattedSize =
      selectedFile.size < 1024 * 1024
        ? `${Math.round(selectedFile.size / 1024)} KB`
        : `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`;

    const fileTypeLabel = isPdf ? 'PDF Document' : 'DOCX Document';

    setFile({
      rawFile: selectedFile,
      name: selectedFile.name,
      type: fileTypeLabel,
      size: formattedSize,
      sizeBytes: selectedFile.size,
    });

    setExtractionStatus('extracting');

    try {
      const extractionResult = await extractResumeText(selectedFile);

      if (!extractionResult.success) {
        setExtractionStatus('failed');
        setExtractedText('');
        const errorDetail =
          extractionResult.error ||
          "We couldn't read this resume. Please make sure the file contains selectable text and try again.";
        setFileError(errorDetail);
        toast.error('Extraction Issue', errorDetail);
        return;
      }

      // Successful extraction
      setExtractedText(extractionResult.text);
      setExtractionStatus('completed');
      setFileError(null);
      toast.success('Resume Ready', `${selectedFile.name} parsed successfully.`);
    } catch {
      setExtractionStatus('failed');
      setExtractedText('');
      const failMsg = "We couldn't read this resume. Please make sure the file contains selectable text and try again.";
      setFileError(failMsg);
      toast.error('Read Error', failMsg);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processAndExtractFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processAndExtractFile(e.target.files[0]);
    }
  };

  const handleRemoveFile = () => {
    setFile(null);
    setExtractedText('');
    setExtractionStatus('idle');
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleReplaceFile = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleRoleSelect = (role: string) => {
    setTargetRole(role);
    setTargetRoleError(null);
  };

  const handleTargetRoleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setTargetRole(e.target.value);
    if (e.target.value.trim()) {
      setTargetRoleError(null);
    }
  };

  const handleJobDescriptionChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    if (text.length <= 5000) {
      setJobDescription(text);
    }
  };

  // Sync re-scan / incoming analysis data into component state
  useEffect(() => {
    if (currentAnalysis) {
      if (currentAnalysis.resumeFileName && !file) {
        setFile({
          rawFile: currentAnalysis.resumeFile || undefined,
          name: currentAnalysis.resumeFileName,
          type: currentAnalysis.resumeFileType || 'PDF Document',
          size: currentAnalysis.resumeFileSize || '245 KB',
          sizeBytes: 250000,
        });
      }
      if (currentAnalysis.extractedText && !extractedText) {
        setExtractedText(currentAnalysis.extractedText);
        setExtractionStatus('completed');
      }
      if (currentAnalysis.targetRole && !targetRole) {
        setTargetRole(currentAnalysis.targetRole);
      }
      if (currentAnalysis.experienceLevel && experienceLevel === 'Fresher') {
        setExperienceLevel(currentAnalysis.experienceLevel);
      }
      if (currentAnalysis.jobDescription && !jobDescription) {
        setJobDescription(currentAnalysis.jobDescription);
      }
    }
  }, [currentAnalysis]);

  const loadSampleData = () => {
    // Load pre-parsed sample text directly without fabricating a fake PDF blob
    setFile({
      name: 'Shravan_Chaudhary_SWE_Resume.pdf',
      type: 'PDF Document',
      size: '245 KB',
      sizeBytes: 250880,
    });
    setExtractedText(SAMPLE_EXTRACTED_RESUME);
    setExtractionStatus('completed');
    setFileError(null);
    setTargetRole('Software Engineer');
    setTargetRoleError(null);
    setExperienceLevel('Fresher');
    setJobDescription(
      'Looking for a Software Engineer proficient in React, TypeScript, and modern API integration.'
    );
    toast.info('Sample Data Loaded', 'Preloaded Software Engineer demo resume details.');
  };

  // The button should remain disabled until valid resume is selected with extracted text,
  // target job role is entered, and experience level is chosen.
  const isFormValid = Boolean(
    file &&
    extractionStatus === 'completed' &&
    extractedText.trim().length > 0 &&
    targetRole.trim().length > 0 &&
    experienceLevel
  );

  const handleStartAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();

    // Prevent duplicate concurrent submissions
    if (isUploading) return;

    if (!file) {
      setFileError('Please upload a PDF or DOCX resume to analyze.');
      toast.error('Missing File', 'Please upload a PDF or DOCX resume to analyze.');
      return;
    }

    if (extractionStatus !== 'completed' || !extractedText.trim()) {
      const errorMsg =
        fileError ||
        "We couldn't read this resume. Please make sure the file contains selectable text and try again.";
      setFileError(errorMsg);
      toast.error('Resume Text Required', errorMsg);
      return;
    }

    if (!targetRole.trim()) {
      setTargetRoleError('Please enter your target job role.');
      toast.error('Missing Target Role', 'Please enter your target job role.');
      return;
    }

    setIsUploading(true);

    let savedResumeId: string | undefined = currentAnalysis?.resumeId;
    let savedDownloadUrl: string | undefined = currentAnalysis?.downloadUrl;

    try {
      // Persist file and metadata to Firebase Storage & Firestore if authenticated
      if (currentUser) {
        if (file.rawFile) {
          // CASE 1: User uploaded a new real file (PDF or DOCX)
          try {
            toast.info('Uploading...', 'Saving resume to private encrypted session storage...');

            const savedResume = await uploadResume(file.rawFile, {
              targetRole: targetRole.trim(),
              experienceLevel,
              jobDescription: jobDescription.trim() || undefined,
            });

            savedResumeId = savedResume.id;
            savedDownloadUrl = savedResume.downloadUrl || '';
            toast.success('Upload Successful', 'Resume saved securely.');
          } catch (uploadError) {
            const errMsg = uploadError instanceof Error ? uploadError.message : String(uploadError);
            const isHardValidationOrQuotaError =
              /signature|unsupported file format|exceeds|quota|empty|authentication required|permission/i.test(
                errMsg
              );
            if (isHardValidationOrQuotaError) {
              setFileError(errMsg);
              toast.error('Upload Rejected', errMsg);
              return;
            }

            console.warn('[AnalyzePage] Private storage upload unavailable; proceeding with local session:', uploadError);
            // Non-fatal network outage fallback: create explicit local-only record without claiming cloud persistence
            const localResumeId = `local-${Date.now()}`;
            savedResumeId = localResumeId;
            saveLocalResume(currentUser.uid, {
              id: localResumeId,
              userId: currentUser.uid,
              fileName: file.name,
              fileType: file.type,
              fileSize: file.sizeBytes,
              storagePath: '',
              downloadUrl: '',
              targetRole: targetRole.trim(),
              experienceLevel,
              jobDescription: jobDescription.trim(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
            toast.warning(
              'Local Session Only',
              'Private cloud storage is temporarily unreachable; file is not persisted remotely.'
            );
          }
        } else if (savedResumeId) {
          // CASE 2: Re-scanning an existing resume record
          // Never convert extracted text to a fake PDF blob! Preserve the original uploaded file in Storage.
          // Update the target role and criteria on the existing resume record.
          try {
            await updateResume(savedResumeId, {
              targetRole: targetRole.trim(),
              experienceLevel,
              jobDescription: jobDescription.trim() || '',
            });
          } catch (updateErr) {
            console.warn('[AnalyzePage] Resume criteria update note:', updateErr);
          }
        }
      }

      const payload: AnalysisInput = {
        resumeId: savedResumeId,
        previousAnalysisId: currentAnalysis?.previousAnalysisId,
        resumeFile: file.rawFile || null,
        resumeFileName: file.name,
        resumeFileType: file.type,
        resumeFileSize: file.size,
        downloadUrl: savedDownloadUrl,
        targetRole: targetRole.trim(),
        experienceLevel: experienceLevel,
        jobDescription: jobDescription.trim(),
        extractedText: extractedText.trim(),
        characterCount: extractedText.trim().length,
        createdAt: new Date().toISOString(),
      };

      setCurrentAnalysis(payload);
      if (currentUser?.uid && typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem(
            'resumeai_dashboard_session_choice',
            JSON.stringify({ uid: currentUser.uid, mode: 'active' })
          );
        } catch {
          // Ignore storage errors
        }
      }

      navigate('/analyzing', {
        state: payload,
      });
    } catch (err) {
      console.error('[AnalyzePage] Unexpected error during start analysis:', err);
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred. Please try again.';
      setFileError(msg);
      toast.error('Submission Issue', msg);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title="Resume Analyzer"
        description="Upload your resume to check formatting, keyword strength, and overall readiness."
      />

      <form onSubmit={handleStartAnalysis} className="space-y-6">
        {/* Step 1: Upload Resume */}
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-base flex items-center gap-2.5">
                  <span className="flex items-center justify-center w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-semibold shrink-0">
                    1
                  </span>
                  <span>Upload Resume Document</span>
                </CardTitle>
                <CardDescription className="mt-1.5">
                  Supports PDF or DOCX formats (Max 5MB)
                </CardDescription>
              </div>
              <Badge variant="default" size="sm" className="self-start shrink-0">
                Single Column ATS Preferred
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleFileInputChange}
              className="hidden"
              aria-label="Hidden resume file picker"
            />

            {!file ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={handleReplaceFile}
                className={`relative border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${isDragging
                    ? 'border-indigo-500 bg-indigo-50/50'
                    : 'border-slate-300 hover:border-indigo-400 bg-slate-50/50 hover:bg-slate-50'
                  }`}
              >
                <div className="space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      Click to upload or drag and drop
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      PDF, DOCX up to 5 MB
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold">
                    {extractionStatus === 'extracting' || extractionStatus === 'preparing' ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {file.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="text-xs font-semibold text-indigo-700 bg-indigo-100/70 px-2 py-0.5 rounded">
                        {file.type}
                      </span>
                      <span className="text-xs text-slate-500">{file.size}</span>

                      {/* Extraction Status Messaging */}
                      {extractionStatus === 'preparing' && (
                        <span className="text-xs font-medium text-amber-600 flex items-center gap-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Preparing resume...
                        </span>
                      )}

                      {extractionStatus === 'extracting' && (
                        <span className="text-xs font-medium text-indigo-600 flex items-center gap-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Reading your resume...
                        </span>
                      )}

                      {extractionStatus === 'completed' && (
                        <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Resume ready to analyze
                        </span>
                      )}

                      {extractionStatus === 'failed' && (
                        <span className="text-xs font-medium text-rose-600 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Extraction failed
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleReplaceFile}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-indigo-600 hover:bg-indigo-100/80 transition-colors flex items-center gap-1 cursor-pointer"
                    title="Replace file"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Replace</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    aria-label="Remove uploaded file"
                    title="Remove file"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* Extracted Resume Text Review & Inline Editor */}
            {file && extractionStatus === 'completed' && extractedText && (
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditingText(!isEditingText)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 transition-colors text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <Edit3 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>Review & Edit Extracted Resume Text</span>
                    <span className="text-[11px] font-normal text-slate-400">
                      ({extractedText.length} characters)
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-indigo-600 font-medium">
                    <span>{isEditingText ? 'Hide Editor' : 'Edit Text'}</span>
                    {isEditingText ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </div>
                </button>

                {isEditingText && (
                  <div className="mt-3 p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/20 space-y-2 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Refine or fix any extracted bullet points before scanning:</span>
                      <span className="font-mono">{extractedText.length.toLocaleString()} / 50,000 chars</span>
                    </div>
                    <Textarea
                      rows={8}
                      maxLength={50000}
                      value={extractedText}
                      onChange={(e) => setExtractedText(e.target.value.slice(0, 50000))}
                      placeholder="Extracted resume text..."
                      className="font-mono text-xs bg-white text-slate-800 leading-relaxed"
                    />
                    <p className="text-[11px] text-slate-400">
                      Note: Modifying extracted text customizes the content analyzed by the scanner for this evaluation and does not overwrite your original uploaded file.
                    </p>
                  </div>
                )}
              </div>
            )}

            {fileError && (
              <div className="flex items-start gap-2 text-xs font-medium text-rose-600 bg-rose-50/50 p-3 rounded-lg border border-rose-200/60">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fileError}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Step 2: Target Position Information */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2.5">
              <span className="flex items-center justify-center w-6 h-6 rounded-md bg-slate-900 text-white text-xs font-semibold shrink-0">
                2
              </span>
              <span>Target Job Specification</span>
            </CardTitle>
            <CardDescription>
              Tailoring your resume against a specific target role provides accurate match percentages.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Input
                  label="Target Job Role *"
                  placeholder="e.g. Software Engineer"
                  value={targetRole}
                  onChange={handleTargetRoleChange}
                  error={targetRoleError || undefined}
                />

                {/* Role Suggestions */}
                <div className="pt-1">
                  <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">
                    Popular Role Suggestions:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {POPULAR_ROLES.map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => handleRoleSelect(role)}
                        className={`text-xs px-2.5 py-1 rounded-lg transition-all cursor-pointer font-medium ${targetRole === role
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200/60'
                          }`}
                      >
                        {role}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  Experience Level *
                </label>
                <select
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value)}
                  className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                >
                  {EXPERIENCE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 pt-0.5">
                  Calibrates ATS expectations and seniority metrics.
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  Job Description / Requirements (Optional)
                </label>
                <span className="text-xs text-slate-400 font-mono">
                  {jobDescription.length} / 5000
                </span>
              </div>
              <Textarea
                placeholder="Paste the target job description or core skill requirements here for precise keyword gap analysis..."
                rows={4}
                value={jobDescription}
                onChange={handleJobDescriptionChange}
                helperText="Paste the full job post to uncover hard and soft skills requirements (optional)."
              />
            </div>
          </CardContent>
        </Card>

        {/* Action Button Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Info className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>Analysis typically takes under 15 seconds.</span>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              onClick={loadSampleData}
            >
              Load Sample Data
            </Button>

            <Button
              type="submit"
              size="lg"
              disabled={!isFormValid || isUploading}
              isLoading={isUploading}
              className="flex-1 sm:flex-none"
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              {isUploading ? 'Uploading Resume...' : 'Analyze My Resume'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default AnalyzePage;
