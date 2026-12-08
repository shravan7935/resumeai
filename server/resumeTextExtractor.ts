import mammoth from 'mammoth';

let cachedPdfJsPromise: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null;

async function getPdfJs() {
  if (!cachedPdfJsPromise) {
    cachedPdfJsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').catch((err) => {
      cachedPdfJsPromise = null;
      throw err;
    });
  }
  return cachedPdfJsPromise;
}

// Polyfill Uint8Array.prototype.toHex if missing in Node environment
if (typeof (Uint8Array.prototype as any).toHex !== 'function') {
  (Uint8Array.prototype as any).toHex = function () {
    return Array.from(this as Uint8Array)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  };
}

export interface ExtractedResume {
  text: string;
  characterCount: number;
  pageCount?: number;
  isImageBased?: boolean;
}

export class ResumeExtractionError extends Error {
  constructor(message: string, public code: string = 'EXTRACTION_FAILED') {
    super(message);
    this.name = 'ResumeExtractionError';
  }
}

/**
 * Normalizes and cleans raw extracted resume text
 */
export function cleanExtractedText(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  return rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u00A0\u1680\u180e\u2000-\u200a\u202f\u205f\u3000\ufeff]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts text from a PDF buffer using pdfjs-dist in Node.js
 */
export async function extractTextFromPdfBuffer(buffer: Buffer | Uint8Array): Promise<ExtractedResume> {
  let pdfDocument: any = null;
  try {
    const pdfjsLib = await getPdfJs();
    const uint8Array = new Uint8Array(buffer.length);
    uint8Array.set(buffer);
    const loadingTask = pdfjsLib.getDocument({
      data: uint8Array,
      useWorkerFetch: false,
      useSystemFonts: true,
    });

    pdfDocument = await loadingTask.promise;
    const pageCount = pdfDocument.numPages;

    if (pageCount === 0) {
      throw new ResumeExtractionError(
        'The uploaded PDF contains no readable pages.',
        'EMPTY_PDF'
      );
    }

    if (pageCount > 40) {
      throw new ResumeExtractionError(
        'The uploaded PDF exceeds the maximum supported limit of 40 pages. Please upload a concise resume.',
        'PDF_TOO_MANY_PAGES'
      );
    }

    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();

        let lastY: number | null = null;
        let pageString = '';

        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string') {
            const currentY =
              'transform' in item && Array.isArray(item.transform)
                ? item.transform[5]
                : null;

            if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 6) {
              pageString += '\n' + item.str;
            } else if (pageString.length > 0 && !pageString.endsWith(' ') && !item.str.startsWith(' ')) {
              pageString += ' ' + item.str;
            } else {
              pageString += item.str;
            }
            lastY = currentY;
          }
        }

        if (pageString.trim()) {
          pageTexts.push(pageString.trim());
        }
      } finally {
        if (typeof page.cleanup === 'function') {
          page.cleanup();
        }
      }
    }

    const fullRawText = pageTexts.join('\n\n');
    const cleaned = cleanExtractedText(fullRawText);

    if (cleaned.length < 50) {
      throw new ResumeExtractionError(
        'This resume appears to be image-based or scanned. Please upload a text-based PDF or DOCX file.',
        'SCANNED_OR_EMPTY_PDF'
      );
    }

    return {
      text: cleaned,
      characterCount: cleaned.length,
      pageCount,
      isImageBased: false,
    };
  } catch (err: unknown) {
    if (err instanceof ResumeExtractionError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password')) {
      throw new ResumeExtractionError(
        'This PDF is password-protected. Please upload an unprotected file.',
        'PASSWORD_PROTECTED'
      );
    }
    throw new ResumeExtractionError(
      `Unable to extract text from PDF: ${msg}`,
      'PDF_PARSE_ERROR'
    );
  } finally {
    if (pdfDocument && typeof pdfDocument.destroy === 'function') {
      await pdfDocument.destroy().catch(() => {});
    }
  }
}

/**
 * Extracts text from a DOCX buffer using mammoth in Node.js
 */
export async function extractTextFromDocxBuffer(buffer: Buffer): Promise<ExtractedResume> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    const rawText = result.value || '';
    const cleaned = cleanExtractedText(rawText);

    if (cleaned.length < 50) {
      throw new ResumeExtractionError(
        'We could not find enough readable text in this DOCX file. Please upload a valid resume.',
        'EMPTY_DOCX'
      );
    }

    return {
      text: cleaned,
      characterCount: cleaned.length,
      isImageBased: false,
    };
  } catch (err: unknown) {
    if (err instanceof ResumeExtractionError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new ResumeExtractionError(
      `Unable to extract text from DOCX: ${msg}`,
      'DOCX_PARSE_ERROR'
    );
  }
}

/**
 * Unified extractor based on filename / mime-type
 */
export async function extractResumeTextFromBuffer(
  buffer: Buffer,
  filename: string,
  mimeType?: string
): Promise<ExtractedResume> {
  const lowerName = (filename || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  const isPdf =
    lowerName.endsWith('.pdf') || lowerMime === 'application/pdf';
  const isDocx =
    lowerName.endsWith('.docx') ||
    lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerMime === 'application/msword';

  if (isPdf) {
    return extractTextFromPdfBuffer(buffer);
  }

  if (isDocx) {
    return extractTextFromDocxBuffer(buffer);
  }

  throw new ResumeExtractionError(
    'Unsupported file format. Please upload a PDF (.pdf) or DOCX (.docx) resume file.',
    'UNSUPPORTED_FORMAT'
  );
}
