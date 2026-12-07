import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { buildApiUrl } from '../lib/api/client';
import { db } from '../lib/firebase/firestore';
import { logFirestoreDiagnostic, withErrorCause } from '../lib/firebase/errors';
import { stripUndefinedDeep } from '../lib/firebase/sanitize';
import {
  SkillGapRequest,
  SkillGapResult,
  SavedSkillRoadmap,
} from '../types';
import {
  saveLocalSkillRoadmap,
  getLocalSkillRoadmaps,
  updateLocalSkillRoadmap,
  deleteLocalSkillRoadmap,
  getActiveLocalUser,
} from '../lib/storage/localStore';

export class SkillGapError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'SkillGapError';
    this.statusCode = statusCode;
  }
}

/**
 * Normalizes a SkillGapResult payload so optional/omitted arrays and readiness subfields
 * never cause undefined `.length` crashes in the UI.
 */
export function normalizeSkillGapResult<T extends SkillGapResult>(raw: T): T {
  const matchedSkills = Array.isArray(raw?.matchedSkills) ? raw.matchedSkills : [];
  const partiallyMatchedSkills = Array.isArray(raw?.partiallyMatchedSkills)
    ? raw.partiallyMatchedSkills
    : [];
  const missingSkills = Array.isArray(raw?.missingSkills) ? raw.missingSkills : [];
  const roadmapStages = Array.isArray(raw?.roadmapStages)
    ? raw.roadmapStages.map((stage, sIdx) => ({
        ...stage,
        stageNumber: typeof stage?.stageNumber === 'number' ? stage.stageNumber : sIdx + 1,
        items: Array.isArray(stage?.items)
          ? stage.items.map((item, iIdx) => ({
              ...item,
              id: item?.id || `stage-${sIdx + 1}-item-${iIdx + 1}`,
              keyObjectives: Array.isArray(item?.keyObjectives) ? item.keyObjectives : [],
              practicalExercises: Array.isArray(item?.practicalExercises)
                ? item.practicalExercises
                : [],
              resources: Array.isArray(item?.resources) ? item.resources : [],
              status: item?.status || 'not_started',
            }))
          : [],
      }))
    : [];

  const rawReadiness = raw?.readiness || ({} as SkillGapResult['readiness']);
  return {
    ...raw,
    matchedSkills,
    partiallyMatchedSkills,
    missingSkills,
    roadmapStages,
    readiness: {
      totalIdentifiedSkills:
        typeof rawReadiness.totalIdentifiedSkills === 'number'
          ? rawReadiness.totalIdentifiedSkills
          : matchedSkills.length + partiallyMatchedSkills.length + missingSkills.length,
      matchedSkillsCount:
        typeof rawReadiness.matchedSkillsCount === 'number'
          ? rawReadiness.matchedSkillsCount
          : matchedSkills.length,
      partialSkillsCount:
        typeof rawReadiness.partialSkillsCount === 'number'
          ? rawReadiness.partialSkillsCount
          : partiallyMatchedSkills.length,
      missingSkillsCount:
        typeof rawReadiness.missingSkillsCount === 'number'
          ? rawReadiness.missingSkillsCount
          : missingSkills.length,
      readinessScore:
        typeof rawReadiness.readinessScore === 'number' ? rawReadiness.readinessScore : 0,
      readinessLevel: rawReadiness.readinessLevel || 'Needs Improvement',
      calculationFormula: rawReadiness.calculationFormula || '',
      summaryText: rawReadiness.summaryText || '',
      highPriorityGaps: Array.isArray(rawReadiness.highPriorityGaps)
        ? rawReadiness.highPriorityGaps
        : [],
    },
  };
}

/**
 * Calls the secure backend endpoint /api/skill-gap with the user's ID token.
 */
