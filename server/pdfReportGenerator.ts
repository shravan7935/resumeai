import PDFDocument from 'pdfkit';
import { NormalizedReportData, truncateText } from '../src/utils/reportFormatter';

/**
 * Generates a clean, professional, guaranteed 1-Page ATS Audit PDF using PDFKit.
 * Strictly calculates vertical rhythm to fit within standard Letter page bounds.
 */
export async function generateAtsAuditPdf(report: NormalizedReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'LETTER', // 612 x 792 pt
        margin: 36, // 0.5 in margins
        autoFirstPage: true,
        bufferPages: true,
        info: {
          Title: `ResumeAI ATS Resume Audit - ${report.targetRole}`,
          Author: 'ResumeAI',
          Subject: 'ATS Resume Audit & Screening Analysis',
          Keywords: 'Resume, ATS, Audit, Career, Job Search',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const PAGE_LEFT = 36;
      const PAGE_RIGHT = 576; // 612 - 36
      const PAGE_WIDTH = 540; // 576 - 36

      // =======================================================================
      // 1. Header (Y: 36 - 74)
      // =======================================================================
      // Reusable Brand Name: Exact "ResumeAI"
      doc.font('Helvetica-Bold').fontSize(20).fillColor('#1E1B4B').text('ResumeAI', PAGE_LEFT, 36);

      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#4338CA')
        .text('ATS RESUME AUDIT & SCREENING REPORT', PAGE_LEFT, 59);

      // Right header metadata
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748B')
        .text(`Date: ${report.dateFormatted}`, 320, 38, { width: 256, align: 'right' });

      // Grade badge pill
      const badgeText = `Grade ${report.grade} • ${report.gradeLabel}`;
      const badgeWidth = 145;
      const badgeX = PAGE_RIGHT - badgeWidth;
      const badgeY = 53;
      doc.roundedRect(badgeX, badgeY, badgeWidth, 18, 9).fillAndStroke('#EEF2FF', '#C7D2FE');
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#3730A3')
        .text(badgeText, badgeX, badgeY + 4.5, { width: badgeWidth, align: 'center' });

      // Divider line
      doc.moveTo(PAGE_LEFT, 77).lineTo(PAGE_RIGHT, 77).strokeColor('#E2E8F0').lineWidth(1).stroke();

      // =======================================================================
      // 2. Candidate / Target Role Strip (Y: 83 - 113, height 30)
      // =======================================================================
      const stripY = 83;
      const stripHeight = 30;
      doc.roundedRect(PAGE_LEFT, stripY, PAGE_WIDTH, stripHeight, 4).fillAndStroke('#F8FAFC', '#E2E8F0');

      const colWidth = PAGE_WIDTH / 3;

      // Col 1: Target Role
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748B').text('TARGET ROLE', PAGE_LEFT + 8, stripY + 5);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(truncateText(report.targetRole, 32), PAGE_LEFT + 8, stripY + 15, { width: colWidth - 12 });

      // Col 2: Source Resume
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748B').text('SOURCE RESUME', PAGE_LEFT + colWidth + 8, stripY + 5);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(truncateText(report.resumeFileName, 32), PAGE_LEFT + colWidth + 8, stripY + 15, { width: colWidth - 12 });

      // Col 3: Experience Level
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748B').text('EXPERIENCE LEVEL', PAGE_LEFT + colWidth * 2 + 8, stripY + 5);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(truncateText(report.experienceLevel, 32), PAGE_LEFT + colWidth * 2 + 8, stripY + 15, { width: colWidth - 12 });

      // =======================================================================
      // 3. Overall Score & Core Screening Metrics (Y: 119 - 187, height 68)
      // =======================================================================
      const scoreSectionY = 119;
      const scoreCardWidth = 135;
      const scoreCardHeight = 68;

      // Left Score Card
      doc.roundedRect(PAGE_LEFT, scoreSectionY, scoreCardWidth, scoreCardHeight, 6).fill('#1E1B4B');

      doc
        .font('Helvetica-Bold')
        .fontSize(7)
        .fillColor('#A5B4FC')
        .text('OVERALL ATS SCORE', PAGE_LEFT + 10, scoreSectionY + 8, { width: scoreCardWidth - 20, align: 'center' });

      // Big Score
      doc.font('Helvetica-Bold').fontSize(26).fillColor('#FFFFFF').text(`${report.overallScore}`, PAGE_LEFT + 12, scoreSectionY + 20, {
        continued: true,
      });
      doc.font('Helvetica').fontSize(11).fillColor('#A5B4FC').text(' / 100');

      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#E0E7FF')
        .text(report.jobReadiness.level, PAGE_LEFT + 10, scoreSectionY + 51, {
          width: scoreCardWidth - 20,
          align: 'center',
        });

      // Right Section: 4 Key Metrics (X: 180 to 576)
      const metricsX = PAGE_LEFT + scoreCardWidth + 10;
      const metricsWidth = PAGE_WIDTH - scoreCardWidth - 10;
      const metricBoxWidth = (metricsWidth - 9) / 2;
      const metricBoxHeight = 31;

      const metricsList = [
        { label: 'ATS COMPATIBILITY', val: report.atsScore },
        { label: 'CONTENT QUALITY', val: report.contentScore || report.overallScore },
        { label: 'SKILLS ALIGNMENT', val: report.skillsScore || report.overallScore },
        { label: 'FORMAT & STRUCTURE', val: report.formattingScore || 90 },
      ];

      metricsList.forEach((m, idx) => {
        const row = Math.floor(idx / 2);
        const col = idx % 2;
        const boxX = metricsX + col * (metricBoxWidth + 9);
        const boxY = scoreSectionY + row * (metricBoxHeight + 6);

        doc.roundedRect(boxX, boxY, metricBoxWidth, metricBoxHeight, 4).fillAndStroke('#F8FAFC', '#E2E8F0');

        doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748B').text(m.label, boxX + 8, boxY + 5);

        const scoreColor = m.val >= 75 ? '#047857' : m.val >= 60 ? '#4338CA' : '#D97706';
        doc.font('Helvetica-Bold').fontSize(12).fillColor(scoreColor).text(`${m.val}%`, boxX + 8, boxY + 14);

        // Mini bar
        const barX = boxX + 65;
        const barY = boxY + 19;
        const barWidth = metricBoxWidth - 75;
        doc.roundedRect(barX, barY, barWidth, 4, 2).fill('#E2E8F0');
        const fillWidth = Math.max(4, Math.min(barWidth, (barWidth * m.val) / 100));
        doc.roundedRect(barX, barY, fillWidth, 4, 2).fill(scoreColor);
      });

      // =======================================================================
      // 4. Executive Screening Summary (Y: 193 - 238, height 45)
      // =======================================================================
      const summaryY = 193;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#334155').text('EXECUTIVE SCREENING SUMMARY', PAGE_LEFT, summaryY);

      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#475569')
        .text(truncateText(report.summary, 240), PAGE_LEFT, summaryY + 11, {
          width: PAGE_WIDTH,
          lineGap: 1.5,
        });

      // =======================================================================
      // 5. Two-Column Diagnostic Findings (Y: 244 - 390, height 146)
      // =======================================================================
      const diagY = 244;
      const diagColWidth = (PAGE_WIDTH - 12) / 2;
      const diagHeight = 146;

      // Column 1: Strengths
      const leftColX = PAGE_LEFT;
      doc.roundedRect(leftColX, diagY, diagColWidth, diagHeight, 5).fillAndStroke('#F0FDF4', '#BBF7D0');

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#166534')
        .text('KEY IDENTIFIED STRENGTHS', leftColX + 8, diagY + 8);

      const topStrengths = report.strengths.slice(0, 3);
      let sY = diagY + 23;
      if (topStrengths.length === 0) {
        doc.font('Helvetica').fontSize(7.5).fillColor('#15803D').text('Profile demonstrates baseline qualifications.', leftColX + 8, sY);
      } else {
        topStrengths.forEach((s) => {
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#14532D').text(`• ${truncateText(s.title, 34)}`, leftColX + 8, sY);
          doc
            .font('Helvetica')
            .fontSize(6.8)
            .fillColor('#166534')
            .text(truncateText(s.description, 95), leftColX + 16, sY + 10, { width: diagColWidth - 24, lineGap: 1 });
          sY += 38;
        });
      }

      // Column 2: Weaknesses / Critical Issues
      const rightColX = PAGE_LEFT + diagColWidth + 12;
      doc.roundedRect(rightColX, diagY, diagColWidth, diagHeight, 5).fillAndStroke('#FFF1F2', '#FECDD3');

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#9F1239')
        .text('CRITICAL SCREENING GAPS & WEAKNESSES', rightColX + 8, diagY + 8);

      const topWeaknesses = report.weaknesses.slice(0, 3);
      let wY = diagY + 23;
      if (topWeaknesses.length === 0) {
        doc.font('Helvetica').fontSize(7.5).fillColor('#9F1239').text('No severe structural bottlenecks identified.', rightColX + 8, wY);
      } else {
        topWeaknesses.forEach((w) => {
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#881337').text(`• ${truncateText(w.title, 34)}`, rightColX + 8, wY);
          const desc = w.recommendation ? `Fix: ${w.recommendation}` : w.description;
          doc
            .font('Helvetica')
            .fontSize(6.8)
            .fillColor('#9F1239')
            .text(truncateText(desc, 95), rightColX + 16, wY + 10, { width: diagColWidth - 24, lineGap: 1 });
          wY += 38;
        });
      }

      // =======================================================================
      // 6. Missing High-Frequency Keywords & Skills (Y: 396 - 460, height 64)
      // =======================================================================
      const kwY = 396;
      const kwHeight = 64;
      doc.roundedRect(PAGE_LEFT, kwY, PAGE_WIDTH, kwHeight, 5).fillAndStroke('#FFFBEB', '#FDE68A');

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#92400E')
        .text('CRITICAL MISSING KEYWORDS & TECHNICAL SKILLS', PAGE_LEFT + 8, kwY + 7);

      doc
        .font('Helvetica')
        .fontSize(6.5)
        .fillColor('#78350F')
        .text('Add relevant keywords to your Skills and Experience sections to satisfy ATS search filters:', PAGE_LEFT + 8, kwY + 19);

      // Render keyword pills
      const combinedKeywords: string[] = [];
      report.missingKeywords.forEach((k) => combinedKeywords.push(k.keyword));
      report.missingSkills.forEach((s) => {
        if (!combinedKeywords.includes(s.skill)) combinedKeywords.push(s.skill);
      });

      const displayKeywords = combinedKeywords.slice(0, 10);
      let curPillX = PAGE_LEFT + 8;
      let curPillY = kwY + 31;

      displayKeywords.forEach((kw) => {
        const text = kw.trim();
        doc.font('Helvetica-Bold').fontSize(6.8);
        const textWidth = doc.widthOfString(text);
        const pillW = textWidth + 12;

        if (curPillX + pillW > PAGE_RIGHT - 8) {
          curPillX = PAGE_LEFT + 8;
          curPillY += 15;
        }

        if (curPillY < kwY + kwHeight - 12) {
          doc.roundedRect(curPillX, curPillY, pillW, 13, 3).fillAndStroke('#FEF3C7', '#F59E0B');
          doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#92400E').text(text, curPillX + 6, curPillY + 2.5);
          curPillX += pillW + 5;
        }
      });

      // =======================================================================
      // 7. Top Priority Action Items (Y: 466 - 676, height 210)
      // =======================================================================
      const actionY = 466;
      const actionHeight = 210;
      doc.roundedRect(PAGE_LEFT, actionY, PAGE_WIDTH, actionHeight, 5).fillAndStroke('#F8FAFC', '#E2E8F0');

      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text('TOP PRIORITY ACTION ITEMS (ACTION PLAN PREVIEW)', PAGE_LEFT + 10, actionY + 8);

      const topRecs = report.recommendations.slice(0, 3);
      let rY = actionY + 24;

      topRecs.forEach((r, idx) => {
        const itemBoxH = 56;
        doc.roundedRect(PAGE_LEFT + 8, rY, PAGE_WIDTH - 16, itemBoxH, 4).fillAndStroke('#FFFFFF', '#E2E8F0');

        // Priority tag
        const priorityLabel = idx === 0 ? 'HIGH PRIORITY • QUICK WIN' : idx === 1 ? 'HIGH PRIORITY' : 'MEDIUM PRIORITY';
        const tagColor = idx === 0 ? '#4338CA' : idx === 1 ? '#BE123C' : '#D97706';
        const tagBg = idx === 0 ? '#EEF2FF' : idx === 1 ? '#FFF1F2' : '#FFFBEB';

        doc.roundedRect(PAGE_LEFT + 14, rY + 6, 120, 13, 3).fill(tagBg);
        doc.font('Helvetica-Bold').fontSize(6.5).fillColor(tagColor).text(priorityLabel, PAGE_LEFT + 18, rY + 9);

        // Title
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor('#0F172A')
          .text(truncateText(r.title, 55), PAGE_LEFT + 140, rY + 8);

        // Description / Suggested fix
        const actionText = r.suggestedAction || r.description;
        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor('#334155')
          .text(`Action: ${truncateText(actionText, 180)}`, PAGE_LEFT + 14, rY + 23, {
            width: PAGE_WIDTH - 44,
            lineGap: 1.5,
          });

        rY += itemBoxH + 6;
      });

      // =======================================================================
      // 8. Footer (Y: 686 - 712)
      // =======================================================================
      const footerY = 686;
      doc.moveTo(PAGE_LEFT, footerY).lineTo(PAGE_RIGHT, footerY).strokeColor('#E2E8F0').lineWidth(0.8).stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#4338CA')
        .text('ResumeAI ATS Audit Engine', PAGE_LEFT, footerY + 6, { continued: true });

      doc
        .font('Helvetica')
        .fontSize(7)
        .fillColor('#64748B')
        .text(' • Optimized for applicant tracking systems and recruiter screening readiness.');

      doc
        .font('Helvetica')
        .fontSize(7)
        .fillColor('#64748B')
        .text(`Page 1 of 1 • Report ID: ${report.id.substring(0, 16)}`, 350, footerY + 6, {
          width: 226,
          align: 'right',
        });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export interface CoverLetterPdfOptions {
  candidateName?: string;
  recipientName?: string;
  companyName?: string;
  targetRole?: string;
  letterBody: string;
  tone?: string;
  dateFormatted?: string;
}

/**
 * Generates a clean, professional, print-ready Cover Letter PDF.
 * Uses standard executive correspondence layout with high typographic legibility.
 */
export async function generateCoverLetterPdf(options: CoverLetterPdfOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'LETTER', // 612 x 792 pt
        margin: 54, // 0.75 in margins
        autoFirstPage: true,
        bufferPages: true,
        info: {
          Title: `Cover Letter - ${options.targetRole || 'Candidate'}`,
          Author: options.candidateName || 'ResumeAI Candidate',
          Subject: `Application for ${options.targetRole || 'Position'}`,
          Keywords: 'Cover Letter, ResumeAI, Job Application, Career',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const PAGE_LEFT = 54;
      const PAGE_RIGHT = 558; // 612 - 54
      const CONTENT_WIDTH = 504; // 558 - 54

      // Header - Candidate Name & Role
      const candidateName = options.candidateName?.trim() || 'Job Applicant';
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#0F172A')
        .text(candidateName, PAGE_LEFT, 54);

      let currentY = doc.y;

      if (options.targetRole) {
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#4338CA')
          .text(options.targetRole.toUpperCase(), PAGE_LEFT, currentY + 2);
        currentY = doc.y;
      }

      // Elegant Divider Line
      currentY += 8;
      doc
        .moveTo(PAGE_LEFT, currentY)
        .lineTo(PAGE_RIGHT, currentY)
        .strokeColor('#CBD5E1')
        .lineWidth(0.8)
        .stroke();

      currentY += 14;

      // Date
      const dateStr =
        options.dateFormatted ||
        new Date().toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        });

      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#64748B')
        .text(dateStr, PAGE_LEFT, currentY);

      currentY = doc.y + 12;

      // Recipient Block (if recipient or company given and not already leading the body)
      const recipientName = options.recipientName?.trim();
      const companyName = options.companyName?.trim();

      if (recipientName || companyName) {
        if (recipientName) {
          doc
            .font('Helvetica-Bold')
            .fontSize(9.5)
            .fillColor('#1E293B')
            .text(recipientName, PAGE_LEFT, currentY);
          currentY = doc.y + 2;
        }
        if (companyName) {
          doc
            .font('Helvetica')
            .fontSize(9.5)
            .fillColor('#475569')
            .text(companyName, PAGE_LEFT, currentY);
          currentY = doc.y + 2;
        }
        currentY += 10;
      }

      // Letter Body Text
      // Clean up body: normalize line endings
      const cleanBody = (options.letterBody || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim();

      // Split into paragraphs by double newlines
      const paragraphs = cleanBody.split(/\n\s*\n/).filter((p) => p.trim().length > 0);

      doc.fontSize(10).fillColor('#1E293B');

      for (let i = 0; i < paragraphs.length; i++) {
        const paragraph = paragraphs[i].trim();
        // Check if paragraph is a single line like "Dear ...," or "Sincerely,"
        const isSalutationOrSignoff =
          paragraph.length < 50 &&
          (paragraph.startsWith('Dear') ||
            paragraph.startsWith('Sincerely') ||
            paragraph.startsWith('Warm regards') ||
            paragraph.startsWith('Best regards') ||
            paragraph.startsWith('Respectfully'));

        if (isSalutationOrSignoff) {
          doc.font('Helvetica-Bold');
        } else {
          doc.font('Helvetica');
        }

        doc.text(paragraph, PAGE_LEFT, currentY, {
          width: CONTENT_WIDTH,
          lineGap: 3.5,
          align: 'left',
        });

        currentY = doc.y + (isSalutationOrSignoff ? 8 : 12);
      }

      // Footer - 1-line subtle attribution
      const FOOTER_Y = 740;
      doc
        .moveTo(PAGE_LEFT, FOOTER_Y)
        .lineTo(PAGE_RIGHT, FOOTER_Y)
        .strokeColor('#E2E8F0')
        .lineWidth(0.5)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(7)
        .fillColor('#6366F1')
        .text('ResumeAI', PAGE_LEFT, FOOTER_Y + 6, { continued: true });

      doc
        .font('Helvetica')
        .fontSize(7)
        .fillColor('#94A3B8')
        .text(' • Tailored Job Application Suite');

      if (options.tone) {
        doc
          .font('Helvetica')
          .fontSize(7)
          .fillColor('#94A3B8')
          .text(`Tone: ${options.tone}`, 400, FOOTER_Y + 6, {
            width: 158,
            align: 'right',
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

