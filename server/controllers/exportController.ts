import crypto from 'crypto';
import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { generateAtsAuditPdf } from '../pdfReportGenerator';
import {
  generateActionPlanMarkdown,
  generateAtsAuditMarkdown,
  generateConciseSummaryMarkdown,
} from '../../src/services/markdownReportGenerator';
import { normalizeReportData, sanitizeFilename } from '../../src/utils/reportFormatter';
import { authenticateBearerRequest } from '../middleware/authMiddleware';
import { enforceAuthenticatedRateLimit } from '../middleware/rateLimitMiddleware';
import { getAuthenticatedAnalysis } from '../repositories/authRepository';
import { recordMetricError } from '../utils/metrics';

async function validateAndLoadOwnedAnalysis(
  req: AuthenticatedRequest,
  res: Response,
  bucket: 'export_pdf' | 'read' = 'read'
): Promise<{ analysisId: string; rawAnalysis: any } | null> {
  const requestId = req.requestId || crypto.randomUUID();
  const analysisId = req.params.id;

  if (
    !analysisId ||
    typeof analysisId !== 'string' ||
    !/^[a-zA-Z0-9_\-]+$/.test(analysisId) ||
    analysisId.length > 128
  ) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid analysis ID provided.' },
      requestId,
    });
    return null;
  }

  const auth = await authenticateBearerRequest(req, res, {
    missingHeaderMessage: 'Authentication required to export analysis report.',
    invalidTokenMessage: 'Invalid or expired authentication token.',
  });
  if (!auth) return null;

  const allowed = await enforceAuthenticatedRateLimit(req, res, {
    bucket,
    uid: auth.uid,
    idToken: auth.idToken,
    message: 'Too many report export requests. Please try again shortly.',
  });
  if (!allowed) return null;

  const { exists, owned, data: rawAnalysis } = await getAuthenticatedAnalysis(
    analysisId,
    auth.uid,
    auth.idToken
  );

  if (!exists) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Analysis report not found.' },
      requestId,
    });
    return null;
  }

  if (!owned || !rawAnalysis) {
    res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Unauthorized: You do not have permission to export this report.',
      },
      requestId,
    });
    return null;
  }

  return { analysisId, rawAnalysis };
}

export async function exportAnalysisPdf(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response | void> {
  const requestId = req.requestId || crypto.randomUUID();
  const loaded = await validateAndLoadOwnedAnalysis(req, res, 'export_pdf');
  if (!loaded) return;

  try {
    const normalized = normalizeReportData(loaded.rawAnalysis);
    const pdfBuffer = await generateAtsAuditPdf(normalized);

    const safeRole = sanitizeFilename(normalized.targetRole, 'Audit');
    const safeDate = new Date().toISOString().split('T')[0];
    const filename = `ResumeAI_ATS_Audit_${safeRole}_${safeDate}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.send(pdfBuffer);
  } catch (err) {
    console.error(`[Export API] PDF generation error for ${loaded.analysisId}:`, err);
    recordMetricError('INTERNAL_ERROR');
    return res.status(500).json({
      success: false,
      error: { code: 'EXPORT_FAILED', message: 'Failed to generate ATS Audit PDF report.' },
      requestId,
    });
  }
}

export async function exportAnalysisMarkdown(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response | void> {
  const requestId = req.requestId || crypto.randomUUID();
  const loaded = await validateAndLoadOwnedAnalysis(req, res, 'export_pdf');
  if (!loaded) return;

  try {
    const normalized = normalizeReportData(loaded.rawAnalysis);
    const markdown = generateAtsAuditMarkdown(normalized);

    const safeRole = sanitizeFilename(normalized.targetRole, 'Report');
    const safeDate = new Date().toISOString().split('T')[0];
    const filename = `ResumeAI_ATS_Report_${safeRole}_${safeDate}.md`;

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.send(markdown);
  } catch (err) {
    console.error(`[Export API] Markdown generation error for ${loaded.analysisId}:`, err);
    recordMetricError('INTERNAL_ERROR');
    return res.status(500).json({
      success: false,
      error: { code: 'EXPORT_FAILED', message: 'Failed to generate Markdown report.' },
      requestId,
    });
  }
}

export async function exportAnalysisSummary(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response | void> {
  const requestId = req.requestId || crypto.randomUUID();
  const exportType = (req.query.type as string) || 'action-plan';
  const loaded = await validateAndLoadOwnedAnalysis(req, res, 'export_pdf');
  if (!loaded) return;

  try {
    const normalized = normalizeReportData(loaded.rawAnalysis);
    const safeRole = sanitizeFilename(normalized.targetRole, 'ActionPlan');
    const safeDate = new Date().toISOString().split('T')[0];

    let content = '';
    let filename = '';

    if (exportType === 'summary') {
      content = generateConciseSummaryMarkdown(normalized);
      filename = `ResumeAI_Quick_Summary_${safeRole}_${safeDate}.md`;
    } else {
      content = generateActionPlanMarkdown(normalized);
      filename = `ResumeAI_Action_Plan_${safeRole}_${safeDate}.md`;
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.send(content);
  } catch (err) {
    console.error(`[Export API] Action plan generation error for ${loaded.analysisId}:`, err);
    recordMetricError('INTERNAL_ERROR');
    return res.status(500).json({
      success: false,
      error: { code: 'EXPORT_FAILED', message: 'Failed to generate Action Plan report.' },
      requestId,
    });
  }
}
