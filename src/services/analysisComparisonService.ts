import { getAnalysis } from './analysisService';
import {
  Analysis,
  MissingSkill,
  MissingKeyword,
  AnalysisStrength,
  AnalysisWeakness,
} from '../types';

export interface ScoreDelta {
  before: number;
  after: number;
  delta: number;
  direction: 'improved' | 'declined' | 'unchanged';
}

export interface SubscoreDelta {
  key: string;
  label: string;
  before: number;
  after: number;
  delta: number;
  direction: 'improved' | 'declined' | 'unchanged';
}

export interface SkillsDiff {
  resolvedSkills: string[];
  newlyMatchedSkills: string[];
  persistentMissingSkills: MissingSkill[];
  newlyMissingSkills: MissingSkill[];
}

export interface KeywordsDiff {
  resolvedKeywords: string[];
  persistentMissingKeywords: MissingKeyword[];
  newlyMissingKeywords: MissingKeyword[];
}

export interface StrengthsWeaknessesDiff {
  resolvedWeaknesses: AnalysisWeakness[];
  persistentWeaknesses: AnalysisWeakness[];
  newWeaknesses: AnalysisWeakness[];
  newStrengths: AnalysisStrength[];
  retainedStrengths: AnalysisStrength[];
}

export interface ReadinessChange {
  before: string;
  after: string;
  direction: 'improved' | 'declined' | 'unchanged';
}

export interface ComparisonResult {
  before: Analysis;
  after: Analysis;
  isChronological: boolean;
  timeBetweenDays: number;
  overallScoreDelta: ScoreDelta;
  atsScoreDelta: ScoreDelta;
  subscoreDeltas: SubscoreDelta[];
  skillsDiff: SkillsDiff;
  keywordsDiff: KeywordsDiff;
  strengthsWeaknessesDiff: StrengthsWeaknessesDiff;
  readinessChange: ReadinessChange;
  summaryVerdict: string;
  keyHighlights: string[];
}

/**
 * Extracts a numeric timestamp from Firestore Timestamp or string date.
 */
