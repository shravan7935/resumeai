export interface DeterministicResumeSignals {
  wordCount: number;
  charCount: number;
  contactInfo: {
    hasEmail: boolean;
    hasPhone: boolean;
    hasProfileLink: boolean;
    score: number;
  };
  detectedSections: {
    summary: boolean;
    skills: boolean;
    experience: boolean;
    projects: boolean;
    education: boolean;
    certifications: boolean;
    achievements: boolean;
  };
  sectionCount: number;
  quantifiedMetricsCount: number;
  bulletCount: number;
  matchedKeywords: string[];
  missingKeywordsSample: string[];
  deterministicAtsScore: number;
  deterministicKeywordScore: number;
}

export interface HybridAtsBreakdown {
  deterministicAtsScore: number;
  aiContextualAtsScore: number;
  hybridAtsScore: number;
  deterministicKeywordScore: number;
  aiKeywordScore: number;
  hybridKeywordScore: number;
  weights: {
    deterministic: number;
    ai: number;
  };
  detectedSections: DeterministicResumeSignals['detectedSections'];
  contactInfo: DeterministicResumeSignals['contactInfo'];
  quantifiedMetricsCount: number;
  bulletCount: number;
  matchedKeywords: string[];
  methodology: string;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'will', 'have',
  'are', 'was', 'were', 'been', 'being', 'about', 'into', 'over', 'such', 'more',
  'work', 'role', 'team', 'using', 'used', 'experience', 'years', 'year', 'strong',
  'good', 'skills', 'ability', 'knowledge', 'understanding', 'required', 'preferred',
  'looking', 'candidate', 'developer', 'engineer', 'software', 'fresher', 'entry',
]);

