/**
 * Client-Side Deterministic ATS Parsing & Normalization Utility
 * 
 * IMPORTANT CONSTRAINTS:
 * - 100% Client-side execution
 * - Zero external API calls
 * - Zero database writes or persistence
 * - Zero logging of personal text content
 * - Purely educational parsing demonstration
 */

export interface ParsedContactInfo {
  name?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  location?: string;
}

export interface DetectedSection {
  id: string;
  name: string;
  standardCategory: string;
  lineIndex: number;
  rawHeading: string;
}

export interface ParsingWarning {
  id: string;
  severity: 'caution' | 'tip';
  title: string;
  message: string;
}

export interface AtsParseResult {
  rawText: string;
  normalizedText: string;
  lineCount: number;
  wordCount: number;
  characterCount: number;
  contactInfo: ParsedContactInfo;
  detectedSections: DetectedSection[];
  standardSectionsFound: string[];
  missingCoreSections: string[];
  warnings: ParsingWarning[];
  hasWarnings: boolean;
}

export const STANDARD_SECTION_CATEGORIES = [
  'Summary',
  'Experience',
  'Education',
  'Skills',
  'Projects',
  'Certifications',
] as const;

/**
 * Normalizes extracted text cleanly like an ATS parser text-stream
 */
export function normalizeAtsText(rawText: string): string {
  if (!rawText) return '';

  return (
    rawText
      // Normalize line endings
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Replace non-breaking spaces and exotic whitespace with standard space
      .replace(/[\u00A0\u1680\u180e\u2000-\u200a\u202f\u205f\u3000\ufeff]/g, ' ')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      // Remove control characters except newline and tab
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      // Trim each line
      .split('\n')
      .map((line) => line.trim())
      // Eliminate runs of empty lines (max 2 consecutive newlines)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * Detects contact information from text using deterministic heuristics
 */
export function extractContactInfo(lines: string[], rawText: string): ParsedContactInfo {
  const result: ParsedContactInfo = {};

  // 1. Email extraction (standard RFC compatible pattern)
  const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i;
  const emailMatch = rawText.match(emailRegex);
  if (emailMatch) {
    result.email = emailMatch[1].toLowerCase();
  }

  // 2. Phone extraction (international, Indian +91, US/Canada, etc.)
  // Patterns like +91 9876543210, (555) 123-4567, +1-555-123-4567, 987-654-3210
  const phoneRegex = /(?:(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{3,5})/g;
  const phoneMatches = rawText.match(phoneRegex);
  if (phoneMatches) {
    for (const match of phoneMatches) {
      const digits = match.replace(/\D/g, '');
      // Valid phone numbers typically contain 10 to 14 digits
      if (digits.length >= 10 && digits.length <= 14) {
        // Exclude dates like 2020-2024 or zip codes
        if (!/^(19|20)\d{2}/.test(match) || digits.length > 8) {
          result.phone = match.trim();
          break;
        }
      }
    }
  }

  // 3. LinkedIn URL / handle extraction
  const linkedinRegex = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:in|pub)\/([a-zA-Z0-9_-]+)/i;
  const linkedinMatch = rawText.match(linkedinRegex);
  if (linkedinMatch) {
    result.linkedin = `linkedin.com/in/${linkedinMatch[1]}`;
  } else if (/linkedin\.com/i.test(rawText)) {
    const looseLiMatch = rawText.match(/(?:linkedin\.com\/[^\s,]+)/i);
    if (looseLiMatch) {
      result.linkedin = looseLiMatch[0];
    }
  }

  // 4. GitHub URL / handle extraction
  const githubRegex = /(?:https?:\/\/)?(?:www\.)?github\.com\/([a-zA-Z0-9_-]+)/i;
  const githubMatch = rawText.match(githubRegex);
  if (githubMatch) {
    result.github = `github.com/${githubMatch[1]}`;
  }

  // 5. Location extraction heuristic (e.g., City, State or Country)
  const locationRegex = /\b([A-Z][a-zA-Z\s.-]+,\s*[A-Z]{2}\b|[A-Z][a-zA-Z\s.-]+,\s*(?:USA|India|United Kingdom|Canada|Germany|Australia|Singapore|Remote)\b)/i;
  const locationMatch = rawText.match(locationRegex);
  if (locationMatch) {
    result.location = locationMatch[0].trim();
  }

  // 6. Name extraction heuristic: check top 4 lines
  // Names are usually 2 to 4 capitalized words without numbers, @, or URLs
  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const candidate = lines[i].trim();
    if (!candidate) continue;

    // Skip if it contains email, url, phone digits, or common labels
    if (
      candidate.includes('@') ||
      candidate.toLowerCase().includes('http') ||
      candidate.toLowerCase().includes('github') ||
      candidate.toLowerCase().includes('linkedin') ||
      candidate.toLowerCase().includes('resume') ||
      candidate.toLowerCase().includes('curriculum') ||
      /\d{3,}/.test(candidate)
    ) {
      continue;
    }

    const words = candidate.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && candidate.length <= 40) {
      // Check that words start with uppercase letters
      const isTitleCased = words.every((w) => /^[A-Z][a-zA-Z'-]*$/.test(w));
      if (isTitleCased) {
        result.name = candidate;
        break;
      }
    }
  }

  return result;
}

/**
 * Section definitions and regexes
 */
const SECTION_MATCHERS: Array<{
  category: string;
  regex: RegExp;
}> = [
  {
    category: 'Summary',
    regex: /^(?:professional\s+)?(?:summary|profile|about\s+me|overview|executive\s+summary|career\s+objective|objective)$/i,
  },
  {
    category: 'Experience',
    regex: /^(?:work\s+|professional\s+|relevant\s+)?(?:experience|employment|work\s+history|career\s+history)$/i,
  },
  {
    category: 'Education',
    regex: /^(?:education|academic\s+background|academic\s+credentials|qualifications)$/i,
  },
  {
    category: 'Skills',
    regex: /^(?:technical\s+|core\s+|key\s+)?(?:skills|competencies|technologies|proficiencies|tools\s+&\s+technologies)$/i,
  },
  {
    category: 'Projects',
    regex: /^(?:projects|personal\s+projects|key\s+projects|academic\s+projects|selected\s+projects)$/i,
  },
  {
    category: 'Certifications',
    regex: /^(?:certifications|licenses|credentials|training\s+&\s+certifications|professional\s+certifications)$/i,
  },
  {
    category: 'Awards',
    regex: /^(?:awards|achievements|honors|publications|extracurricular)$/i,
  },
];

/**
 * Detects resume sections from line-by-line text
 */
export function detectSections(lines: string[]): DetectedSection[] {
  const detected: DetectedSection[] = [];
  const seenCategories = new Set<string>();

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.length > 50) continue;

    // Clean punctuation from heading line for matching
    const cleanHeading = rawLine.replace(/[:\-_#=*]+$/g, '').trim();

    for (const matcher of SECTION_MATCHERS) {
      if (matcher.regex.test(cleanHeading)) {
        if (!seenCategories.has(matcher.category)) {
          seenCategories.add(matcher.category);
          detected.push({
            id: `sec-${idx}-${matcher.category.toLowerCase()}`,
            name: matcher.category,
            standardCategory: matcher.category,
            lineIndex: idx + 1,
            rawHeading: rawLine,
          });
        }
        break;
      }
    }
  }

  return detected;
}

/**
 * Evaluates advisory warnings about structure and machine readability
 */
export function generateParsingWarnings(
  rawText: string,
  lines: string[],
  contactInfo: ParsedContactInfo,
  detectedSections: DetectedSection[]
): ParsingWarning[] {
  const warnings: ParsingWarning[] = [];

  // 1. Missing Core Sections Check (Experience, Education, Skills)
  const categories = detectedSections.map((s) => s.standardCategory);
  const missingCore: string[] = [];
  if (!categories.includes('Experience')) missingCore.push('Work Experience');
  if (!categories.includes('Education')) missingCore.push('Education');
  if (!categories.includes('Skills')) missingCore.push('Skills');

  if (missingCore.length > 0) {
    warnings.push({
      id: 'missing-sections',
      severity: 'caution',
      title: `Unrecognized Standard Heading: ${missingCore.join(', ')}`,
      message:
        'Standard ATS parsers search for explicit section titles (e.g., "Experience", "Education", "Skills"). If you used creative headings like "My Journey" or combined sections, the parser may misfile your entries.',
    });
  }

  // 2. Contact Information Completeness
  if (!contactInfo.email) {
    warnings.push({
      id: 'missing-email',
      severity: 'caution',
      title: 'Email Address Not Detected',
      message:
        'No standard email address could be extracted from plain text. Ensure your email is written as plain text rather than inside an image, icon-link, or header margin.',
    });
  }

  if (!contactInfo.phone) {
    warnings.push({
      id: 'missing-phone',
      severity: 'tip',
      title: 'Phone Number Not Detected',
      message:
        'No clear telephone number was identified. Ensure your phone number uses standard digits and spacing (e.g., +1 555-123-4567 or +91 98765 43210).',
    });
  }

  // 3. Excessive Non-Standard Symbols & Emojis
  // Check for emojis, dingbats, unusual decorative symbols
  const unusualSymbolsRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E0}-\u{1F1FF}★☆♦✦➔➤✔✕✓✖]/gu;
  const symbolMatches = rawText.match(unusualSymbolsRegex);
  if (symbolMatches && symbolMatches.length > 4) {
    warnings.push({
      id: 'excessive-symbols',
      severity: 'caution',
      title: 'Decorative Icons or Emojis Detected',
      message: `Found ${symbolMatches.length} decorative symbols or emojis. While modern PDF viewers render these cleanly, legacy ATS parsers may convert emojis to corrupted strings (like "??" or ) that garble keywords.`,
    });
  }

  // 4. Extremely Long Lines (>220 characters without natural breaks)
  const longLines = lines.filter((l) => l.trim().length > 220);
  if (longLines.length > 2) {
    warnings.push({
      id: 'long-lines',
      severity: 'tip',
      title: 'Unusually Long Text Blocks Detected',
      message:
        'Several text lines exceed 220 characters without breaks. This frequently occurs when multi-column tables or text boxes are stripped, causing adjacent columns to be merged horizontally into a single run-on sentence.',
    });
  }

  // 5. Dense Paragraph Block Check (lack of bullet points)
  const bulletCount = (rawText.match(/^[\s]*[•\-\*–]\s+/gm) || []).length;
  if (lines.length > 25 && bulletCount < 3) {
    warnings.push({
      id: 'low-bullet-count',
      severity: 'tip',
      title: 'Few or No Bullet Points Identified',
      message:
        'Text appears to rely on dense paragraphs rather than structured bullet points. ATS parsers and human recruiters both process bulleted achievement lists with significantly higher accuracy.',
    });
  }

  return warnings;
}

/**
 * Main parse runner for the ATS Parsing Tester
 */
export function parseResumeText(rawInput: string): AtsParseResult {
  const normalized = normalizeAtsText(rawInput);
  const lines = normalized ? normalized.split('\n') : [];

  const contactInfo = extractContactInfo(lines, normalized);
  const detectedSections = detectSections(lines);

  const foundCategories = Array.from(new Set(detectedSections.map((s) => s.standardCategory)));
  const missingCore = STANDARD_SECTION_CATEGORIES.filter(
    (cat) => !foundCategories.includes(cat) && ['Experience', 'Education', 'Skills'].includes(cat)
  );

  const warnings = rawInput.trim()
    ? generateParsingWarnings(rawInput, lines, contactInfo, detectedSections)
    : [];

  const wordCount = normalized
    ? normalized.split(/\s+/).filter((w) => w.length > 0).length
    : 0;

  return {
    rawText: rawInput,
    normalizedText: normalized,
    lineCount: lines.length,
    wordCount,
    characterCount: normalized.length,
    contactInfo,
    detectedSections,
    standardSectionsFound: foundCategories,
    missingCoreSections: missingCore,
    warnings,
    hasWarnings: warnings.length > 0,
  };
}