export function getTimestamp(dateVal: unknown): number {
  if (!dateVal) return 0;
  if (
    typeof dateVal === 'object' &&
    dateVal !== null &&
    'toDate' in dateVal &&
    typeof (dateVal as { toDate: () => Date }).toDate === 'function'
  ) {
    return (dateVal as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof dateVal === 'string' || typeof dateVal === 'number') {
    const parsed = new Date(dateVal).getTime();
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

/**
 * Calculates delta between two numbers.
 */
function computeScoreDelta(before: number = 0, after: number = 0): ScoreDelta {
  const b = Math.round(before);
  const a = Math.round(after);
  const delta = a - b;
  let direction: 'improved' | 'declined' | 'unchanged' = 'unchanged';
  if (delta > 0) direction = 'improved';
  else if (delta < 0) direction = 'declined';

  return {
    before: b,
    after: a,
    delta,
    direction,
  };
}

/**
 * Normalizes text for comparison (lowercased, trimmed).
 */
function normalizeKey(str: string): string {
  return (str || '').toLowerCase().trim();
}

/**
 * Compare skills between before and after analyses.
 */
export function compareSkills(before: Analysis, after: Analysis): SkillsDiff {
  const beforeMissingMap = new Map<string, MissingSkill>();
  (before.missingSkills || []).forEach((s) => {
    if (s && s.skill) {
      beforeMissingMap.set(normalizeKey(s.skill), s);
    }
  });

  const afterMissingMap = new Map<string, MissingSkill>();
  (after.missingSkills || []).forEach((s) => {
    if (s && s.skill) {
      afterMissingMap.set(normalizeKey(s.skill), s);
    }
  });

  const beforeMatchedSet = new Set<string>(
    (before.matchedSkills || []).map((s) => normalizeKey(s))
  );
  const afterMatched = after.matchedSkills || [];

  // 1. Resolved skills: missing in before, but NOT missing in after
  const resolvedSkills: string[] = [];
  beforeMissingMap.forEach((missingSkillObj, key) => {
    if (!afterMissingMap.has(key)) {
      resolvedSkills.push(missingSkillObj.skill);
    }
  });

  // 2. Newly matched skills: matched in after, not previously in before matched
  const newlyMatchedSkills: string[] = [];
  afterMatched.forEach((skillName) => {
    const key = normalizeKey(skillName);
    if (key && !beforeMatchedSet.has(key)) {
      newlyMatchedSkills.push(skillName);
    }
  });

  // 3. Persistent missing skills: missing in both
  const persistentMissingSkills: MissingSkill[] = [];
  afterMissingMap.forEach((missingSkillObj, key) => {
    if (beforeMissingMap.has(key)) {
      persistentMissingSkills.push(missingSkillObj);
    }
  });

  // 4. Newly missing skills: missing in after, but was NOT missing in before
  const newlyMissingSkills: MissingSkill[] = [];
  afterMissingMap.forEach((missingSkillObj, key) => {
    if (!beforeMissingMap.has(key)) {
      newlyMissingSkills.push(missingSkillObj);
    }
  });

  return {
    resolvedSkills,
    newlyMatchedSkills,
    persistentMissingSkills,
    newlyMissingSkills,
  };
}

/**
 * Compare keywords between before and after analyses.
 */
export function compareKeywords(before: Analysis, after: Analysis): KeywordsDiff {
  const beforeMissingMap = new Map<string, MissingKeyword>();
  (before.missingKeywords || []).forEach((k) => {
    if (k && k.keyword) {
      beforeMissingMap.set(normalizeKey(k.keyword), k);
    }
  });

  const afterMissingMap = new Map<string, MissingKeyword>();
  (after.missingKeywords || []).forEach((k) => {
    if (k && k.keyword) {
      afterMissingMap.set(normalizeKey(k.keyword), k);
    }
  });

  const resolvedKeywords: string[] = [];
  beforeMissingMap.forEach((keywordObj, key) => {
    if (!afterMissingMap.has(key)) {
      resolvedKeywords.push(keywordObj.keyword);
    }
  });

  const persistentMissingKeywords: MissingKeyword[] = [];
  afterMissingMap.forEach((keywordObj, key) => {
    if (beforeMissingMap.has(key)) {
      persistentMissingKeywords.push(keywordObj);
    }
  });

  const newlyMissingKeywords: MissingKeyword[] = [];
  afterMissingMap.forEach((keywordObj, key) => {
    if (!beforeMissingMap.has(key)) {
      newlyMissingKeywords.push(keywordObj);
    }
  });

  return {
    resolvedKeywords,
    persistentMissingKeywords,
    newlyMissingKeywords,
  };
}

/**
 * Compare strengths and weaknesses.
 */
export function compareStrengthsWeaknesses(
  before: Analysis,
  after: Analysis
): StrengthsWeaknessesDiff {
  const beforeWeaknessMap = new Map<string, AnalysisWeakness>();
  (before.weaknesses || []).forEach((w) => {
    if (w && w.title) {
      beforeWeaknessMap.set(normalizeKey(w.title), w);
    }
  });

  const afterWeaknessMap = new Map<string, AnalysisWeakness>();
  (after.weaknesses || []).forEach((w) => {
    if (w && w.title) {
      afterWeaknessMap.set(normalizeKey(w.title), w);
    }
  });

  const resolvedWeaknesses: AnalysisWeakness[] = [];
  beforeWeaknessMap.forEach((w, key) => {
    if (!afterWeaknessMap.has(key)) {
      resolvedWeaknesses.push(w);
    }
  });

  const persistentWeaknesses: AnalysisWeakness[] = [];
  afterWeaknessMap.forEach((w, key) => {
    if (beforeWeaknessMap.has(key)) {
      persistentWeaknesses.push(w);
    }
  });

  const newWeaknesses: AnalysisWeakness[] = [];
  afterWeaknessMap.forEach((w, key) => {
    if (!beforeWeaknessMap.has(key)) {
      newWeaknesses.push(w);
    }
  });

  const beforeStrengthTitles = new Set(
    (before.strengths || []).map((s) => normalizeKey(s.title))
  );

  const newStrengths: AnalysisStrength[] = [];
  const retainedStrengths: AnalysisStrength[] = [];

  (after.strengths || []).forEach((s) => {
    const key = normalizeKey(s.title);
    if (beforeStrengthTitles.has(key)) {
      retainedStrengths.push(s);
    } else {
      newStrengths.push(s);
    }
  });

  return {
    resolvedWeaknesses,
    persistentWeaknesses,
    newWeaknesses,
    newStrengths,
    retainedStrengths,
  };
}

/**
 * Compares job readiness level hierarchy.
 */
const READINESS_RANKS: Record<string, number> = {
  'not ready': 1,
  'needs improvement': 2,
  'good': 3,
  'strong': 4,
};

export function compareReadiness(beforeLevel?: string, afterLevel?: string): ReadinessChange {
  const bStr = (beforeLevel || 'Needs Improvement').trim();
  const aStr = (afterLevel || 'Needs Improvement').trim();

  const bRank = READINESS_RANKS[normalizeKey(bStr)] || 2;
  const aRank = READINESS_RANKS[normalizeKey(aStr)] || 2;

  let direction: 'improved' | 'declined' | 'unchanged' = 'unchanged';
  if (aRank > bRank) direction = 'improved';
  else if (aRank < bRank) direction = 'declined';

  return {
    before: bStr,
    after: aStr,
    direction,
  };
}

/**
 * Pure function to calculate dynamic comparison diff between two analyses.
 */
export function calculateComparison(
  beforeAnalysis: Analysis,
  afterAnalysis: Analysis
): ComparisonResult {
  const beforeTime = getTimestamp(beforeAnalysis.createdAt);
  const afterTime = getTimestamp(afterAnalysis.createdAt);
  const isChronological = afterTime >= beforeTime;
  const timeBetweenMs = Math.abs(afterTime - beforeTime);
  const timeBetweenDays = Math.round(timeBetweenMs / (1000 * 60 * 60 * 24));

  const overallScoreDelta = computeScoreDelta(
    beforeAnalysis.overallScore,
    afterAnalysis.overallScore
  );
  const atsScoreDelta = computeScoreDelta(
    beforeAnalysis.atsScore,
    afterAnalysis.atsScore
  );

  // Subscore deltas
  const subscores: { key: string; label: string; b?: number; a?: number }[] = [
    {
      key: 'contentScore',
      label: 'Content & Impact',
      b: beforeAnalysis.contentScore,
      a: afterAnalysis.contentScore,
    },
    {
      key: 'skillsScore',
      label: 'Skills & Competencies',
      b: beforeAnalysis.skillsScore,
      a: afterAnalysis.skillsScore,
    },
    {
      key: 'experienceScore',
      label: 'Work Experience',
      b: beforeAnalysis.experienceScore,
      a: afterAnalysis.experienceScore,
    },
    {
      key: 'formattingScore',
      label: 'ATS Formatting',
      b: beforeAnalysis.formattingScore,
      a: afterAnalysis.formattingScore,
    },
    {
      key: 'keywordScore',
      label: 'Keyword Match',
      b: beforeAnalysis.keywordScore,
      a: afterAnalysis.keywordScore,
    },
    {
      key: 'roleMatchScore',
      label: 'Target Role Alignment',
      b: beforeAnalysis.roleMatchScore,
      a: afterAnalysis.roleMatchScore,
    },
  ];

  const subscoreDeltas: SubscoreDelta[] = [];
  subscores.forEach((item) => {
    // Only include if at least one analysis has this score
    if (item.b !== undefined || item.a !== undefined) {
      const bVal = item.b ?? 0;
      const aVal = item.a ?? 0;
      const sDelta = computeScoreDelta(bVal, aVal);
      subscoreDeltas.push({
        key: item.key,
        label: item.label,
        before: sDelta.before,
        after: sDelta.after,
        delta: sDelta.delta,
        direction: sDelta.direction,
      });
    }
  });

  const skillsDiff = compareSkills(beforeAnalysis, afterAnalysis);
  const keywordsDiff = compareKeywords(beforeAnalysis, afterAnalysis);
  const strengthsWeaknessesDiff = compareStrengthsWeaknesses(
    beforeAnalysis,
    afterAnalysis
  );
  const readinessChange = compareReadiness(
    beforeAnalysis.jobReadiness?.level,
    afterAnalysis.jobReadiness?.level
  );

  // Generate strictly factual highlights based on data
  const keyHighlights: string[] = [];

  if (overallScoreDelta.delta > 0) {
    keyHighlights.push(
      `Overall resume score gained +${overallScoreDelta.delta} points (now ${overallScoreDelta.after}/100).`
    );
  } else if (overallScoreDelta.delta < 0) {
    keyHighlights.push(
      `Overall score shifted by ${overallScoreDelta.delta} points from ${overallScoreDelta.before} to ${overallScoreDelta.after}/100.`
    );
  } else {
    keyHighlights.push(
      `Overall resume score remained steady at ${overallScoreDelta.after}/100.`
    );
  }

  if (atsScoreDelta.delta > 0) {
    keyHighlights.push(
      `ATS compatibility increased by +${atsScoreDelta.delta}% to reach ${atsScoreDelta.after}%.`
    );
  } else if (atsScoreDelta.delta < 0) {
    keyHighlights.push(
      `ATS compatibility shifted by ${atsScoreDelta.delta}% from ${atsScoreDelta.before}% to ${atsScoreDelta.after}%.`
    );
  }

  if (skillsDiff.resolvedSkills.length > 0) {
    const list = skillsDiff.resolvedSkills.slice(0, 3).join(', ');
    const more =
      skillsDiff.resolvedSkills.length > 3
        ? ` and ${skillsDiff.resolvedSkills.length - 3} more`
        : '';
    keyHighlights.push(
      `Successfully addressed ${skillsDiff.resolvedSkills.length} missing skill gap${
        skillsDiff.resolvedSkills.length > 1 ? 's' : ''
      }: ${list}${more}.`
    );
  }

  if (keywordsDiff.resolvedKeywords.length > 0) {
    keyHighlights.push(
      `Integrated ${keywordsDiff.resolvedKeywords.length} previously missing industry keyword${
        keywordsDiff.resolvedKeywords.length > 1 ? 's' : ''
      }.`
    );
  }

  if (strengthsWeaknessesDiff.resolvedWeaknesses.length > 0) {
    keyHighlights.push(
      `Resolved ${strengthsWeaknessesDiff.resolvedWeaknesses.length} previously identified structural weakness${
        strengthsWeaknessesDiff.resolvedWeaknesses.length > 1 ? 'es' : ''
      }.`
    );
  }

  if (readinessChange.direction === 'improved') {
    keyHighlights.push(
      `Job readiness progressed from "${readinessChange.before}" to "${readinessChange.after}".`
    );
  }

  // Summary verdict
  let summaryVerdict = '';
  if (overallScoreDelta.delta > 0 && atsScoreDelta.delta >= 0) {
    summaryVerdict = `Notable improvement across your revision. Your resume gained +${overallScoreDelta.delta} overall points with stronger ATS alignment.`;
  } else if (overallScoreDelta.delta > 0) {
    summaryVerdict = `Your revised resume showed an overall score boost of +${overallScoreDelta.delta} points.`;
  } else if (overallScoreDelta.delta === 0) {
    summaryVerdict = `Both versions maintained a consistent overall score of ${overallScoreDelta.after}/100. Review the detailed breakdown below for skill and keyword refinements.`;
  } else {
    summaryVerdict = `The revised version scored ${Math.abs(
      overallScoreDelta.delta
    )} points lower than the baseline. Check missing keywords and structural feedback to recover lost points.`;
  }

  return {
    before: beforeAnalysis,
    after: afterAnalysis,
    isChronological,
    timeBetweenDays,
    overallScoreDelta,
    atsScoreDelta,
    subscoreDeltas,
    skillsDiff,
    keywordsDiff,
    strengthsWeaknessesDiff,
    readinessChange,
    summaryVerdict,
    keyHighlights,
  };
}

/**
 * Loads two analyses and ensures zero-trust authorization and completion checks.
 */
export async function loadAndCompareAnalyses(
  firstId: string,
  secondId: string,
  preserveOrder: boolean = false
): Promise<ComparisonResult> {
  if (!firstId || !secondId) {
    throw new Error('Please specify two resume analyses to compare.');
  }

  if (firstId === secondId) {
    throw new Error('Please select two distinct resume analyses to view a comparison.');
  }

  // getAnalysis internally enforces:
  // 1. currentUser != null
  // 2. data.userId === currentUser.uid
  const [report1, report2] = await Promise.all([
    getAnalysis(firstId),
    getAnalysis(secondId),
  ]);

  if (!report1) {
    throw new Error('The first selected resume analysis was not found.');
  }

  if (!report2) {
    throw new Error('The second selected resume analysis was not found.');
  }

  if (report1.status !== 'completed') {
    throw new Error(
      `Analysis "${report1.resumeFileName}" is still ${report1.status}. Only completed analyses can be compared.`
    );
  }

  if (report2.status !== 'completed') {
    throw new Error(
      `Analysis "${report2.resumeFileName}" is still ${report2.status}. Only completed analyses can be compared.`
    );
  }

  let before = report1;
  let after = report2;

  // Unless the user explicitly requested manual order/swap,
  // automatically assign the older date as "Before" and newer as "After"
  if (!preserveOrder) {
    const time1 = getTimestamp(report1.createdAt);
    const time2 = getTimestamp(report2.createdAt);

    if (time1 > time2) {
      before = report2;
      after = report1;
    }
  }

  return calculateComparison(before, after);
}
