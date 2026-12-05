import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');
const firestoreRules = fs.readFileSync(rulesPath, 'utf8');
const storageRules = fs.readFileSync(storageRulesPath, 'utf8');

function extractMatchBlock(source: string, headerPattern: string): string {
  const idx = source.indexOf(headerPattern);
  if (idx === -1) return '';
  const openBrace = source.indexOf('{', idx + headerPattern.length);
  if (openBrace === -1) return '';
  let depth = 0;
  for (let i = openBrace; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(idx, i + 1);
      }
    }
  }
  return '';
}

describe('Firestore & Storage Security Rules Alignment', () => {
  const frontendCollections = [
    'users/{userId}',
    'resumes/{resumeId}',
    'analyses/{analysisId}',
    'jobMatches/{jobMatchId}',
    'coverLetters/{coverLetterId}',
    'recommendationActions/{actionId}',
    'skillRoadmaps/{roadmapId}',
    'jobApplications/{applicationId}',
  ];

  const backendCollections = [
    'rateLimits/{userId}',
    'operationLocks/{lockId}',
    'analysisCache/{cacheId}',
    'analysisJobs/{jobId}',
    'notificationJobs/{jobId}',
    'notificationDeliveries/{deliveryId}',
    'notificationRateLimits/{userId}',
  ];

  it('covers every frontend and backend collection and rejects default access', () => {
    for (const col of [...frontendCollections, ...backendCollections]) {
      expect(firestoreRules).toContain(`match /${col}`);
    }
    expect(firestoreRules).toContain('allow read, write: if false;');
    expect(firestoreRules).not.toMatch(/allow\s+read\s*,\s*write\s*:\s*if\s+true/);
    expect(storageRules).not.toMatch(/allow\s+read\s*,\s*write\s*:\s*if\s+true/);
  });

  it('enforces owner isolation, immutable userId, and blocks privilege escalation fields across all user collections', () => {
    for (const col of frontendCollections.slice(1)) {
      const block = extractMatchBlock(firestoreRules, `match /${col}`);
      expect(block).toContain('isCreatingOwnDoc()');
      expect(block).toContain('isDocOwner()');
      expect(block).toContain('isUserIdImmutable()');
      expect(block).toContain('hasNoPrivilegedFields()');
    }
    const usersBlock = extractMatchBlock(firestoreRules, 'match /users/{userId}');
    expect(usersBlock).toContain('isOwner(userId)');
    expect(usersBlock).toContain('hasNoPrivilegedFields()');
    expect(usersBlock).toContain("request.resource.data.get('uid', userId) == userId");
  });

  it('denies all unauthenticated and authenticated client reads and writes on every server-managed collection', () => {
    for (const col of backendCollections) {
      const block = extractMatchBlock(firestoreRules, `match /${col}`);
      expect(block).toContain('allow read, write: if false;');
      expect(block).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+(?!false\b)/);
    }
  });

  it('keeps Firebase Storage strictly scoped per user with PDF/DOCX and 5 MB restrictions', () => {
    expect(storageRules).toContain('match /users/{userId}/resumes/{resumeId}/{fileName}');
    expect(storageRules).toContain('request.auth != null && request.auth.uid == userId');
    expect(storageRules).toContain('5 * 1024 * 1024');
    expect(storageRules).toContain('application/pdf');
    expect(storageRules).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  });

  it('validates firebase.json, .firebaserc, and firestore.indexes.json structure and required composite indexes', () => {
    const fbJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8'));
    const rcJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '.firebaserc'), 'utf8'));
    const idxJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8')
    );

    expect(rcJson.projects.default).toBe('ai-resume-analyzer-e1d58');
    expect(fbJson.firestore.rules).toBe('firestore.rules');
    expect(fbJson.firestore.indexes).toBe('firestore.indexes.json');
    expect(fbJson.storage.rules).toBe('storage.rules');
    expect(fbJson.emulators.auth.port).toBe(9099);
    expect(fbJson.emulators.firestore.port).toBe(8080);
    expect(fbJson.emulators.storage.port).toBe(9199);
    expect(fbJson.emulators.ui.port).toBe(4000);

    const expectedIndexes = [
      ['analyses', 'userId:ASCENDING', 'createdAt:DESCENDING'],
      ['analyses', 'userId:ASCENDING', 'resumeId:ASCENDING'],
      ['coverLetters', 'userId:ASCENDING', 'createdAt:DESCENDING'],
      ['jobApplications', 'userId:ASCENDING', 'updatedAt:DESCENDING'],
      ['jobMatches', 'userId:ASCENDING', 'createdAt:DESCENDING'],
      ['recommendationActions', 'userId:ASCENDING', 'analysisId:ASCENDING'],
      ['skillRoadmaps', 'userId:ASCENDING', 'createdAt:DESCENDING'],
      ['notificationJobs', 'status:ASCENDING', 'nextAttemptAtMs:ASCENDING'],
      ['notificationJobs', 'userId:ASCENDING', 'createdAtMs:DESCENDING'],
    ];

    expect(idxJson.indexes).toHaveLength(expectedIndexes.length);
    for (const [col, f1, f2] of expectedIndexes) {
      const match = idxJson.indexes.find(
        (entry: any) =>
          entry.collectionGroup === col &&
          entry.queryScope === 'COLLECTION' &&
          entry.fields.map((f: any) => `${f.fieldPath}:${f.order}`).join('|') === `${f1}|${f2}`
      );
      expect(match).toBeDefined();
    }
  });
});
