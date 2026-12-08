import crypto from 'crypto';
import path from 'path';
import { Response } from 'express';
import { detectServerlessRuntime, getServerConfig } from '../config/env';
import { authenticateBearerRequest } from '../middleware/authMiddleware';
import { enforceAuthenticatedRateLimit } from '../middleware/rateLimitMiddleware';
import {
  BackendResumeRecord,
  resumeMetadataRepository,
  ResumeMetadataPersistenceError,
  ResumeMetadataRepository,
} from '../repositories/resumeMetadataRepository';
import { extractResumeTextFromBuffer, ResumeExtractionError } from '../resumeTextExtractor';
import {
  defaultResumeStorageProvider,
  parseBackendStorageKey,
  ResumeFileStorageProvider,
} from '../services/resumeStorageService';
import { AuthenticatedRequest } from '../types';
import {
  ResumeFileValidationError,
  sanitizeResumeFileName,
  validateResumeBuffer,
} from '../utils/fileValidation';

export interface ResumeControllerDeps {
  storageProvider: ResumeFileStorageProvider;
  metadataRepository: ResumeMetadataRepository;
}

const defaultDeps: ResumeControllerDeps = {
  storageProvider: defaultResumeStorageProvider,
  metadataRepository: resumeMetadataRepository,
};

function isValidResourceId(id: string): boolean {
  return /^[a-zA-Z0-9_\-]{1,128}$/.test(id);
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  requestId: string
): Response {
  return res.status(status).json({
    success: false,
    error: { code, message },
    requestId,
  });
}

function handleControllerError(res: Response, err: unknown, requestId: string, fallbackMsg: string): Response {
  if (err instanceof ResumeFileValidationError || err instanceof ResumeMetadataPersistenceError) {
    return sendError(res, err.statusCode, err.code, err.message, requestId);
  }
  if (err instanceof ResumeExtractionError) {
    return sendError(res, 422, 'EXTRACTION_FAILED', err.message, requestId);
  }

  const fsErr = err as { code?: unknown } | null;
  const fsCode = typeof fsErr?.code === 'string' ? fsErr.code : '';
  if (fsCode === 'ENOSPC' || fsCode === 'EDQUOT') {
    console.error(`[ResumeStorageController] [${requestId}] Storage capacity error (${fsCode})`);
    return sendError(
      res,
      507,
      'STORAGE_CAPACITY_EXCEEDED',
      'Private resume storage capacity is temporarily exhausted. Please try again later.',
      requestId
    );
  }
  if (
    fsCode === 'EACCES' ||
    fsCode === 'EPERM' ||
    fsCode === 'EROFS' ||
    fsCode === 'EIO' ||
    fsCode === 'ENOENT'
  ) {
    console.error(`[ResumeStorageController] [${requestId}] Storage filesystem error (${fsCode})`);
    return sendError(
      res,
      503,
      'STORAGE_UNAVAILABLE',
      'Private resume storage is temporarily unavailable. Please try again later.',
      requestId
    );
  }

  console.error(`[ResumeStorageController] [${requestId}] Unhandled storage error:`, err);
  return sendError(res, 500, 'INTERNAL_ERROR', fallbackMsg, requestId);
}