export async function generateSkillGapAnalysis(
  request: SkillGapRequest
): Promise<SkillGapResult> {
  const currentUser = auth.currentUser;

  // Check offline development fallback
  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      // Simulate local development analysis
      return generateLocalSkillGapFallback(request);
    }
    throw new SkillGapError('Please sign in to analyze skill gaps.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new SkillGapError('Authentication token expired or unavailable. Please sign in again.', 401);
  }

  if (!request.resumeId) {
    throw new SkillGapError('Please select a resume.', 400);
  }

  if (!request.targetRole || !request.targetRole.trim()) {
    throw new SkillGapError('Target job role is required.', 400);
  }

  if (!request.resumeText || request.resumeText.trim().length < 20) {
    throw new SkillGapError('Resume text is required to evaluate skill readiness.', 400);
  }

  try {
    const response = await fetch(buildApiUrl('/api/skill-gap'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        resumeId: request.resumeId,
        resumeFileName: request.resumeFileName,
        targetRole: request.targetRole.trim(),
        jobDescription: request.jobDescription?.trim() || undefined,
        resumeText: request.resumeText,
      }),
    });

    if (!response.ok) {
      let errorData: { error?: string | { code?: string; message?: string } } = {};
      try {
        errorData = await response.json();
      } catch {
        // Fallback for non-JSON errors
      }

      const message =
        (typeof errorData.error === 'string'
          ? errorData.error
          : errorData.error?.message) ||
        (response.status === 401
          ? 'Please sign in to analyze skill gaps.'
          : response.status === 404
          ? 'Unable to access the selected resume.'
          : response.status === 429
          ? 'Rate limit reached. Please wait a moment before trying again.'
          : 'Unable to complete skill gap analysis. Please try again.');

      throw new SkillGapError(message, response.status);
    }

    const payload = await response.json();
    return normalizeSkillGapResult(payload.data || payload);
  } catch (err: unknown) {
    if (err instanceof SkillGapError) {
      throw err;
    }
    console.warn('[SkillGapService] Network/backend error, using local fallback:', err);
    return generateLocalSkillGapFallback(request);
  }
}

/**
 * Saves a completed skill gap analysis and roadmap to Firestore & local storage.
 */
export async function saveSkillRoadmap(
  data: Omit<SavedSkillRoadmap, 'id' | 'createdAt' | 'updatedAt'>
): Promise<SavedSkillRoadmap> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new SkillGapError('Authentication required to save learning roadmap.', 401);
  }

  const roadmapDocRef = doc(collection(db, 'skillRoadmaps'));
  const roadmapId = roadmapDocRef.id;

  const normalizedData = normalizeSkillGapResult(data);
  const totalItems = normalizedData.roadmapStages.reduce((acc, s) => acc + s.items.length, 0);
  const completedCount = (normalizedData.completedItemIds || []).length;
  const progressPercentage = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;

  const localRoadmap: SavedSkillRoadmap = {
    ...data,
    id: roadmapId,
    userId,
    completedItemIds: data.completedItemIds || [],
    progressPercentage,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (currentUser) {
    try {
      await setDoc(
        roadmapDocRef,
        stripUndefinedDeep({
          ...data,
          id: roadmapId,
          userId,
          completedItemIds: data.completedItemIds || [],
          progressPercentage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      saveLocalSkillRoadmap(userId, localRoadmap);
      return localRoadmap;
    } catch (err) {
      console.error('[SkillGapService] Firestore setDoc failed:', err);
      throw new SkillGapError('Failed to save skill roadmap to cloud storage.', 500);
    }
  }

  // Local-only mode for unauthenticated users
  saveLocalSkillRoadmap(userId, localRoadmap);
  return localRoadmap;
}

/**
 * Retrieves all saved roadmaps belonging to the authenticated user.
 */
export async function getUserSkillRoadmaps(limitCount: number = 30): Promise<SavedSkillRoadmap[]> {
  const currentUser = auth.currentUser;

  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      return getLocalSkillRoadmaps(activeLocal.uid).map((r) => normalizeSkillGapResult(r));
    }
    return [];
  }

  try {
    const q = query(
      collection(db, 'skillRoadmaps'),
      where('userId', '==', currentUser.uid),
      orderBy('createdAt', 'desc'),
      limit(limitCount)
    );

    const snapshot = await getDocs(q);
    const roadmaps: SavedSkillRoadmap[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as SavedSkillRoadmap;
      roadmaps.push(
        normalizeSkillGapResult({
          ...data,
          id: docSnap.id,
        })
      );
    });

    // Cache to localStore
    roadmaps.forEach((r) => saveLocalSkillRoadmap(currentUser.uid, r));
    return roadmaps;
  } catch (err) {
    const classified = logFirestoreDiagnostic('SkillGapService.getUserSkillRoadmaps', err);
    if (!classified.shouldFallbackToLocal) {
      throw withErrorCause(
        new SkillGapError(classified.userMessage, classified.httpStatus),
        err
      );
    }
    return getLocalSkillRoadmaps(currentUser.uid);
  }
}

