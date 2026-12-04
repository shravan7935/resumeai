import { describe, it, expect } from 'vitest';
import {
  cleanExtractedText,
  extractResumeTextFromBuffer,
  ResumeExtractionError,
} from '../../server/resumeTextExtractor';
import PDFDocument from 'pdfkit';

/**
 * Helper to generate a minimal valid in-memory PDF buffer using pdfkit
 */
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

describe('Server Resume Text Extractor', () => {
  describe('cleanExtractedText', () => {
    it('normalizes CRLF, removes non-printable characters, collapses excessive newlines', () => {
      const raw = 'Hello\r\n\r\n\r\nWorld\x00\x08 with   spaces\t\n\n\n\nEnd';
      const cleaned = cleanExtractedText(raw);
      expect(cleaned).not.toContain('\r');
      expect(cleaned).not.toContain('\x00');
      expect(cleaned).toContain('Hello\n\nWorld');
    });

    it('handles empty or non-string input safely', () => {
      expect(cleanExtractedText('')).toBe('');
      expect(cleanExtractedText(null as any)).toBe('');
    });
  });

  describe('extractResumeTextFromBuffer', () => {
    it('rejects unsupported file formats with descriptive error', async () => {
      const buf = Buffer.from('plain text');
      await expect(
        extractResumeTextFromBuffer(buf, 'resume.txt', 'text/plain')
      ).rejects.toThrow('Unsupported file format');
    });

    it('extracts readable text from a valid PDF buffer', async () => {
      const sampleText =
        'John Doe - Senior Software Engineer\n' +
        'Proficient in TypeScript, React, Node.js, Express, and cloud native architectures.\n' +
        'Over 6 years of experience engineering high performance web applications and APIs.\n' +
        'Education: BS in Computer Science.';

      const pdfBuf = await createPdfBuffer(sampleText);
      const result = await extractResumeTextFromBuffer(pdfBuf, 'candidate_resume.pdf', 'application/pdf');

      expect(result.characterCount).toBeGreaterThan(50);
      expect(result.text).toContain('John Doe');
      expect(result.text).toContain('TypeScript');
      expect(result.isImageBased).toBe(false);
    });

    it('detects scanned or image-only PDFs with insufficient text (<50 chars)', async () => {
      const sparseText = 'A';
      const pdfBuf = await createPdfBuffer(sparseText);

      await expect(
        extractResumeTextFromBuffer(pdfBuf, 'scanned_scan.pdf', 'application/pdf')
      ).rejects.toThrow('image-based or scanned');
    });
  });
});
