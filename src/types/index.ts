export interface NavItem {
  name: string;
  href: string;
  iconName: string;
  badge?: string;
  isExternal?: boolean;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  initials: string;
  avatarUrl?: string;
  targetRole?: string;
  university?: string;
  graduationYear?: string;
}

export interface UserProfileData {
  uid: string;
  displayName: string;
  name?: string;
  email: string;
  photoURL?: string;
  provider?: string;
  targetRole?: string;
  experienceLevel?: string;
  university?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface Analysis {
  id: string;
  userId: string;
  resumeId?: string;
  previousAnalysisId?: string;
  sourceAnalysisId?: string;
  resumeFileName: string;
  resumeFileType?: string;
  resumeFileSize?: string;
  downloadUrl?: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  jobDescriptionProvided?: boolean;
  extractedText?: string;

  overallScore: number;
  atsScore: number;
  contentScore?: number;
  skillsScore?: number;
  experienceScore?: number;
  formattingScore?: number;
  keywordScore?: number;
  roleMatchScore?: number;

  summary: string;

  strengths: AnalysisStrength[];
  weaknesses: AnalysisWeakness[];
  missingSkills: MissingSkill[];
  missingKeywords: MissingKeyword[];
  recommendations: AnalysisRecommendation[];
  jobReadiness: JobReadiness;
  matchedSkills?: string[];
  topStrengths?: string[];
  topImprovements?: string[];

  status: AnalysisStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResumeAnalysisSummary {
  id: string;
  fileName: string;
  targetJobTitle: string;
  overallScore: number;
  atsScore: number;
  skillsScore: number;
  experienceScore: number;
  formatScore: number;
  analysisDate: string;
  status: AnalysisStatus;
  matchedKeywordsCount: number;
  totalKeywordsCount: number;
  topStrengths: string[];
  topImprovements: string[];
}

export interface JobMatchItem {
  id: string;
  jobTitle: string;
  company: string;
  location: string;
  matchPercentage: number;
  missingSkills: string[];
  matchedSkills: string[];
  postedDate: string;
  salaryRange?: string;
}

export interface AnalysisStrength {
  title: string;
  description: string;
  impact: string;
}

export interface AnalysisWeakness {
  title: string;
  description: string;
  impact: string;
  recommendation: string;
}

export interface MissingSkill {
  skill: string;
  importance: string;
  reason: string;
}

export interface MissingKeyword {
  keyword: string;
  importance: string;
  reason: string;
}

export interface AnalysisRecommendation {
  title: string;
  description: string;
  impact: string;
  category: string;
  suggestedAction: string;
}

export interface JobReadiness {
  level: 'Strong' | 'Good' | 'Needs Improvement' | 'Not Ready' | string;
  summary: string;
}

export interface ResumeAnalysis {
  id?: string;
  fileName?: string;
  targetRole?: string;
  experienceLevel?: string;
  jobDescription?: string;
  createdAt?: string;

  overallScore: number;
  atsScore: number;
  contentScore: number;
  skillsScore: number;
  experienceScore: number;
  formattingScore: number;
  keywordScore: number;
  roleMatchScore: number;

  summary: string;

  strengths: AnalysisStrength[];
  weaknesses: AnalysisWeakness[];
  missingSkills: MissingSkill[];
  missingKeywords: MissingKeyword[];
  recommendations: AnalysisRecommendation[];
  jobReadiness: JobReadiness;
  matchedSkills?: string[];
}

export interface Resume {
  id: string;
  userId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  storagePath: string;
  downloadUrl: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  deletedAt?: string | unknown;
  createdAt?: string | unknown;
  updatedAt?: string | unknown;
}

export interface AnalysisInput {
  resumeId?: string;
  previousAnalysisId?: string;
  resumeFile?: File | null;
  resumeFileName: string;
  resumeFileType: string;
  resumeFileSize: string;
  downloadUrl?: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  extractedText?: string;
  characterCount?: number;
  createdAt?: string;
}

export type ExtractionStatus =
  | 'idle'
  | 'preparing'
  | 'extracting'
  | 'completed'
  | 'failed';

export interface ExtractionResult {
  success: boolean;
  text: string;
  characterCount: number;
  error?: string;
  isImageBased?: boolean;
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  type: ToastType;
  duration?: number;
}

export interface MatchingSkill {
  skill: string;
  importance: string;
  evidence: string;
}

export interface KeywordItem {
  keyword: string;
  importance: string;
  reason: string;
}

export interface KeywordMatch {
  matchedKeywords: KeywordItem[];
  missingKeywords: KeywordItem[];
}

export interface ExperienceMatch {
  score: number;
  assessment: string;
}

export interface ResponsibilityMatchItem {
  responsibility: string;
  assessment: string;
}

export interface ResponsibilityMatch {
  matched: ResponsibilityMatchItem[];
  gaps: ResponsibilityMatchItem[];
}

export interface EducationMatch {
  score: number | null;
  assessment: string;
  gaps: string[];
}

export interface JobMatchRecommendation {
  title: string;
  description: string;
  impact: string;
  category: 'Skills' | 'Keywords' | 'Experience' | 'Projects' | 'Summary' | 'ATS' | string;
  suggestedAction: string;
}

export interface JobMatchResult {
  id?: string;
  userId?: string;
  resumeId: string;
  resumeFileName: string;
  targetRole?: string;
  jobDescription: string;
  matchScore: number;
  summary: string;
  matchingSkills: MatchingSkill[];
  missingSkills: MissingSkill[];
  keywordMatch: KeywordMatch;
  experienceMatch: ExperienceMatch;
  responsibilityMatch: ResponsibilityMatch;
  educationMatch: EducationMatch;
  recommendations: JobMatchRecommendation[];
  readinessLevel: 'Strong Match' | 'Good Match' | 'Partial Match' | 'Low Match' | string;
  readinessSummary: string;
  createdAt?: string | unknown;
  updatedAt?: string | unknown;
}

export interface JobMatchInput {
  resumeId: string;
  resumeFileName?: string;
  targetRole?: string;
  jobDescription: string;
  resumeText?: string;
}

export type RecommendationPriority = 'High' | 'Medium' | 'Low';
export type RecommendationEffort = 'Quick Win' | 'High Effort';
export type RecommendationStatus = 'not_started' | 'completed';

export interface RecommendationAction {
  id: string;
  userId: string;
  analysisId: string;
  title: string;
  category: string;
  priority: RecommendationPriority;
  effort: RecommendationEffort;
  problem: string;
  whyItMatters: string;
  suggestedAction: string;
  status: RecommendationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BulletRewriteRequest {
  bullet: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
}

export interface BulletRewriteFormula {
  accomplishment: string;
  measurement: string;
  method: string;
}

export interface BulletRewriteResult {
  rewrittenBullet: string;
  formula: BulletRewriteFormula;
  improvements: string[];
  metricSuggestion: string;
}

export type ActionVerbCategory =
  | 'All'
  | 'Leadership'
  | 'Engineering'
  | 'Data'
  | 'Marketing'
  | 'Product'
  | 'Design'
  | 'Operations';

export interface ActionVerb {
  verb: string;
  category: ActionVerbCategory;
  description: string;
  roleAlignment?: string[];
}

export type CoverLetterTone = 'Formal' | 'Confident' | 'Conversational' | 'Technical';

export interface CoverLetterRequest {
  resumeId: string;
  jobMatchId?: string;
  targetRole?: string;
  jobDescription: string;
  resumeText: string;
  tone?: CoverLetterTone;
  recipientName?: string;
  companyName?: string;
  customNotes?: string;
  candidateName?: string;
}

export interface CoverLetterResult {
  recipient: string;
  company: string | null;
  role: string;
  letterBody: string;
  highlightsUsed: string[];
  toneApplied: CoverLetterTone;
  wordCount: number;
  candidateName?: string;
}

export interface SavedCoverLetter {
  id?: string;
  userId?: string;
  resumeId: string;
  resumeFileName?: string;
  jobMatchId?: string;
  analysisId?: string;
  targetRole: string;
  companyName?: string;
  recipientName?: string;
  tone: CoverLetterTone;
  letterBody: string;
  highlightsUsed: string[];
  wordCount: number;
  customNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}