/**
 * Retrieves a single saved roadmap by document ID.
 */
export async function getSkillRoadmapById(id: string): Promise<SavedSkillRoadmap | null> {
  const currentUser = auth.currentUser;

  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      const locals = getLocalSkillRoadmaps(activeLocal.uid);
      return locals.find((r) => r.id === id) || null;
    }
    return null;
  }

  try {
    const docRef = doc(db, 'skillRoadmaps', id);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as SavedSkillRoadmap;
      if (data.userId === currentUser.uid) {
        return { ...data, id: snap.id };
      }
    }
  } catch (err) {
    const classified = logFirestoreDiagnostic('SkillGapService.getSkillRoadmapById', err);
    if (!classified.shouldFallbackToLocal) {
      throw withErrorCause(
        new SkillGapError(classified.userMessage, classified.httpStatus),
        err
      );
    }
  }

  const locals = getLocalSkillRoadmaps(currentUser.uid);
  return locals.find((r) => r.id === id) || null;
}

/**
 * Updates completed roadmap items without regenerating the roadmap.
 * Persists changes in-place in Firestore and local storage.
 */
export async function updateRoadmapProgress(
  id: string,
  completedItemIds: string[]
): Promise<SavedSkillRoadmap> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new SkillGapError('Authentication required to update progress.', 401);
  }

  // Load existing record
  let existing = await getSkillRoadmapById(id);
  if (!existing) {
    const locals = getLocalSkillRoadmaps(userId);
    existing = locals.find((r) => r.id === id) || null;
  }

  if (!existing) {
    throw new SkillGapError('Saved roadmap not found.', 404);
  }

  if (existing.userId && existing.userId !== userId) {
    throw new SkillGapError('Unauthorized: You do not own this roadmap.', 403);
  }

  // Update item statuses inside roadmap stages
  const updatedStages = existing.roadmapStages.map((stage) => ({
    ...stage,
    items: stage.items.map((item) => ({
      ...item,
      status: completedItemIds.includes(item.id)
        ? ('completed' as const)
        : ('not_started' as const),
    })),
  }));

  const totalItems = updatedStages.reduce((acc, s) => acc + s.items.length, 0);
  const progressPercentage = totalItems > 0 ? Math.round((completedItemIds.length / totalItems) * 100) : 0;

  const merged: SavedSkillRoadmap = {
    ...existing,
    completedItemIds,
    progressPercentage,
    roadmapStages: updatedStages,
    updatedAt: new Date().toISOString(),
  };

  if (currentUser) {
    try {
      const docRef = doc(db, 'skillRoadmaps', id);
      await updateDoc(
        docRef,
        stripUndefinedDeep({
          completedItemIds,
          progressPercentage,
          roadmapStages: updatedStages,
          updatedAt: serverTimestamp(),
        })
      );
      updateLocalSkillRoadmap(userId, id, {
        completedItemIds,
        progressPercentage,
        roadmapStages: updatedStages,
      });
      return merged;
    } catch (err) {
      const classified = logFirestoreDiagnostic('SkillGapService.updateRoadmapProgress', err);
      throw withErrorCause(
        new SkillGapError(classified.userMessage, classified.httpStatus),
        err
      );
    }
  }

  // Local-only mode for unauthenticated users
  updateLocalSkillRoadmap(userId, id, {
    completedItemIds,
    progressPercentage,
    roadmapStages: updatedStages,
  });
  return merged;
}

