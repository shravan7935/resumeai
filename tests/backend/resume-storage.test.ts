import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import PDFDocument from 'pdfkit';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isUnsafeResumeStorageDir,
  resolveDefaultResumeStorageDir,
} from '../../server/config/env';
import { handleResumeUpload } from '../../server/middleware/uploadMiddleware';
import { rejectMethodNotAllowed } from '../../server/middleware/authMiddleware';
import { createResumeStorageControllers } from '../../server/controllers/resumeStorageController';
import { ResumeMetadataRepository } from '../../server/repositories/resumeMetadataRepository';
import { LocalDiskResumeFileStorageProvider } from '../../server/services/resumeStorageService';
import { validateResumeBuffer } from '../../server/utils/fileValidation';
import * as authRepository from '../../server/repositories/authRepository';
import { app as mainApp } from '../../server';

function createPdfBuffer(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.text(text);
    doc.end();
  });
}

function createFakeDocxBuffer(): Buffer {
  // Valid ZIP local file header PK\x03\x04 + [Content_Types].xml marker
  const header = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  const marker = Buffer.from('[Content_Types].xmlword/document.xml', 'utf8');
  return Buffer.concat([header, marker]);
}

describe('Phase 4 Step 1 — Private Backend Resume File Storage', () => {
  let tempRoot: string;
  let resumeDir: string;
  let stateDir: string;
  let storageProvider: LocalDiskResumeFileStorageProvider;
  let metadataRepo: ResumeMetadataRepository;
  let testApp: express.Express;

  const userAToken = 'headerA.payloadA.sigA';
  const userBToken = 'headerB.payloadB.sigB';
  const uidA = 'uid-storage-user-a';
  const uidB = 'uid-storage-user-b';

  beforeEach(async () => {
    vi.restoreAllMocks();
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'resumeai-storage-test-'));
    resumeDir = path.join(tempRoot, 'resumes');
    stateDir = path.join(tempRoot, 'state');
    process.env.RESUME_STORAGE_DIR = resumeDir;
    process.env.STATE_STORAGE_DIR = stateDir;

    storageProvider = new LocalDiskResumeFileStorageProvider(resumeDir);
    metadataRepo = new ResumeMetadataRepository(stateDir);

    vi.spyOn(authRepository, 'verifyFirebaseToken').mockImplementation(async (token: string) => {
      if (token === userAToken) return uidA;
      if (token === userBToken) return uidB;
      return null;
    });

    const controllers = createResumeStorageControllers({
      storageProvider,
      metadataRepository: metadataRepo,
    });

    testApp = express();
    testApp.use(express.json());
    testApp.post('/api/resumes', handleResumeUpload, controllers.uploadResume);
    testApp.all('/api/resumes', rejectMethodNotAllowed('POST'));
    testApp.get('/api/resumes/:resumeId/download', controllers.downloadResume);
    testApp.get('/api/resumes/:resumeId/text', controllers.getResumeText);
    testApp.put('/api/resumes/:resumeId', handleResumeUpload, controllers.replaceResume);
    testApp.delete('/api/resumes/:resumeId', controllers.deleteResume);
  });

  afterEach(async () => {
    delete process.env.RESUME_STORAGE_DIR;
    delete process.env.STATE_STORAGE_DIR;
    delete process.env.MAX_RESUMES_PER_USER;
    delete process.env.MAX_RESUME_STORAGE_BYTES_PER_USER;
    vi.restoreAllMocks();
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  });

  it('resolves default resume storage directory outside OneDrive, public/, and dist/', () => {
    const defaultDir = resolveDefaultResumeStorageDir();
    expect(isUnsafeResumeStorageDir(defaultDir).unsafe).toBe(false);
    expect(isUnsafeResumeStorageDir('C:\\Users\\demo\\OneDrive\\Desktop\\resumes').unsafe).toBe(true);
    expect(isUnsafeResumeStorageDir(path.join(process.cwd(), 'public', 'uploads')).unsafe).toBe(true);
    expect(isUnsafeResumeStorageDir(path.join(process.cwd(), 'dist', 'uploads')).unsafe).toBe(true);
  });

  it('validates PDF/DOCX magic bytes and rejects spoofed, empty, or oversized files', async () => {
    const validPdf = await createPdfBuffer('Experienced backend developer with Node.js and TypeScript.');
    const checkedPdf = validateResumeBuffer(validPdf, {
      originalFileName: '../../evil/../Sudhir Resume.pdf',
      mimeType: 'application/pdf',
    });
    expect(checkedPdf.ext).toBe('pdf');
    expect(checkedPdf.sanitizedFileName).toBe('Sudhir_Resume.pdf');

    const checkedDocx = validateResumeBuffer(createFakeDocxBuffer(), {
      originalFileName: 'Resume.docx',
    });
    expect(checkedDocx.ext).toBe('docx');

    expect(() =>
      validateResumeBuffer(Buffer.from('<script>alert(1)</script>'), {
        originalFileName: 'fake.pdf',
        mimeType: 'application/pdf',
      })
    ).toThrow(/signature/i);

    expect(() =>
      validateResumeBuffer(Buffer.from('not-a-zip'), {
        originalFileName: 'fake.docx',
      })
    ).toThrow(/signature/i);

    expect(() =>
      validateResumeBuffer(Buffer.alloc(0), { originalFileName: 'empty.pdf' })
    ).toThrow(/empty/i);

    expect(() =>
      validateResumeBuffer(Buffer.alloc(5 * 1024 * 1024 + 1, 0x25), {
        originalFileName: 'too-big.pdf',
      })
    ).toThrow(/exceeds/i);
  });

  it('blocks path traversal and cross-UID access at the storage provider layer', async () => {
    const pdf = await createPdfBuffer('Private resume content');
    const stored = await storageProvider.putObject({
      uid: uidA,
      objectId: 'res-1',
      ext: 'pdf',
      buffer: pdf,
      mimeType: 'application/pdf',
      contentHash: 'hash1',
    });

    expect(stored.storageKey).toBe(`users/${uidA}/resumes/res-1.pdf`);
    await expect(storageProvider.getObject(stored.storageKey, uidB)).rejects.toThrow(
      /Cross-user storage key access denied/i
    );
    await expect(storageProvider.deleteObject(stored.storageKey, uidB)).rejects.toThrow(
      /Cross-user storage key access denied/i
    );
    await expect(
      storageProvider.getObject(`users/${uidA}/resumes/../../secret.pdf`, uidA)
    ).rejects.toThrow(/Malformed resume storage key/i);
  });

  it('enforces auth, UID isolation, download headers, text extraction, and no public downloadUrl', async () => {
    const pdf = await createPdfBuffer(
      'Sudhir Chaudhary Full Stack Developer React Node TypeScript PostgreSQL Docker'
    );

    // Unauthenticated rejected (401)
    const unauthRes = await request(testApp)
      .post('/api/resumes')
      .attach('resume', pdf, 'Sudhir_Resume.pdf');
    expect(unauthRes.status).toBe(401);

    // Legacy .doc rejected (400)
    const docReject = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .attach('resume', Buffer.from('legacy word'), {
        filename: 'old.doc',
        contentType: 'application/msword',
      });
    expect(docReject.status).toBe(400);

    // User A uploads genuine PDF
    const uploadRes = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Full Stack Developer')
      .field('experienceLevel', 'Fresher')
      .attach('resume', pdf, 'Sudhir_Resume.pdf');

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.deduplicated).toBe(false);
    expect(uploadRes.body.resume.userId).toBe(uidA);
    expect(uploadRes.body.resume.storageProvider).toBe('backend_fs');
    expect(uploadRes.body.resume.downloadUrl).toBe('');

    const resumeId = uploadRes.body.resume.id;

    // User A can download with strict attachment security headers
    const downloadA = await request(testApp)
      .get(`/api/resumes/${resumeId}/download`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(downloadA.status).toBe(200);
    expect(downloadA.headers['content-disposition']).toContain('attachment;');
    expect(downloadA.headers['x-content-type-options']).toBe('nosniff');
    expect(downloadA.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(downloadA.body, pdf)).toBe(0);

    // User A can retrieve extracted text
    const textA = await request(testApp)
      .get(`/api/resumes/${resumeId}/text`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(textA.status).toBe(200);
    expect(textA.body.text).toContain('Sudhir Chaudhary');

    // User B is forbidden from downloading, reading text, replacing, or deleting User A's resume
    expect(
      (await request(testApp).get(`/api/resumes/${resumeId}/download`).set('Authorization', `Bearer ${userBToken}`)).status
    ).toBe(403);
    expect(
      (await request(testApp).get(`/api/resumes/${resumeId}/text`).set('Authorization', `Bearer ${userBToken}`)).status
    ).toBe(403);
    expect(
      (await request(testApp).delete(`/api/resumes/${resumeId}`).set('Authorization', `Bearer ${userBToken}`)).status
    ).toBe(403);
    expect(
      (
        await request(testApp)
          .put(`/api/resumes/${resumeId}`)
          .set('Authorization', `Bearer ${userBToken}`)
          .attach('resume', pdf, 'hijack.pdf')
      ).status
    ).toBe(403);
  });

  it('deduplicates identical uploads and preserves shared blobs across single-record deletion', async () => {
    const pdf = await createPdfBuffer('Deduplicated Resume Content 2026');

    const first = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Backend Developer')
      .field('experienceLevel', 'Junior')
      .attach('resume', pdf, 'MyResume.pdf');
    expect(first.status).toBe(201);

    // Exact duplicate returns deduplicated: true
    const dupExact = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Backend Developer')
      .field('experienceLevel', 'Junior')
      .attach('resume', pdf, 'MyResume.pdf');
    expect(dupExact.status).toBe(200);
    expect(dupExact.body.deduplicated).toBe(true);
    expect(dupExact.body.resume.id).toBe(first.body.resume.id);

    // Different targetRole reuses existing binary on disk
    const secondRole = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Platform Engineer')
      .field('experienceLevel', 'Junior')
      .attach('resume', pdf, 'MyResume.pdf');
    expect(secondRole.status).toBe(201);
    expect(secondRole.body.resume.storageKey).toBe(first.body.resume.storageKey);
    expect((await storageProvider.getUserUsage(uidA)).fileCount).toBe(1);

    // Delete first record -> binary preserved for second record
    const delFirst = await request(testApp)
      .delete(`/api/resumes/${first.body.resume.id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(delFirst.status).toBe(200);
    expect(await storageProvider.existsObject(first.body.resume.storageKey, uidA)).toBe(true);

    // Delete second record -> binary cleaned up cleanly
    const delSecond = await request(testApp)
      .delete(`/api/resumes/${secondRole.body.resume.id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(delSecond.status).toBe(200);
    expect(await storageProvider.existsObject(first.body.resume.storageKey, uidA)).toBe(false);
  });

  it('replaces files cleanly and cleans up orphaned files when metadata save fails', async () => {
    const pdf1 = await createPdfBuffer('Version 1 Resume');
    const pdf2 = await createPdfBuffer('Version 2 Resume Updated');

    const upload = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Engineer')
      .field('experienceLevel', 'Mid')
      .attach('resume', pdf1, 'v1.pdf');

    const resumeId = upload.body.resume.id;
    const oldKey = upload.body.resume.storageKey;

    const replaced = await request(testApp)
      .put(`/api/resumes/${resumeId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .attach('resume', pdf2, 'v2.pdf');
    expect(replaced.status).toBe(200);
    expect(replaced.body.resume.fileName).toBe('v2.pdf');
    expect(replaced.body.resume.storageKey).not.toBe(oldKey);
    expect(await storageProvider.existsObject(oldKey, uidA)).toBe(false);

    // Simulate metadata save failure -> newly written orphan binary must be cleaned up
    vi.spyOn(metadataRepo, 'save').mockRejectedValueOnce(new Error('Simulated Firestore outage'));
    const pdf3 = await createPdfBuffer('Version 3 Should Roll Back');
    const failedUpload = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'Architect')
      .field('experienceLevel', 'Senior')
      .attach('resume', pdf3, 'v3.pdf');

    expect(failedUpload.status).toBe(500);
    expect((await storageProvider.getUserUsage(uidA)).fileCount).toBe(1);
  });

  it('enforces per-user storage quotas and purges user files on DELETE /api/account', async () => {
    process.env.MAX_RESUMES_PER_USER = '1';
    const pdf1 = await createPdfBuffer('Quota PDF One');
    const pdf2 = await createPdfBuffer('Quota PDF Two');

    const okRes = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'QA')
      .field('experienceLevel', 'Fresher')
      .attach('resume', pdf1, 'q1.pdf');
    expect(okRes.status).toBe(201);

    const quotaRes = await request(testApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userAToken}`)
      .field('targetRole', 'QA')
      .field('experienceLevel', 'Fresher')
      .attach('resume', pdf2, 'q2.pdf');
    expect(quotaRes.status).toBe(413);
    expect(quotaRes.body.error.code).toBe('STORAGE_QUOTA_EXCEEDED');

    // Also test main app DELETE /api/account removes user resume directory
    const storedDefault = await request(mainApp)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${userBToken}`)
      .field('targetRole', 'Dev')
      .field('experienceLevel', 'Junior')
      .attach('resume', pdf2, 'account-delete.pdf');
    expect(storedDefault.status).toBe(201);

    const delAcc = await request(mainApp)
      .delete('/api/account')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(delAcc.status).toBe(200);
    expect((await storageProvider.getUserUsage(uidB)).fileCount).toBe(0);
  });
});