const ROLE_DEFAULT_KEYWORDS: Array<{ match: RegExp; keywords: string[] }> = [
  {
    match: /full\s*stack/i,
    keywords: [
      'react', 'typescript', 'javascript', 'node.js', 'express', 'html', 'css',
      'sql', 'mongodb', 'postgresql', 'rest', 'api', 'git', 'docker', 'testing',
    ],
  },
  {
    match: /front\s*end/i,
    keywords: [
      'react', 'typescript', 'javascript', 'html', 'css', 'tailwind', 'next.js',
      'redux', 'vite', 'accessibility', 'responsive', 'testing', 'git',
    ],
  },
  {
    match: /back\s*end/i,
    keywords: [
      'node.js', 'python', 'java', 'sql', 'postgresql', 'mongodb', 'redis',
      'rest', 'api', 'docker', 'authentication', 'microservices', 'git', 'testing',
    ],
  },
];

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function extractTargetKeywords(targetRole: string, jobDescription?: string): string[] {
  const jdText = (jobDescription || '').trim();
  if (jdText.length >= 20) {
    const tokens = jdText
      .toLowerCase()
      .split(/[^a-z0-9.+#/-]+/)
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
    const unique: string[] = [];
    for (const token of tokens) {
      if (!unique.includes(token)) {
        unique.push(token);
      }
      if (unique.length >= 20) break;
    }
    if (unique.length > 0) return unique;
  }

  for (const preset of ROLE_DEFAULT_KEYWORDS) {
    if (preset.match.test(targetRole)) {
      return preset.keywords;
    }
  }

  const roleTokens = targetRole
    .toLowerCase()
    .split(/[^a-z0-9.+#/-]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  return roleTokens.length > 0 ? roleTokens : ['git', 'api', 'testing', 'sql'];
}

/**
 * Computes fast, purely deterministic resume ATS and keyword signals directly from extracted text.
 */
export function extractDeterministicResumeSignals(params: {
  resumeText: string;
  targetRole: string;
  jobDescription?: string;
}): DeterministicResumeSignals {
  const text = params.resumeText || '';
  const lower = text.toLowerCase();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hasEmail = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(text);
  const hasPhone = /(?:\+?\d[\d\s()-]{7,}\d)/.test(text);
  const hasProfileLink = /(?:github\.com|linkedin\.com|https?:\/\/|portfolio)/i.test(text);

  const contactScore =
    (hasEmail ? 40 : 0) + (hasPhone ? 30 : 0) + (hasProfileLink ? 30 : 0);

  const detectedSections = {
    summary: /(?:^|\n)\s*(?:summary|profile|objective|about me)\b/i.test(text),
    skills: /\b(?:technical skills|skills|core competencies|tech stack|technologies)\b/i.test(text),
    experience: /\b(?:experience|work history|employment|internship|internships)\b/i.test(text),
    projects: /\b(?:projects|personal projects|academic projects|key projects)\b/i.test(text),
    education: /\b(?:education|academic|university|college|b\.tech|bachelor|master|degree)\b/i.test(text),
    certifications: /\b(?:certifications|certificates|licenses|courses)\b/i.test(text),
    achievements: /\b(?:achievements|awards|honors|publications|hackathon)\b/i.test(text),
  };

  const sectionCount = Object.values(detectedSections).filter(Boolean).length;

  const quantifiedMatches =
    text.match(
      /\b\d+(?:\.\d+)?%|\b\d+x\b|\$\d[\d,.]*|\b\d+\+?(?=\s)(?:\s+[a-z]+)?\s+(?:ms|s|sec|seconds|users|clients|requests|apis|projects|months|years)\b/gi
    ) || [];
  const quantifiedMetricsCount = quantifiedMatches.length;

  const bulletCount = lines.filter((l) => /^(?:[•\-*◦▪]|(?:\d+\.))\s+/.test(l)).length;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  const targetKeywords = extractTargetKeywords(params.targetRole, params.jobDescription);
  const matchedKeywords = targetKeywords.filter((kw) => lower.includes(kw.toLowerCase()));
  const missingKeywordsSample = targetKeywords.filter((kw) => !lower.includes(kw.toLowerCase())).slice(0, 8);

  const deterministicKeywordScore =
    targetKeywords.length > 0
      ? clampScore((matchedKeywords.length / targetKeywords.length) * 100)
      : 50;

  // Deterministic ATS Score (0-100):
  // - Contact signals: 20 pts
  // - Core sections present (up to 5 weighted sections): 35 pts
  // - Structure & readability (word count sweet spot + bullet formatting + metrics): 25 pts
  // - Keyword match alignment: 20 pts
  const contactPoints = (contactScore / 100) * 20;
  const coreSectionsPresent = [
    detectedSections.skills,
    detectedSections.experience || detectedSections.projects,
    detectedSections.education,
    detectedSections.summary,
    detectedSections.certifications || detectedSections.achievements,
  ].filter(Boolean).length;
  const sectionPoints = (coreSectionsPresent / 5) * 35;

  const lengthPoints = wordCount >= 180 ? 10 : wordCount >= 80 ? 6 : 2;
  const bulletPoints = bulletCount >= 5 ? 8 : bulletCount >= 2 ? 5 : 2;
  const metricPoints = quantifiedMetricsCount >= 3 ? 7 : quantifiedMetricsCount >= 1 ? 4 : 1;
  const readabilityPoints = lengthPoints + bulletPoints + metricPoints;

  const keywordPoints = (deterministicKeywordScore / 100) * 20;

  const deterministicAtsScore = clampScore(
    contactPoints + sectionPoints + readabilityPoints + keywordPoints
  );

  return {
    wordCount,
    charCount: text.length,
    contactInfo: {
      hasEmail,
      hasPhone,
      hasProfileLink,
      score: contactScore,
    },
    detectedSections,
    sectionCount,
    quantifiedMetricsCount,
    bulletCount,
    matchedKeywords,
    missingKeywordsSample,
    deterministicAtsScore,
    deterministicKeywordScore,
  };
}

/**
 * Combines deterministic heuristics with Gemini contextual scoring using a documented weighted model.
 * Normalized to 0-100 without claiming parity with any specific third-party ATS product.
 */
export function computeHybridAtsBreakdown(params: {
  signals: DeterministicResumeSignals;
  aiAtsScore: number;
  aiKeywordScore: number;
}): HybridAtsBreakdown {
  const detWeight = 0.35;
  const aiWeight = 0.65;
  const aiAts = clampScore(params.aiAtsScore);
  const aiKw = clampScore(params.aiKeywordScore);

  const hybridAtsScore = clampScore(
    params.signals.deterministicAtsScore * detWeight + aiAts * aiWeight
  );
  const hybridKeywordScore = clampScore(
    params.signals.deterministicKeywordScore * 0.4 + aiKw * 0.6
  );

  return {
    deterministicAtsScore: params.signals.deterministicAtsScore,
    aiContextualAtsScore: aiAts,
    hybridAtsScore,
    deterministicKeywordScore: params.signals.deterministicKeywordScore,
    aiKeywordScore: aiKw,
    hybridKeywordScore,
    weights: {
      deterministic: detWeight,
      ai: aiWeight,
    },
    detectedSections: params.signals.detectedSections,
    contactInfo: params.signals.contactInfo,
    quantifiedMetricsCount: params.signals.quantifiedMetricsCount,
    bulletCount: params.signals.bulletCount,
    matchedKeywords: params.signals.matchedKeywords,
    methodology:
      'Hybrid compatibility estimate combining deterministic resume structure/keyword checks (35%–40%) and AI contextual evaluation (60%–65%), normalized 0–100. Not a proprietary score from any specific ATS platform.',
  };
}