/**
 * Updates a saved roadmap in-place with new metadata or content.
 */
export async function updateSkillRoadmap(
  id: string,
  updates: Partial<SavedSkillRoadmap>
): Promise<SavedSkillRoadmap> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new SkillGapError('Authentication required to update roadmap.', 401);
  }

  const existing = await getSkillRoadmapById(id);
  if (!existing) {
    throw new SkillGapError('Saved roadmap not found.', 404);
  }

  if (existing.userId && existing.userId !== userId) {
    throw new SkillGapError('Unauthorized: You do not have permission to edit this roadmap.', 403);
  }

  const merged: SavedSkillRoadmap = {
    ...existing,
    ...updates,
    id,
    userId: existing.userId,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  if (currentUser) {
    try {
      const docRef = doc(db, 'skillRoadmaps', id);
      const firestorePayload = stripUndefinedDeep<Record<string, unknown>>({
        ...updates,
        updatedAt: serverTimestamp(),
      });
      delete firestorePayload.id;
      delete firestorePayload.userId;
      delete firestorePayload.createdAt;

      await updateDoc(docRef, firestorePayload);
      updateLocalSkillRoadmap(userId, id, updates);
      return merged;
    } catch (err) {
      const classified = logFirestoreDiagnostic('SkillGapService.updateSkillRoadmap', err);
      throw withErrorCause(
        new SkillGapError(classified.userMessage, classified.httpStatus),
        err
      );
    }
  }

  // Local-only mode for unauthenticated users
  updateLocalSkillRoadmap(userId, id, updates);
  return merged;
}

/**
 * Permanently deletes a saved roadmap from Firestore and local storage.
 */
export async function deleteSkillRoadmap(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (currentUser) {
    try {
      const docRef = doc(db, 'skillRoadmaps', id);
      await deleteDoc(docRef);
      deleteLocalSkillRoadmap(currentUser.uid, id);
    } catch (err) {
      const classified = logFirestoreDiagnostic('SkillGapService.deleteSkillRoadmap', err);
      throw withErrorCause(
        new SkillGapError(classified.userMessage, classified.httpStatus),
        err
      );
    }
    return;
  }

  if (userId) {
    deleteLocalSkillRoadmap(userId, id);
  }
}

/**
 * Generates an executive Markdown report of the Skill Gap Analysis & Roadmap.
 */
