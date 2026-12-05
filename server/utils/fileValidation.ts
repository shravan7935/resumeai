import crypto from 'crypto';
import path from 'path';

export type SupportedResumeExtension = 'pdf' | 'docx';

export const PDF_MIME_TYPE = 'application/pdf';
export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const DEFAULT_MAX_RESUME_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ValidatedResumeFile {
  ext: SupportedResumeExtension;
  mimeType: string;
  sanitizedFileName: string;
  originalFileName: string;
  sizeBytes: number;
  contentHash: string;
}

export class ResumeFileValidationError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, code = 'INVALID_RESUME_FILE', statusCode = 400) {
    super(message);
    this.name = 'ResumeFileValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Normalizes and sanitizes a user-supplied resume filename without directory traversal characters.
 */
export function sanitizeResumeFileName(rawName: string, fallbackExt: SupportedResumeExtension = 'pdf'): string {
  const baseName = path.basename((rawName || '').trim() || `resume.${fallbackExt}`);
  const cleaned = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  const safeBase = cleaned || `resume.${fallbackExt}`;
  return safeBase.slice(0, 120);
}

/**
 * Checks whether buffer bytes match a real PDF header (%PDF- within first 1024 bytes).
 */
export function isValidPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length));
  return headerSlice.includes(Buffer.from('%PDF-', 'ascii'));
}

/**
 * Checks whether buffer bytes match a ZIP/DOCX container signature (PK\x03\x04)
 * and include standard OOXML package markers when large enough to hold entries.
 */
export function isValidDocxBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 4) return false;
  const hasZipHeader =
    buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  if (!hasZipHeader) return false;
  return (
    buffer.includes(Buffer.from('[Content_Types].xml', 'utf8')) ||
    buffer.includes(Buffer.from('word/', 'utf8'))
  );
}

/**
 * Validates size, format, magic bytes, and computes SHA-256 hash of a resume upload buffer.
 */
export function validateResumeBuffer(
  buffer: Buffer,
  options: {
    originalFileName?: string;
    mimeType?: string;
    maxSizeBytes?: number;
  }
): ValidatedResumeFile {
  const maxBytes = options.maxSizeBytes || DEFAULT_MAX_RESUME_FILE_SIZE_BYTES;
  const originalFileName = path.basename((options.originalFileName || 'resume.pdf').trim());
  const lowerName = originalFileName.toLowerCase();
  const mimeLower = (options.mimeType || '').trim().toLowerCase();

  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ResumeFileValidationError(
      'Uploaded resume file is empty.',
      'EMPTY_FILE',
      400
    );
  }

  if (buffer.length > maxBytes) {
    throw new ResumeFileValidationError(
      `Resume file size exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  const declaresPdf = lowerName.endsWith('.pdf') || mimeLower === PDF_MIME_TYPE;
  const declaresDocx = lowerName.endsWith('.docx') || mimeLower === DOCX_MIME_TYPE;

  if (!declaresPdf && !declaresDocx) {
    throw new ResumeFileValidationError(
      'Unsupported file format. Please upload a PDF or DOCX file.',
      'UNSUPPORTED_FILE_FORMAT',
      400
    );
  }

  let ext: SupportedResumeExtension;
  let canonicalMime: string;

  if (declaresPdf && !lowerName.endsWith('.docx')) {
    if (!isValidPdfBuffer(buffer)) {
      throw new ResumeFileValidationError(
        'Invalid or corrupted PDF file signature. Please upload a genuine PDF document.',
        'INVALID_FILE_SIGNATURE',
        400
      );
    }
    ext = 'pdf';
    canonicalMime = PDF_MIME_TYPE;
  } else {
    if (!isValidDocxBuffer(buffer)) {
      throw new ResumeFileValidationError(
        'Invalid or corrupted DOCX file signature. Please upload a genuine DOCX document.',
        'INVALID_FILE_SIGNATURE',
        400
      );
    }
    ext = 'docx';
    canonicalMime = DOCX_MIME_TYPE;
  }

  const sanitizedFileName = sanitizeResumeFileName(originalFileName, ext);
  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    ext,
    mimeType: canonicalMime,
    sanitizedFileName,
    originalFileName,
    sizeBytes: buffer.length,
    contentHash,
  };
}