export function createResumeStorageControllers(deps: ResumeControllerDeps = defaultDeps) {
  const { storageProvider, metadataRepository } = deps;

  return {
    async uploadResume(req: AuthenticatedRequest, res: Response): Promise<Response> {
      const requestStartMs = Date.now();
      const requestId = req.requestId || crypto.randomUUID();
      const auth = await authenticateBearerRequest(req, res, {
        missingHeaderCode: 'UNAUTHORIZED',
        missingHeaderMessage: 'Authentication required to upload resumes.',
      });
      if (!auth) return res;
      const authMs = Date.now() - requestStartMs;

      const { uid, idToken } = auth;
      if (
        !(await enforceAuthenticatedRateLimit(req, res, {
          bucket: 'storage_write',
          uid,
          idToken,
          message: 'Too many resume uploads. Please wait before uploading again.',
        }))
      ) {
        return res;
      }

      if (!req.file || !req.file.buffer) {
        return sendError(res, 400, 'MISSING_FILE', 'Please attach a PDF or DOCX resume file.', requestId);
      }

      if (detectServerlessRuntime().isServerless && storageProvider.providerName === 'backend_fs') {
        return sendError(
          res,
          503,
          'SERVERLESS_STORAGE_UNSUPPORTED',
          'Durable remote object storage is not configured for this serverless deployment. Please configure a remote object storage provider (e.g., Cloudflare R2 / S3) or use a persistent Express host.',
          requestId
        );
      }

      const cfg = getServerConfig();
      const targetRole = String(req.body?.targetRole || '').trim();
      const experienceLevel = String(req.body?.experienceLevel || '').trim();
      const jobDescription = String(req.body?.jobDescription || '').trim();

      let wroteNewObject = false;
      let newlyStoredKey = '';

      try {
        const validated = validateResumeBuffer(req.file.buffer, {
          originalFileName: req.file.originalname,
          mimeType: req.file.mimetype,
          maxSizeBytes: cfg.maxResumeFileSizeBytes,
        });

        const metaListStartMs = Date.now();
        const existingList = await metadataRepository.listByUser(uid, idToken);
        const metadataListMs = Date.now() - metaListStartMs;

        // 1. Same-file active deduplication (same hash and filename for this user)
        const targetFileName = path.basename(req.file!.originalname.trim() || validated.sanitizedFileName);
        const exactDuplicate = existingList.find(
          (rec) =>
            !rec.deletedAt &&
            rec.contentHash === validated.contentHash &&
            rec.fileName === targetFileName &&
            (rec.storageProvider === 'backend_fs' || rec.storageProvider === 'tigris') &&
            Boolean(rec.storageKey)
        );

        if (exactDuplicate && exactDuplicate.storageKey) {
          const blobExists = await storageProvider.existsObject(exactDuplicate.storageKey, uid);
          if (blobExists) {
            const updatedRecord =
              exactDuplicate.targetRole !== targetRole ||
              exactDuplicate.experienceLevel !== experienceLevel ||
              (exactDuplicate.jobDescription || '') !== jobDescription
                ? await metadataRepository.update(
                    exactDuplicate.id,
                    uid,
                    {
                      targetRole,
                      experienceLevel,
                      jobDescription,
                      updatedAt: new Date().toISOString(),
                    },
                    idToken
                  )
                : exactDuplicate;
            return res.status(200).json({
              success: true,
              deduplicated: true,
              resume: updatedRecord,
              requestId,
            });
          }
        }

        // 2. Content-level blob deduplication across user's resumes
        let storageKey = '';
        let usageCheckMs = 0;
        let storagePutMs = 0;
        const reusableRecord = existingList.find(
          (rec) =>
            (rec.storageProvider === 'backend_fs' || rec.storageProvider === 'tigris') &&
            Boolean(rec.storageKey) &&
            rec.contentHash === validated.contentHash
        );

        if (reusableRecord?.storageKey) {
          const blobExists = await storageProvider.existsObject(reusableRecord.storageKey, uid);
          if (blobExists) {
            storageKey = reusableRecord.storageKey;
          }
        }

        const resumeId = `res-${crypto.randomUUID()}`;

        if (!storageKey) {
          // Check per-user quota only when storing a new distinct binary
          const usageStartMs = Date.now();
          const usage = await storageProvider.getUserUsage(uid);
          usageCheckMs = Date.now() - usageStartMs;
          if (usage.fileCount >= cfg.maxResumesPerUser) {
            return sendError(
              res,
              413,
              'STORAGE_QUOTA_EXCEEDED',
              `Maximum limit of ${cfg.maxResumesPerUser} stored resume files reached. Please delete unused resumes first.`,
              requestId
            );
          }
          if (usage.totalBytes + validated.sizeBytes > cfg.maxResumeStorageBytesPerUser) {
            return sendError(
              res,
              413,
              'STORAGE_QUOTA_EXCEEDED',
              'User resume storage quota exceeded. Please delete unused resumes before uploading.',
              requestId
            );
          }

          const putStartMs = Date.now();
          const stored = await storageProvider.putObject({
            uid,
            objectId: resumeId,
            ext: validated.ext,
            buffer: req.file.buffer,
            mimeType: validated.mimeType,
            contentHash: validated.contentHash,
          });
          storagePutMs = Date.now() - putStartMs;
          storageKey = stored.storageKey;
          wroteNewObject = true;
          newlyStoredKey = storageKey;
        }

        const nowIso = new Date().toISOString();
        const displayName = sanitizeResumeFileName(validated.originalFileName, validated.ext);
        const record: BackendResumeRecord = {
          id: resumeId,
          userId: uid,
          fileName: displayName,
          fileType: validated.mimeType,
          fileSize: validated.sizeBytes,
          storageProvider: storageProvider.providerName,
          storageKey,
          storagePath: `users/${uid}/resumes/${resumeId}/${validated.sanitizedFileName}`,
          downloadUrl: '',
          contentHash: validated.contentHash,
          targetRole,
          experienceLevel,
          jobDescription,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const metaSaveStartMs = Date.now();
        await metadataRepository.save(record, idToken);
        const metadataSaveMs = Date.now() - metaSaveStartMs;

        console.info(
          `[ResumeStorage] [${requestId}] Upload stored: provider=${storageProvider.providerName} size=${validated.sizeBytes}B authMs=${authMs} metaListMs=${metadataListMs} usageMs=${usageCheckMs} putMs=${storagePutMs} metaSaveMs=${metadataSaveMs} totalMs=${Date.now() - requestStartMs}`
        );

        return res.status(201).json({
          success: true,
          deduplicated: false,
          resume: record,
          requestId,
        });
      } catch (err: unknown) {
        if (wroteNewObject && newlyStoredKey) {
          try {
            await storageProvider.deleteObject(newlyStoredKey, uid);
          } catch (cleanupErr) {
            console.error('[ResumeStorageController] Orphan cleanup failed:', cleanupErr);
          }
        }
        return handleControllerError(
          res,
          err,
          requestId,
          'Unable to store resume file right now. Please try again.'
        );
      }
    },

    async downloadResume(req: AuthenticatedRequest, res: Response): Promise<Response | void> {
      const requestId = req.requestId || crypto.randomUUID();
      const auth = await authenticateBearerRequest(req, res, {
        missingHeaderCode: 'UNAUTHORIZED',
        missingHeaderMessage: 'Authentication required to download resumes.',
      });
      if (!auth) return;

      const { uid, idToken } = auth;
      if (
        !(await enforceAuthenticatedRateLimit(req, res, {
          bucket: 'storage_read',
          uid,
          idToken,
          message: 'Too many download requests. Please try again shortly.',
        }))
      ) {
        return;
      }

      const resumeId = (req.params.resumeId || '').trim();
      if (!resumeId || !isValidResourceId(resumeId)) {
        return sendError(res, 400, 'INVALID_RESUME_ID', 'Valid resume ID is required.', requestId);
      }

      try {
        const lookup = await metadataRepository.getById(resumeId, idToken);
        if (lookup.forbidden) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to access this resume.', requestId);
        }
        if (!lookup.exists || !lookup.record) {
          return sendError(res, 404, 'OBJECT_NOT_FOUND', 'This resume file could not be found.', requestId);
        }
        if (lookup.record.userId !== uid) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to access this resume.', requestId);
        }

        const storageKey = lookup.record.storageKey || '';
        const parsedKey = parseBackendStorageKey(storageKey);
        if (!parsedKey || parsedKey.uid !== uid) {
          return sendError(
            res,
            404,
            'NO_BACKEND_FILE',
            'This resume is not stored in backend private storage.',
            requestId
          );
        }

        let buffer: Buffer;
        try {
          buffer = await storageProvider.getObject(storageKey, uid);
        } catch (readErr: any) {
          if (readErr?.code === 'ENOENT') {
            return sendError(
              res,
              404,
              'OBJECT_NOT_FOUND',
              'This resume file could not be found in storage. Please upload it again.',
              requestId
            );
          }
          throw readErr;
        }

        const safeName = sanitizeResumeFileName(lookup.record.fileName, parsedKey.ext);
        res.setHeader('Content-Type', lookup.record.fileType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(buffer.length));
        res.status(200).send(buffer);
      } catch (err: unknown) {
        return handleControllerError(
          res,
          err,
          requestId,
          'Unable to download resume file.'
        );
      }
    },

    async getResumeText(req: AuthenticatedRequest, res: Response): Promise<Response> {
      const requestId = req.requestId || crypto.randomUUID();
      const auth = await authenticateBearerRequest(req, res, {
        missingHeaderCode: 'UNAUTHORIZED',
        missingHeaderMessage: 'Authentication required to read resume text.',
      });
      if (!auth) return res;

      const { uid, idToken } = auth;
      if (
        !(await enforceAuthenticatedRateLimit(req, res, {
          bucket: 'storage_read',
          uid,
          idToken,
          message: 'Too many resume text requests. Please try again shortly.',
        }))
      ) {
        return res;
      }

      const resumeId = (req.params.resumeId || '').trim();
      if (!resumeId || !isValidResourceId(resumeId)) {
        return sendError(res, 400, 'INVALID_RESUME_ID', 'Valid resume ID is required.', requestId);
      }

      try {
        const lookup = await metadataRepository.getById(resumeId, idToken);
        if (lookup.forbidden) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to access this resume.', requestId);
        }
        if (!lookup.exists || !lookup.record) {
          return sendError(res, 404, 'OBJECT_NOT_FOUND', 'Resume record not found.', requestId);
        }
        if (lookup.record.userId !== uid) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to access this resume.', requestId);
        }

        const storageKey = lookup.record.storageKey || '';
        const parsedKey = parseBackendStorageKey(storageKey);
        if (!parsedKey || parsedKey.uid !== uid) {
          return sendError(res, 404, 'NO_BACKEND_FILE', 'No backend resume file found for this record.', requestId);
        }

        let buffer: Buffer;
        try {
          buffer = await storageProvider.getObject(storageKey, uid);
        } catch (readErr: any) {
          if (readErr?.code === 'ENOENT') {
            return sendError(res, 404, 'OBJECT_NOT_FOUND', 'Stored resume file missing.', requestId);
          }
          throw readErr;
        }

        const extracted = await extractResumeTextFromBuffer(
          buffer,
          lookup.record.fileName,
          lookup.record.fileType
        );

        return res.status(200).json({
          success: true,
          text: extracted.text,
          characterCount: extracted.characterCount,
          fileName: lookup.record.fileName,
          requestId,
        });
      } catch (err: unknown) {
        return handleControllerError(
          res,
          err,
          requestId,
          'Unable to extract text from stored resume.'
        );
      }
    },

    async replaceResume(req: AuthenticatedRequest, res: Response): Promise<Response> {
      const requestId = req.requestId || crypto.randomUUID();
      const auth = await authenticateBearerRequest(req, res, {
        missingHeaderCode: 'UNAUTHORIZED',
        missingHeaderMessage: 'Authentication required to replace resumes.',
      });
      if (!auth) return res;

      const { uid, idToken } = auth;
      if (
        !(await enforceAuthenticatedRateLimit(req, res, {
          bucket: 'storage_write',
          uid,
          idToken,
          message: 'Too many resume update requests. Please wait before retrying.',
        }))
      ) {
        return res;
      }

      const resumeId = (req.params.resumeId || '').trim();
      if (!resumeId || !isValidResourceId(resumeId)) {
        return sendError(res, 400, 'INVALID_RESUME_ID', 'Valid resume ID is required.', requestId);
      }
      if (!req.file || !req.file.buffer) {
        return sendError(res, 400, 'MISSING_FILE', 'Please attach a replacement PDF or DOCX file.', requestId);
      }

      const cfg = getServerConfig();
      let wroteNewObject = false;
      let newStorageKey = '';

      try {
        const lookup = await metadataRepository.getById(resumeId, idToken);
        if (lookup.forbidden) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to replace this resume.', requestId);
        }
        if (!lookup.exists || !lookup.record) {
          return sendError(res, 404, 'OBJECT_NOT_FOUND', 'Resume to replace does not exist.', requestId);
        }
        if (lookup.record.userId !== uid) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to replace this resume.', requestId);
        }

        const validated = validateResumeBuffer(req.file.buffer, {
          originalFileName: req.file.originalname,
          mimeType: req.file.mimetype,
          maxSizeBytes: cfg.maxResumeFileSizeBytes,
        });

        const metaListStartMs = Date.now();
        const existingList = await metadataRepository.listByUser(uid, idToken);
        const metadataListMs = Date.now() - metaListStartMs;
        const reusable = existingList.find(
          (rec) =>
            (rec.storageProvider === 'backend_fs' || rec.storageProvider === 'tigris') &&
            Boolean(rec.storageKey) &&
            rec.contentHash === validated.contentHash
        );

        if (reusable?.storageKey && (await storageProvider.existsObject(reusable.storageKey, uid))) {
          newStorageKey = reusable.storageKey;
        } else {
          const objectId = `${resumeId}-${crypto.randomUUID().slice(0, 8)}`;
          const stored = await storageProvider.putObject({
            uid,
            objectId,
            ext: validated.ext,
            buffer: req.file.buffer,
            mimeType: validated.mimeType,
            contentHash: validated.contentHash,
          });
          newStorageKey = stored.storageKey;
          wroteNewObject = true;
        }

        const oldStorageKey = lookup.record.storageKey || '';
        const nowIso = new Date().toISOString();
        const updatedRecord: BackendResumeRecord = {
          ...lookup.record,
          fileName: sanitizeResumeFileName(validated.originalFileName, validated.ext),
          fileType: validated.mimeType,
          fileSize: validated.sizeBytes,
          storageProvider: storageProvider.providerName,
          storageKey: newStorageKey,
          storagePath: `users/${uid}/resumes/${resumeId}/${validated.sanitizedFileName}`,
          downloadUrl: '',
          contentHash: validated.contentHash,
          targetRole:
            req.body?.targetRole !== undefined && String(req.body.targetRole).trim()
              ? String(req.body.targetRole).trim()
              : lookup.record.targetRole,
          experienceLevel:
            req.body?.experienceLevel !== undefined && String(req.body.experienceLevel).trim()
              ? String(req.body.experienceLevel).trim()
              : lookup.record.experienceLevel,
          jobDescription:
            req.body?.jobDescription !== undefined
              ? String(req.body.jobDescription).trim()
              : lookup.record.jobDescription,
          deletedAt: null,
          updatedAt: nowIso,
        };

        await metadataRepository.save(updatedRecord, idToken);

        // Safely delete unreferenced old backend binary after metadata commit
        if (oldStorageKey && oldStorageKey !== newStorageKey) {
          const stillReferenced = existingList.some(
            (rec) => rec.id !== resumeId && rec.storageKey === oldStorageKey
          );
          if (!stillReferenced && parseBackendStorageKey(oldStorageKey)?.uid === uid) {
            try {
              await storageProvider.deleteObject(oldStorageKey, uid);
            } catch (cleanupErr) {
              console.warn('[ResumeStorageController] Old file cleanup warning:', cleanupErr);
            }
          }
        }

        return res.status(200).json({
          success: true,
          resume: updatedRecord,
          requestId,
        });
      } catch (err: unknown) {
        if (wroteNewObject && newStorageKey) {
          try {
            await storageProvider.deleteObject(newStorageKey, uid);
          } catch (cleanupErr) {
            console.error('[ResumeStorageController] Replacement rollback failed:', cleanupErr);
          }
        }
        return handleControllerError(
          res,
          err,
          requestId,
          'Unable to replace resume file.'
        );
      }
    },

    async deleteResume(req: AuthenticatedRequest, res: Response): Promise<Response> {
      const requestId = req.requestId || crypto.randomUUID();
      const auth = await authenticateBearerRequest(req, res, {
        missingHeaderCode: 'UNAUTHORIZED',
        missingHeaderMessage: 'Authentication required to delete resumes.',
      });
      if (!auth) return res;

      const { uid, idToken } = auth;
      if (
        !(await enforceAuthenticatedRateLimit(req, res, {
          bucket: 'storage_write',
          uid,
          idToken,
          message: 'Too many delete requests. Please wait before retrying.',
        }))
      ) {
        return res;
      }

      const resumeId = (req.params.resumeId || '').trim();
      const forcePermanent = req.query.forcePermanent === 'true';

      if (!resumeId || !isValidResourceId(resumeId)) {
        return sendError(res, 400, 'INVALID_RESUME_ID', 'Valid resume ID is required.', requestId);
      }

      try {
        const lookup = await metadataRepository.getById(resumeId, idToken);
        if (lookup.forbidden) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to delete this resume.', requestId);
        }
        if (!lookup.exists || !lookup.record) {
          return sendError(res, 404, 'OBJECT_NOT_FOUND', 'Resume not found.', requestId);
        }
        if (lookup.record.userId !== uid) {
          return sendError(res, 403, 'FORBIDDEN_RESOURCE', 'You do not have permission to delete this resume.', requestId);
        }

        if (!forcePermanent) {
          const hasAnalyses = await metadataRepository.hasReferencingAnalyses(resumeId, uid, idToken);
          if (hasAnalyses) {
            const softDeletedRecord: BackendResumeRecord = {
              ...lookup.record,
              deletedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            await metadataRepository.save(softDeletedRecord, idToken);
            return res.status(200).json({
              success: true,
              softDeleted: true,
              requestId,
            });
          }
        }

        const storageKey = lookup.record.storageKey || '';
        const metaListStartMs = Date.now();
        const existingList = await metadataRepository.listByUser(uid, idToken);
        const metadataListMs = Date.now() - metaListStartMs;
        await metadataRepository.deleteRecord(resumeId, idToken);

        const stillReferenced = Boolean(
          storageKey &&
            existingList.some((rec) => rec.id !== resumeId && rec.storageKey === storageKey)
        );
        if (storageKey && !stillReferenced && parseBackendStorageKey(storageKey)?.uid === uid) {
          await storageProvider.deleteObject(storageKey, uid);
        }

        return res.status(200).json({
          success: true,
          softDeleted: false,
          requestId,
        });
      } catch (err: unknown) {
        return handleControllerError(
          res,
          err,
          requestId,
          'Unable to delete resume right now.'
        );
      }
    },
  };
}

const defaultControllers = createResumeStorageControllers();
export const uploadResumeStorageController = defaultControllers.uploadResume;
export const downloadResumeStorageController = defaultControllers.downloadResume;
export const getResumeTextStorageController = defaultControllers.getResumeText;
export const replaceResumeStorageController = defaultControllers.replaceResume;
export const deleteResumeStorageController = defaultControllers.deleteResume;