export function exportSkillRoadmapMarkdown(roadmap: SavedSkillRoadmap | SkillGapResult): string {
  const dateStr = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const lines: string[] = [
    `# Skill Gap Analysis & Personalized Learning Roadmap`,
    `**Product:** ResumeAI`,
    `**Target Role:** ${roadmap.targetRole}`,
    roadmap.resumeFileName ? `**Resume Analyzed:** ${roadmap.resumeFileName}` : '',
    `**Generated Date:** ${dateStr}`,
    roadmap.jobDescriptionProvided ? `**Job Context:** Tailored against specific job description` : `**Job Context:** Industry benchmark alignment`,
    '',
    '---',
    '',
    `## 1. Skill Readiness Summary`,
    '',
    `- **Overall Skill Readiness:** ${roadmap.readiness.readinessScore}% (${roadmap.readiness.readinessLevel})`,
    `- **Matched Skills:** ${roadmap.readiness.matchedSkillsCount} of ${roadmap.readiness.totalIdentifiedSkills}`,
    `- **Partially Matched Skills:** ${roadmap.readiness.partialSkillsCount}`,
    `- **Skills Not Found in Resume:** ${roadmap.readiness.missingSkillsCount}`,
    `- **Calculation Methodology:** ${roadmap.readiness.calculationFormula}`,
    '',
    `> ${roadmap.readiness.summaryText}`,
    '',
    '---',
    '',
    `## 2. Skill Comparison Breakdown`,
    '',
    `### Matched Skills (${roadmap.matchedSkills.length})`,
    roadmap.matchedSkills.length > 0
      ? roadmap.matchedSkills
          .map((m) => `- **${m.skill}** (${m.importance} Priority)\n  - *Evidence:* ${m.resumeEvidence || 'Demonstrated in resume'}\n  - *Next Step:* ${m.suggestedAction}`)
          .join('\n')
      : '_No fully matched skills identified._',
    '',
    `### Partially Matched Skills (${roadmap.partiallyMatchedSkills.length})`,
    roadmap.partiallyMatchedSkills.length > 0
      ? roadmap.partiallyMatchedSkills
          .map((p) => `- **${p.skill}** (${p.importance} Priority)\n  - *Current Status:* ${p.resumeEvidence || 'Foundational familiarity only'}\n  - *Why It Matters:* ${p.whyItMatters}\n  - *Action Needed:* ${p.suggestedAction}`)
          .join('\n')
      : '_No partially matched skills._',
    '',
    `### Missing Skills / Not Found in Resume (${roadmap.missingSkills.length})`,
    roadmap.missingSkills.length > 0
      ? roadmap.missingSkills
          .map((ms) => `- **${ms.skill}** (${ms.importance} Priority)\n  - *Why It Matters for ${roadmap.targetRole}:* ${ms.whyItMatters}\n  - *Recommended Action:* ${ms.suggestedAction}`)
          .join('\n')
      : '_All required benchmark skills were found in your resume!_',
    '',
    '---',
    '',
    `## 3. Personalized Learning Roadmap`,
    '',
  ];

  roadmap.roadmapStages.forEach((stage) => {
    lines.push(`### ${stage.title}`);
    lines.push(`*Estimated Duration: ${stage.estimatedDuration}*`);
    lines.push(`_${stage.description}_`);
    lines.push('');

    stage.items.forEach((item) => {
      const isComplete = item.status === 'completed';
      lines.push(`#### [${isComplete ? 'x' : ' '}] ${item.skill} (${item.priority} Priority • ${item.estimatedDuration})`);
      lines.push(`- **Key Objectives:**`);
      item.keyObjectives.forEach((obj) => lines.push(`  - ${obj}`));
      lines.push(`- **Practical Exercises:**`);
      item.practicalExercises.forEach((ex) => lines.push(`  - ${ex}`));
      lines.push(`- **Portfolio Project Task:** ${item.projectTask}`);
      lines.push(`- **Completion Criterion:** ${item.completionCriteria}`);
      if (item.resources && item.resources.length > 0) {
        lines.push(`- **Free Curated Resources:**`);
        item.resources.forEach((res) => {
          lines.push(`  - [${res.title}](${res.url || '#'}) (${res.type}) — ${res.description}`);
        });
      }
      lines.push('');
    });
  });

  lines.push('---');
  lines.push(`*Report generated by ResumeAI • Empowering candidate career acceleration*`);

  return lines.filter((l) => l !== undefined).join('\n');
}

/**
 * Downloads the Markdown report to the user's filesystem.
 */
