import { Router } from 'express';
import { handleResumeUpload } from '../middleware/uploadMiddleware';
import { rejectMethodNotAllowed } from '../middleware/authMiddleware';
import { createIpRateLimitMiddleware } from '../middleware/rateLimitMiddleware';
import { getHealth, getHealthDiagnostics } from '../controllers/healthController';
import { analyzeResumeController, createAnalysisJobController, getAnalysisJobStatusController } from '../controllers/resumeAnalysisController';
import { jobMatchController } from '../controllers/jobMatchController';
import { rewriteBulletController } from '../controllers/bulletRewriteController';
import {
  exportCoverLetterPdfController,
  generateCoverLetterController,
} from '../controllers/coverLetterController';
import { skillGapController } from '../controllers/skillGapController';
import { deleteAccountCache } from '../controllers/accountController';
import {
  exportAnalysisMarkdown,
  exportAnalysisPdf,
  exportAnalysisSummary,
} from '../controllers/exportController';
import {
  getNotificationStatus,
  triggerApplicationNotificationEvent,
} from '../controllers/notificationController';
import {
  deleteResumeStorageController,
  downloadResumeStorageController,
  getResumeTextStorageController,
  replaceResumeStorageController,
  uploadResumeStorageController,
} from '../controllers/resumeStorageController';

export function createApiRouter(): Router {
  const router = Router();

  const limitHealth = createIpRateLimitMiddleware('health');
  const limitDiagnostics = createIpRateLimitMiddleware('diagnostics');
  const limitStorageWriteIp = createIpRateLimitMiddleware('storage_write');
  const limitStorageReadIp = createIpRateLimitMiddleware('storage_read');
  const limitAiIp = createIpRateLimitMiddleware('ai');
  const limitReadIp = createIpRateLimitMiddleware('read');
  const limitExportPdfIp = createIpRateLimitMiddleware('export_pdf');
  const limitAccountDeleteIp = createIpRateLimitMiddleware('account_delete');
  const limitNotificationsIp = createIpRateLimitMiddleware('notifications_write');

  // Health (Public minimal status + Token-gated diagnostics)
  router.get('/api/health', limitHealth, getHealth);
  router.all('/api/health', rejectMethodNotAllowed('GET'));

  router.get('/api/health/diagnostics', limitDiagnostics, getHealthDiagnostics);
  router.all('/api/health/diagnostics', rejectMethodNotAllowed('GET'));

  // Authenticated Private Resume File Storage
  router.post('/api/resumes', limitStorageWriteIp, handleResumeUpload, uploadResumeStorageController);
  router.all('/api/resumes', rejectMethodNotAllowed('POST'));

  router.get('/api/resumes/:resumeId/download', limitStorageReadIp, downloadResumeStorageController);
  router.all('/api/resumes/:resumeId/download', rejectMethodNotAllowed('GET'));

  router.get('/api/resumes/:resumeId/text', limitStorageReadIp, getResumeTextStorageController);
  router.all('/api/resumes/:resumeId/text', rejectMethodNotAllowed('GET'));

  router.put('/api/resumes/:resumeId', limitStorageWriteIp, handleResumeUpload, replaceResumeStorageController);
  router.delete('/api/resumes/:resumeId', limitStorageWriteIp, deleteResumeStorageController);
  router.all('/api/resumes/:resumeId', rejectMethodNotAllowed('PUT, DELETE'));

  // AI Resume Analysis (Sync compatibility + Async Job Pipeline)
  router.post('/api/analyze-resume', limitAiIp, handleResumeUpload, analyzeResumeController);
  router.all('/api/analyze-resume', rejectMethodNotAllowed('POST'));

  router.post('/api/analyze-resume/jobs', limitAiIp, handleResumeUpload, createAnalysisJobController);
  router.all('/api/analyze-resume/jobs', rejectMethodNotAllowed('POST'));

  router.get('/api/analyze-resume/jobs/:jobId', limitReadIp, getAnalysisJobStatusController);
  router.all('/api/analyze-resume/jobs/:jobId', rejectMethodNotAllowed('GET'));

  // AI Job Match
  router.post('/api/job-match', limitAiIp, jobMatchController);
  router.all('/api/job-match', rejectMethodNotAllowed('POST'));

  // AI Bullet Rewrite
  router.post('/api/rewrite-bullet', limitAiIp, rewriteBulletController);
  router.all('/api/rewrite-bullet', rejectMethodNotAllowed('POST'));

  // AI Cover Letter & Export
  router.post('/api/cover-letter', limitAiIp, generateCoverLetterController);
  router.all('/api/cover-letter', rejectMethodNotAllowed('POST'));

  router.post('/api/cover-letter/export/pdf', limitExportPdfIp, exportCoverLetterPdfController);
  router.all('/api/cover-letter/export/pdf', rejectMethodNotAllowed('POST'));

  // Account Cache Purge
  router.delete('/api/account', limitAccountDeleteIp, deleteAccountCache);
  router.all('/api/account', rejectMethodNotAllowed('DELETE'));

  // Skill Gap & Roadmap
  router.post('/api/skill-gap', limitAiIp, skillGapController);
  router.all('/api/skill-gap', rejectMethodNotAllowed('POST'));

  // Notifications
  router.get('/api/notifications/status', limitReadIp, getNotificationStatus);
  router.all('/api/notifications/status', rejectMethodNotAllowed('GET'));

  router.post('/api/notifications/events', limitNotificationsIp, triggerApplicationNotificationEvent);
  router.all('/api/notifications/events', rejectMethodNotAllowed('POST'));

  // Analysis Report Exports
  router.get('/api/analyses/:id/export/pdf', limitExportPdfIp, exportAnalysisPdf);
  router.get('/api/analyses/:id/export/markdown', limitReadIp, exportAnalysisMarkdown);
  router.get('/api/analyses/:id/export/summary', limitReadIp, exportAnalysisSummary);
  router.all(
    [
      '/api/analyses/:id/export/pdf',
      '/api/analyses/:id/export/markdown',
      '/api/analyses/:id/export/summary',
    ],
    rejectMethodNotAllowed('GET')
  );

  return router;
}
