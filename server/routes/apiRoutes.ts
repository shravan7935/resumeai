import { Router } from 'express';
import { handleResumeUpload } from '../middleware/uploadMiddleware';
import { rejectMethodNotAllowed } from '../middleware/authMiddleware';
import { getHealth } from '../controllers/healthController';
import { analyzeResumeController } from '../controllers/resumeAnalysisController';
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

export function createApiRouter(): Router {
  const router = Router();

  // Health
  router.get('/api/health', getHealth);
  router.all('/api/health', rejectMethodNotAllowed('GET'));

  // AI Resume Analysis
  router.post('/api/analyze-resume', handleResumeUpload, analyzeResumeController);
  router.all('/api/analyze-resume', rejectMethodNotAllowed('POST'));

  // AI Job Match
  router.post('/api/job-match', jobMatchController);
  router.all('/api/job-match', rejectMethodNotAllowed('POST'));

  // AI Bullet Rewrite
  router.post('/api/rewrite-bullet', rewriteBulletController);
  router.all('/api/rewrite-bullet', rejectMethodNotAllowed('POST'));

  // AI Cover Letter & Export
  router.post('/api/cover-letter', generateCoverLetterController);
  router.all('/api/cover-letter', rejectMethodNotAllowed('POST'));

  router.post('/api/cover-letter/export/pdf', exportCoverLetterPdfController);
  router.all('/api/cover-letter/export/pdf', rejectMethodNotAllowed('POST'));

  // Account Cache Purge
  router.delete('/api/account', deleteAccountCache);
  router.all('/api/account', rejectMethodNotAllowed('DELETE'));

  // Skill Gap & Roadmap
  router.post('/api/skill-gap', skillGapController);
  router.all('/api/skill-gap', rejectMethodNotAllowed('POST'));

  // Notifications
  router.get('/api/notifications/status', getNotificationStatus);
  router.all('/api/notifications/status', rejectMethodNotAllowed('GET'));

  router.post('/api/notifications/events', triggerApplicationNotificationEvent);
  router.all('/api/notifications/events', rejectMethodNotAllowed('POST'));

  // Analysis Report Exports
  router.get('/api/analyses/:id/export/pdf', exportAnalysisPdf);
  router.get('/api/analyses/:id/export/markdown', exportAnalysisMarkdown);
  router.get('/api/analyses/:id/export/summary', exportAnalysisSummary);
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
