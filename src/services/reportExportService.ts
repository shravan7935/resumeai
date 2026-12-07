import { auth } from '../lib/firebase/auth';
import { buildApiUrl } from '../lib/api/client';
import { Analysis } from '../types';
import { normalizeReportData, sanitizeFilename } from '../utils/reportFormatter';
import {
  generateAtsAuditMarkdown,
  generateActionPlanMarkdown,
  generateConciseSummaryMarkdown,
} from './markdownReportGenerator';

export type ExportFormat = 'pdf' | 'markdown' | 'action-plan' | 'summary';

export class ReportExportError extends Error {
  constructor(message: string, public code?: string, public statusCode?: number) {
    super(message);
    this.name = 'ReportExportError';
  }
}

/**
 * Initiates an authenticated download of the specified analysis report.
 * Queries the dedicated server-side export endpoint with the user's Firebase token.
 * Falls back gracefully to client-side deterministic generators if network/server is unreachable.
 */
export async function exportAnalysisReport(
  analysisId: string,
  format: ExportFormat,
  localAnalysisData?: Analysis | null
): Promise<{ filename: string }> {
  if (!analysisId || typeof analysisId !== 'string') {
    throw new ReportExportError('Invalid analysis report ID specified.', 'INVALID_ID', 400);
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ReportExportError(
      'You must be signed in to export your analysis report.',
      'AUTH_REQUIRED',
      401
    );
  }

  // Get current Firebase ID token for zero-trust server validation
  let idToken = '';
  try {
    idToken = await currentUser.getIdToken();
  } catch {
    throw new ReportExportError(
      'Failed to authenticate export request. Please refresh and try again.',
      'TOKEN_ERROR',
      401
    );
  }

  // Determine endpoint URL and params
  let endpoint = '';
  switch (format) {
    case 'pdf':
      endpoint = `/api/analyses/${encodeURIComponent(analysisId)}/export/pdf`;
      break;
    case 'markdown':
      endpoint = `/api/analyses/${encodeURIComponent(analysisId)}/export/markdown`;
      break;
    case 'action-plan':
      endpoint = `/api/analyses/${encodeURIComponent(analysisId)}/export/summary?type=action-plan`;
      break;
    case 'summary':
      endpoint = `/api/analyses/${encodeURIComponent(analysisId)}/export/summary?type=summary`;
      break;
    default:
      endpoint = `/api/analyses/${encodeURIComponent(analysisId)}/export/pdf`;
  }

  try {
    const response = await fetch(buildApiUrl(endpoint), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: format === 'pdf' ? 'application/pdf' : 'text/markdown, text/plain',
      },
    });

    if (!response.ok) {
      let errorMessage = 'Export failed';
      let errorCode = 'EXPORT_ERROR';

      try {
        const errorJson = await response.json();
        errorMessage = errorJson.error?.message || errorMessage;
        errorCode = errorJson.error?.code || errorCode;
      } catch {
        errorMessage = `Export failed with status ${response.status}`;
      }

      // If server returned 401 or 403, throw immediately to prevent unauthorized exposure
      if (response.status === 401 || response.status === 403) {
        throw new ReportExportError(errorMessage, errorCode, response.status);
      }

      // If server failed on markdown/summary and we have local analysis data, attempt fallback
      if (localAnalysisData && format !== 'pdf') {
        return performClientSideFallback(localAnalysisData, format);
      }

      throw new ReportExportError(errorMessage, errorCode, response.status);
    }

    // Extract filename from Content-Disposition header if present
    const contentDisposition = response.headers.get('Content-Disposition') || '';
    let filename = '';
    const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
    if (filenameMatch && filenameMatch[1]) {
      filename = filenameMatch[1].trim();
    } else {
      const sanitizedRole = sanitizeFilename(localAnalysisData?.targetRole || 'Report');
      const ext = format === 'pdf' ? 'pdf' : 'md';
      filename = `ResumeAI_${format === 'pdf' ? 'ATS_Audit' : format === 'action-plan' ? 'Action_Plan' : 'Summary'}_${sanitizedRole}.${ext}`;
    }

    // Convert response to Blob and trigger native browser download
    const blob = await response.blob();
    triggerBlobDownload(blob, filename);

    return { filename };
  } catch (error: unknown) {
    if (error instanceof ReportExportError) {
      throw error;
    }

    // If fetch failed due to network error and we have local analysis, fallback for non-PDF
    if (localAnalysisData && format !== 'pdf') {
      return performClientSideFallback(localAnalysisData, format);
    }

    const message = error instanceof Error ? error.message : 'Failed to connect to export server.';
    throw new ReportExportError(
      `Unable to generate ${format.toUpperCase()} export: ${message}`,
      'NETWORK_ERROR'
    );
  }
}

/**
 * Triggers a native browser file download using standard Blob and object URL.
 */
function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();

  // Cleanup reference
  setTimeout(() => {
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }, 100);
}

/**
 * Client-side fallback generator for Markdown and Summary formats
 * when offline or when the server export endpoint encounters a transient issue.
 */
function performClientSideFallback(
  data: Analysis,
  format: 'markdown' | 'action-plan' | 'summary'
): { filename: string } {
  const normalized = normalizeReportData(data);
  const roleName = sanitizeFilename(normalized.targetRole, 'Resume');
  let content = '';
  let filename = '';

  if (format === 'markdown') {
    content = generateAtsAuditMarkdown(normalized);
    filename = `ResumeAI_ATS_Audit_${roleName}.md`;
  } else if (format === 'action-plan') {
    content = generateActionPlanMarkdown(normalized);
    filename = `ResumeAI_Action_Plan_${roleName}.md`;
  } else {
    content = generateConciseSummaryMarkdown(normalized);
    filename = `ResumeAI_Summary_${roleName}.md`;
  }

  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return { filename };
}
