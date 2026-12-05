import { ExtractionResult } from '../types';

let pdfWorkerConfigured = false;

async function getPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (typeof window !== 'undefined' && !pdfWorkerConfigured) {
    pdfWorkerConfigured = true;
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version || '4.10.38'}/pdf.worker.min.mjs`;
    } catch {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://unpkg.com/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    }
  }
  return pdfjsLib;
}

/**
 * Cleans and normalizes extracted resume text
 * - Normalizes newlines and spaces
 * - Preserves structural bullet points and section headers
 * - Removes excessive blank lines
 */
export function cleanExtractedText(rawText: string): string {
  if (!rawText) return '';

  return (
    rawText
      // Normalize line endings
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Replace non-breaking spaces and zero-width spaces
      .replace(/[\u00A0\u1680\u180e\u2000-\u200a\u202f\u205f\u3000\ufeff]/g, ' ')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      // Remove null bytes and other non-printable control characters (except newline, tab)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      // Split into lines to trim trailing whitespace on each line
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      // Collapse 3+ consecutive newlines into 2
      .replace(/\n{3,}/g, '\n\n')
      // Trim start and end
      .trim()
  );
}

/**
 * Extracts text from a PDF file using PDF.js
 */
export async function extractPdfText(file: File): Promise<ExtractionResult> {
  try {
    const pdfjsLib = await getPdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: false,
    });

    const pdf = await loadingTask.promise;
    const numPages = pdf.numPages;

    const destroyPdf = async () => {
      try {
        const destroyable = pdf as unknown as { destroy?: () => Promise<void> };
        if (typeof destroyable?.destroy === 'function') {
          await destroyable.destroy();
        } else if (typeof loadingTask?.destroy === 'function') {
          await loadingTask.destroy();
        }
      } catch {
        // Ignore cleanup errors
      }
    };

    if (numPages === 0) {
      await destroyPdf();
      return {
        success: false,
        text: '',
        characterCount: 0,
        error: "We couldn't find any pages in this PDF.",
      };
    }

    if (numPages > 40) {
      await destroyPdf();
      return {
        success: false,
        text: '',
        characterCount: 0,
        error: `This PDF has ${numPages} pages, which exceeds the 40-page limit. Please upload a shorter resume.`,
      };
    }

    const pageTexts: string[] = [];

    try {
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();

        // Assemble items with space / line break consideration
        let lastY: number | null = null;
        let pageString = '';

        for (const item of textContent.items) {
          if ('str' in item) {
            const currentY = 'transform' in item && Array.isArray(item.transform) ? item.transform[5] : null;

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

        page.cleanup?.();
      }
    } finally {
      await destroyPdf();
    }

    const fullRawText = pageTexts.join('\n\n');
    const cleanedText = cleanExtractedText(fullRawText);
    const charCount = cleanedText.length;

    // Check if the PDF has virtually no extractable text (scanned/image-only)
    if (charCount < 50) {
      return {
        success: false,
        text: '',
        characterCount: charCount,
        isImageBased: true,
        error: 'This resume appears to be image-based. Please upload a text-based PDF or DOCX file.',
      };
    }

    return {
      success: true,
      text: cleanedText,
      characterCount: charCount,
    };
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    const isPassword = errorMsg.toLowerCase().includes('password');

    return {
      success: false,
      text: '',
      characterCount: 0,
      error: isPassword
        ? 'This PDF is password protected. Please upload an unprotected file.'
        : "We couldn't read this resume. Please make sure the file contains selectable text and try again.",
    };
  }
}

/**
 * Extracts raw text from a DOCX file using Mammoth
 */
export async function extractDocxText(file: File): Promise<ExtractionResult> {
  try {
    const mammothModule = await import('mammoth');
    const mammoth = (mammothModule as any).default || mammothModule;
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    const rawText = result.value || '';
    const cleanedText = cleanExtractedText(rawText);
    const charCount = cleanedText.length;

    if (charCount < 50) {
      return {
        success: false,
        text: '',
        characterCount: charCount,
        error: "We couldn't find enough readable text in this resume. Please upload a text-based PDF or DOCX file.",
      };
    }

    return {
      success: true,
      text: cleanedText,
      characterCount: charCount,
    };
  } catch {
    return {
      success: false,
      text: '',
      characterCount: 0,
      error: "We couldn't read this DOCX file. Please make sure the file is not corrupted and try again.",
    };
  }
}

/**
 * Main dispatcher to extract text from either PDF or DOCX
 */
export async function extractResumeText(file: File): Promise<ExtractionResult> {
  const fileNameLower = file.name.toLowerCase();

  if (
    fileNameLower.endsWith('.pdf') ||
    file.type === 'application/pdf'
  ) {
    return extractPdfText(file);
  }

  if (
    fileNameLower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return extractDocxText(file);
  }

  return {
    success: false,
    text: '',
    characterCount: 0,
    error: 'Unsupported file format. Please upload a PDF or DOCX file.',
  };
}

/**
 * Downloads a stored resume from its downloadUrl and extracts its text
 */
export async function extractResumeTextFromUrl(
  url: string,
  fileName: string
): Promise<ExtractionResult> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return {
        success: false,
        text: '',
        characterCount: 0,
        error: 'Failed to retrieve resume file from storage.',
      };
    }
    const blob = await response.blob();
    const isDocx = fileName.toLowerCase().endsWith('.docx');
    const mimeType = isDocx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/pdf';
    const file = new File([blob], fileName, { type: mimeType });
    return await extractResumeText(file);
  } catch (err) {
    console.error('Error fetching resume file from URL:', err);
    return {
      success: false,
      text: '',
      characterCount: 0,
      error: 'Unable to read stored resume file. Please ensure the file contains selectable text.',
    };
  }
}