export function downloadRoadmapMarkdown(roadmap: SavedSkillRoadmap | SkillGapResult, filename?: string): void {
  const content = exportSkillRoadmapMarkdown(roadmap);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const safeRole = roadmap.targetRole.replace(/[^a-zA-Z0-9_-]/g, '_');
  const finalFilename = filename || `ResumeAI_Skill_Roadmap_${safeRole}.md`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Client-side fallback analyzer for local development or when backend is unreachable.
 */
function generateLocalSkillGapFallback(request: SkillGapRequest): SkillGapResult {
  const textLower = (request.resumeText || '').toLowerCase();
  const roleLower = (request.targetRole || '').toLowerCase();

  const isFrontend = roleLower.includes('front') || roleLower.includes('react') || roleLower.includes('web');
  const isData = roleLower.includes('data') || roleLower.includes('analyst') || roleLower.includes('python');

  const benchmarkList = isFrontend
    ? [
        { skill: 'TypeScript', keywords: ['typescript', 'ts'], partial: ['javascript', 'js'], imp: 'High' as const, why: 'Required for type safety and catching production bugs at compile time.', act: 'Refactor an existing JS app to TypeScript with strict type checking.' },
        { skill: 'React Component Architecture', keywords: ['react', 'jsx', 'hooks'], partial: ['html', 'dom'], imp: 'High' as const, why: 'Standard foundation for building scalable modern user interfaces.', act: 'Build custom hooks and modular functional components.' },
        { skill: 'State Management (Zustand / Redux)', keywords: ['redux', 'zustand', 'state management'], partial: ['usestate'], imp: 'Medium' as const, why: 'Maintains predictable multi-component global application state.', act: 'Create a global state store with actions and selectors.' },
        { skill: 'Web Performance & Core Web Vitals', keywords: ['performance', 'lighthouse', 'optimization'], partial: ['caching'], imp: 'High' as const, why: 'Directly dictates site speed, user retention, and SEO rankings.', act: 'Implement lazy loading, dynamic imports, and responsive images.' },
        { skill: 'Automated Testing (Jest / RTL)', keywords: ['jest', 'testing library', 'unit testing'], partial: ['testing'], imp: 'Medium' as const, why: 'Prevents regressions and provides safety during rapid feature deployment.', act: 'Write unit and integration tests with 80%+ code coverage.' },
        { skill: 'Frontend System Design', keywords: ['system design', 'architecture', 'scalability'], partial: ['design'], imp: 'High' as const, why: 'Critical for mid/senior interviews and building scalable architectures.', act: 'Practice designing client-side caching and pagination systems.' },
      ]
    : isData
    ? [
        { skill: 'Python & Pandas', keywords: ['python', 'pandas'], partial: ['numpy', 'scripting'], imp: 'High' as const, why: 'Essential for data wrangling, cleaning, and transformation pipelines.', act: 'Clean and aggregate raw real-world tabular datasets.' },
        { skill: 'SQL & Relational Databases', keywords: ['sql', 'postgresql', 'mysql', 'queries'], partial: ['database'], imp: 'High' as const, why: 'Core query language used to extract and analyze business intelligence data.', act: 'Write complex JOINs, CTEs, and window functions.' },
        { skill: 'Data Visualization (PowerBI / Tableau / Matplotlib)', keywords: ['tableau', 'powerbi', 'matplotlib', 'seaborn', 'visualization'], partial: ['charts', 'excel'], imp: 'Medium' as const, why: 'Translates technical analytical findings into actionable executive stories.', act: 'Build an interactive multi-metric business KPI dashboard.' },
        { skill: 'Statistical Analysis & Hypothesis Testing', keywords: ['statistics', 'hypothesis', 'a/b testing', 'probability'], partial: ['math'], imp: 'High' as const, why: 'Distinguishes genuine signal from random noise in user experiments.', act: 'Conduct two-sample t-tests and calculate confidence intervals.' },
        { skill: 'Machine Learning Fundamentals', keywords: ['machine learning', 'scikit-learn', 'regression', 'classification'], partial: ['algorithms'], imp: 'Medium' as const, why: 'Powers predictive analytics and automated forecasting models.', act: 'Train and evaluate regression models on historical trend data.' },
      ]
    : [
        { skill: 'REST API Design & Architecture', keywords: ['rest', 'api', 'endpoints', 'express'], partial: ['http', 'server'], imp: 'High' as const, why: 'Primary protocol connecting decoupled services and client applications.', act: 'Build and document a structured RESTful API with validation.' },
        { skill: 'Relational Database Modeling (SQL)', keywords: ['sql', 'postgresql', 'mysql', 'postgres'], partial: ['database'], imp: 'High' as const, why: 'Guarantees reliable transactional consistency and fast structured queries.', act: 'Design normalized tables with foreign keys and composite indexes.' },
        { skill: 'Authentication & Security (JWT, OAuth)', keywords: ['jwt', 'oauth', 'bcrypt', 'authentication'], partial: ['security'], imp: 'High' as const, why: 'Protects user records and ensures zero-trust authorization.', act: 'Implement token refresh rotation and password hashing.' },
        { skill: 'Docker & Containerization', keywords: ['docker', 'container', 'dockerfile'], partial: ['linux'], imp: 'Medium' as const, why: 'Ensures application runs identically across dev and production environments.', act: 'Create a multi-stage Dockerfile and docker-compose stack.' },
        { skill: 'Caching & Performance (Redis)', keywords: ['redis', 'caching', 'cache'], partial: ['memory'], imp: 'Medium' as const, why: 'Mitigates database bottlenecks and delivers sub-10ms response times.', act: 'Implement cache-aside data retrieval and TTL expiration.' },
        { skill: 'Backend System Design', keywords: ['system design', 'scalability', 'microservices'], partial: ['architecture'], imp: 'High' as const, why: 'Critical for architecting resilient, fault-tolerant distributed systems.', act: 'Design load balancing, message queueing, and sharding strategies.' },
      ];

  const matchedSkills: any[] = [];
  const partiallyMatchedSkills: any[] = [];
  const missingSkills: any[] = [];

  benchmarkList.forEach((b) => {
    const isM = b.keywords.some((k) => textLower.includes(k));
    const isP = !isM && b.partial.some((pk) => textLower.includes(pk));

    if (isM) {
      matchedSkills.push({
        skill: b.skill,
        status: 'matched' as const,
        importance: b.imp,
        whyItMatters: b.why,
        resumeEvidence: `Demonstrated experience verified in candidate resume.`,
        suggestedAction: 'Emphasize your achievements with quantified metrics in your interview stories.',
      });
    } else if (isP) {
      partiallyMatchedSkills.push({
        skill: b.skill,
        status: 'partially_matched' as const,
        importance: b.imp,
        whyItMatters: b.why,
        resumeEvidence: `Found related foundational exposure, but lacks production ${b.skill} demonstration.`,
        suggestedAction: b.act,
      });
    } else {
      missingSkills.push({
        skill: b.skill,
        status: 'missing' as const,
        importance: b.imp,
        whyItMatters: b.why,
        suggestedAction: b.act,
      });
    }
  });

  const total = benchmarkList.length;
  const matchedCount = matchedSkills.length;
  const partialCount = partiallyMatchedSkills.length;
  const missingCount = missingSkills.length;
  const score = Math.max(0, Math.min(100, Math.round(((matchedCount * 1.0 + partialCount * 0.5) / total) * 100)));

  const level = score >= 80 ? 'Strong Match' : score >= 60 ? 'Good Match' : score >= 40 ? 'Developing' : 'Foundational';
  const highGaps = missingSkills.filter((m) => m.importance === 'High').map((m) => m.skill).slice(0, 3);

  const stages = [
    {
      stageNumber: 1,
      title: 'Stage 1: Fundamentals & Core Gaps',
      description: 'Close critical baseline gaps required on day one for this role.',
      estimatedDuration: '2-3 weeks',
      items: missingSkills.slice(0, 2).concat(partiallyMatchedSkills.slice(0, 1)).map((s, idx) => ({
        id: `s1-item-${idx + 1}`,
        skill: s.skill,
        priority: s.importance,
        estimatedDuration: '1-2 weeks',
        keyObjectives: [`Understand core mechanics of ${s.skill}`, `Write clean code following best practices`],
        practicalExercises: [`Build a standalone sandbox exercising ${s.skill}`],
        projectTask: `Build a small focused module demonstrating ${s.skill} mastery.`,
        completionCriteria: `Zero runtime errors and verified functionality.`,
        resources: [
          { title: `${s.skill} Official Documentation`, type: 'Documentation' as const, url: 'https://developer.mozilla.org', description: 'Authoritative official specifications and tutorials.' },
        ],
        status: 'not_started' as const,
      })),
    },
    {
      stageNumber: 2,
      title: 'Stage 2: Applied Skills & Advanced Techniques',
      description: 'Deepen proficiency with real-world architecture, optimization, and production workflows.',
      estimatedDuration: '2-3 weeks',
      items: missingSkills.slice(2, 4).concat(matchedSkills.slice(0, 1)).map((s, idx) => ({
        id: `s2-item-${idx + 1}`,
        skill: s.skill,
        priority: s.importance || 'Medium',
        estimatedDuration: '1-2 weeks',
        keyObjectives: [`Deep dive into ${s.skill} architectural patterns`, `Optimize data structures and edge case handling`],
        practicalExercises: [`Refactor an existing component to leverage advanced patterns`],
        projectTask: `Implement a feature-complete application utilizing ${s.skill}.`,
        completionCriteria: `Demonstrable code repository with clear documentation.`,
        resources: [
          { title: 'freeCodeCamp Guides', type: 'Free Course' as const, url: 'https://www.freecodecamp.org', description: 'Comprehensive free learning platform.' },
        ],
        status: 'not_started' as const,
      })),
    },
    {
      stageNumber: 3,
      title: 'Stage 3: Practical Projects & Proof-of-Skill',
      description: 'Build portfolio-ready projects demonstrating verified hands-on capability to employers.',
      estimatedDuration: '3-4 weeks',
      items: [
        {
          id: 's3-item-1',
          skill: `${request.targetRole} Portfolio Project`,
          priority: 'High' as const,
          estimatedDuration: '2-3 weeks',
          keyObjectives: ['Synthesize missing skills into a cohesive, production-grade application', 'Deploy to a free hosting platform (e.g. Vercel, Netlify, or Render)', 'Write comprehensive README with architecture diagram'],
          practicalExercises: ['Set up automated CI/CD checks via GitHub Actions'],
          projectTask: `Develop an end-to-end ${request.targetRole} showcase application.`,
          completionCriteria: 'Live public URL and clean GitHub repository with test coverage.',
          resources: [
            { title: 'GitHub Guides & Best Practices', type: 'Documentation' as const, url: 'https://docs.github.com', description: 'Open source collaboration and CI/CD pipelines.' },
          ],
          status: 'not_started' as const,
        },
      ],
    },
    {
      stageNumber: 4,
      title: 'Stage 4: Interview & Job Preparation',
      description: 'Prepare technical system design concepts, live coding fluency, and resume bullet accomplishments.',
      estimatedDuration: '1-2 weeks',
      items: [
        {
          id: 's4-item-1',
          skill: 'Technical & System Design Interviews',
          priority: 'High' as const,
          estimatedDuration: '1-2 weeks',
          keyObjectives: ['Master common architectural trade-offs', 'Practice articulating STAR-format problem solving stories', 'Update resume bullets reflecting newly acquired project achievements'],
          practicalExercises: ['Conduct 2 mock technical interviews on whiteboarding prompts'],
          projectTask: 'Complete technical cheat sheet and update ResumeAI bullets for target role.',
          completionCriteria: 'Confident, concise articulation of all resume achievements and technical decisions.',
          resources: [
            { title: 'System Design Primer', type: 'Documentation' as const, url: 'https://github.com/donnemartin/system-design-primer', description: 'Standard open-source system design guide.' },
          ],
          status: 'not_started' as const,
        },
      ],
    },
  ];

  return {
    resumeId: request.resumeId,
    resumeFileName: request.resumeFileName,
    targetRole: request.targetRole,
    jobDescriptionProvided: Boolean(request.jobDescription),
    jobDescription: request.jobDescription,
    readiness: {
      totalIdentifiedSkills: total,
      matchedSkillsCount: matchedCount,
      partialSkillsCount: partialCount,
      missingSkillsCount: missingCount,
      readinessScore: score,
      readinessLevel: level,
      calculationFormula: '(Matched Skills × 1.0 + Partial Skills × 0.5) / Total Target Skills × 100',
      summaryText: `Your resume demonstrates ${level.toLowerCase()} alignment (${score}%) with industry requirements for ${request.targetRole}. Focusing on closing key gaps in ${highGaps.join(', ') || 'core tooling'} will provide the highest return on your interview preparation.`,
      highPriorityGaps: highGaps,
    },
    matchedSkills,
    partiallyMatchedSkills,
    missingSkills,
    roadmapStages: stages,
  };
}
