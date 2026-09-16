import { NormalizedReportData } from '../utils/reportFormatter';
import { RecommendationAction } from '../types';

/**
 * Generates a comprehensive ATS Resume Audit report in clean Markdown.
 */
export function generateAtsAuditMarkdown(report: NormalizedReportData): string {
  const lines: string[] = [];

  // Header & Title
  lines.push('# ResumeAI — ATS Resume Audit');
  lines.push('');
  lines.push(`**Generated:** ${report.dateFormatted} | **Target Role:** ${report.targetRole} | **Experience Level:** ${report.experienceLevel}`);
  lines.push(`**Source Document:** \`${report.resumeFileName}\``);
  if (report.candidateName) {
    lines.push(`**Candidate Name:** ${report.candidateName}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');

  // Overall Score
  lines.push('## Overall Score');
  lines.push('');
  lines.push(`**Overall ATS Score:** \`${report.overallScore}/100\` (${report.grade} — ${report.gradeLabel})`);
  lines.push(`**ATS Compatibility Score:** \`${report.atsScore}/100\``);
  lines.push(`**Screening Assessment:** ${report.jobReadiness.level}`);
  lines.push('');

  // Score Breakdown
  const scoreMetrics: { label: string; value?: number }[] = [
    { label: 'ATS Compatibility', value: report.atsScore },
    { label: 'Content Quality', value: report.contentScore },
    { label: 'Skills Alignment', value: report.skillsScore },
    { label: 'Experience Impact', value: report.experienceScore },
    { label: 'Formatting & Layout', value: report.formattingScore },
    { label: 'Keyword Frequency', value: report.keywordScore },
    { label: 'Role Match', value: report.roleMatchScore },
  ].filter((m) => m.value !== undefined);

  if (scoreMetrics.length > 0) {
    lines.push('## Score Breakdown');
    lines.push('');
    lines.push('| Evaluation Metric | Score | Status |');
    lines.push('| :--- | :---: | :--- |');
    scoreMetrics.forEach((m) => {
      const val = m.value!;
      const status = val >= 80 ? '✅ Strong' : val >= 65 ? '⚠️ Needs Minor Tweaks' : '❌ Needs Revision';
      lines.push(`| ${m.label} | ${val}/100 | ${status} |`);
    });
    lines.push('');
  }

  // Executive Summary
  if (report.summary) {
    lines.push('## Executive Summary');
    lines.push('');
    lines.push(report.summary);
    lines.push('');
    lines.push(`> **Readiness Note:** ${report.jobReadiness.summary}`);
    lines.push('');
  }

  // Strengths
  if (report.strengths.length > 0) {
    lines.push('## Identified Strengths');
    lines.push('');
    report.strengths.forEach((strength, i) => {
      lines.push(`### ${i + 1}. ${strength.title}`);
      if (strength.impact) {
        lines.push(`*Impact:* **${strength.impact}**`);
      }
      lines.push(strength.description);
      lines.push('');
    });
  }

  // Critical Issues & Weaknesses
  if (report.weaknesses.length > 0) {
    lines.push('## Critical Issues & Screening Gaps');
    lines.push('');
    report.weaknesses.forEach((weakness, i) => {
      lines.push(`### ${i + 1}. ${weakness.title}`);
      if (weakness.impact) {
        lines.push(`*Screening Risk:* **${weakness.impact}**`);
      }
      lines.push(weakness.description);
      if (weakness.recommendation) {
        lines.push(`*Recommended Fix:* ${weakness.recommendation}`);
      }
      lines.push('');
    });
  }

  // Missing Technical Skills
  if (report.missingSkills.length > 0) {
    lines.push('## Recommended Technical Skills to Add');
    lines.push('');
    lines.push('| Skill | Priority | Reason for Inclusion |');
    lines.push('| :--- | :---: | :--- |');
    report.missingSkills.forEach((s) => {
      lines.push(`| **${s.skill}** | ${s.importance || 'High'} | ${s.reason || 'Commonly required for role'} |`);
    });
    lines.push('');
  }

  // Missing Keywords
  if (report.missingKeywords.length > 0) {
    lines.push('## Missing ATS Keywords');
    lines.push('');
    lines.push('The following keywords appear in target role descriptions but are missing or under-represented in your resume:');
    lines.push('');
    report.missingKeywords.forEach((k) => {
      lines.push(`- **${k.keyword}** — *${k.reason || 'Screening filter priority'}* (${k.importance || 'High'} Priority)`);
    });
    lines.push('');
  }

  // Matched Skills
  if (report.matchedSkills.length > 0) {
    lines.push('## Successfully Matched Skills');
    lines.push('');
    lines.push(report.matchedSkills.map((s) => `\`${s}\``).join(', '));
    lines.push('');
  }

  // Actionable Recommendations
  if (report.recommendations.length > 0) {
    lines.push('## Recommended Actions');
    lines.push('');
    report.recommendations.forEach((rec, i) => {
      lines.push(`### ${i + 1}. ${rec.title}`);
      lines.push(`*Category:* ${rec.category || 'Optimization'} | *Expected Impact:* **${rec.impact || 'Medium'}**`);
      lines.push('');
      lines.push(rec.description);
      if (rec.suggestedAction) {
        lines.push('');
        lines.push(`> **Suggested Implementation:** ${rec.suggestedAction}`);
      }
      lines.push('');
    });
  }

  // Footer
  lines.push('---');
  lines.push('');
  lines.push('*Generated by ResumeAI • Applicant Tracking System Audit Engine*');
  lines.push(`*Report ID: \`${report.id}\` • Analysis Date: ${report.dateFormatted}*`);

  return lines.join('\n');
}

/**
 * Generates an Action Plan Markdown report with priorities, effort levels, and completion status.
 */
export function generateActionPlanMarkdown(
  report: NormalizedReportData,
  actions?: RecommendationAction[]
): string {
  const lines: string[] = [];

  lines.push('# ResumeAI — Prioritized Resume Action Plan');
  lines.push('');
  lines.push(`**Target Position:** ${report.targetRole} | **Overall Score:** ${report.overallScore}/100`);
  lines.push(`**Generated:** ${report.dateFormatted} | **Source Resume:** \`${report.resumeFileName}\``);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('This action plan provides a step-by-step roadmap to eliminate screening bottlenecks and maximize your interview callback rate.');
  lines.push('');

  // Use provided RecommendationActions if available, or build from normalized recommendations
  interface ActionItem {
    id: string;
    title: string;
    description: string;
    impact: string;
    effort: 'Quick Win' | 'High Effort';
    priority: 'High' | 'Medium' | 'Low';
    category: string;
    suggestedAction: string;
    completed: boolean;
    relatedSkill?: string;
  }

  let items: ActionItem[] = [];

  if (actions && actions.length > 0) {
    items = actions.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.whyItMatters || a.problem,
      impact: a.whyItMatters,
      effort: a.effort || 'Quick Win',
      priority: a.priority || 'Medium',
      category: a.category,
      suggestedAction: a.suggestedAction,
      completed: a.status === 'completed',
    }));
  } else {
    // Generate from recommendations and missing items
    items = report.recommendations.map((r, i) => {
      const isHigh = r.impact?.toLowerCase() === 'high' || i === 0;
      const isQuick = i % 2 === 0;
      return {
        id: `rec-${i}`,
        title: r.title,
        description: r.description,
        impact: r.impact || 'Medium',
        effort: isQuick ? 'Quick Win' : 'High Effort',
        priority: isHigh ? 'High' : 'Medium',
        category: r.category || 'Optimization',
        suggestedAction: r.suggestedAction || r.description,
        completed: false,
      };
    });
  }

  // Group by priority
  const highPriority = items.filter((item) => item.priority === 'High');
  const mediumPriority = items.filter((item) => item.priority === 'Medium');
  const lowPriority = items.filter((item) => item.priority === 'Low');

  const renderSection = (title: string, group: ActionItem[]) => {
    if (group.length === 0) return;
    lines.push(`## ${title} (${group.length})`);
    lines.push('');

    group.forEach((item, idx) => {
      const statusCheck = item.completed ? '[x] Completed' : '[ ] Not Completed';
      lines.push(`### ${idx + 1}. ${item.title}`);
      lines.push(`**${item.priority.toUpperCase()} PRIORITY — ${item.effort.toUpperCase()}** | *Status:* ${statusCheck}`);
      lines.push('');
      lines.push(`**Why it matters:** ${item.description}`);
      lines.push('');
      lines.push(`**Recommended Action:** ${item.suggestedAction}`);
      if (item.relatedSkill) {
        lines.push('');
        lines.push(`**Target Keyword / Skill:** \`${item.relatedSkill}\``);
      }
      lines.push('');
    });
  };

  renderSection('High Priority Fixes (Crucial Screening Criteria)', highPriority);
  renderSection('Medium Priority Optimizations', mediumPriority);
  renderSection('Low Priority Enhancements', lowPriority);

  // Summary Checklist
  lines.push('---');
  lines.push('');
  lines.push('## Implementation Checklist');
  lines.push('');
  lines.push('Check off each item as you edit and refine your resume:');
  lines.push('');
  items.forEach((item) => {
    const box = item.completed ? '[x]' : '[ ]';
    lines.push(`- ${box} **[${item.priority}]** ${item.title} *(${item.effort})*`);
  });
  lines.push('');

  lines.push('---');
  lines.push('*Generated by ResumeAI Action Center • https://resumeai.app*');

  return lines.join('\n');
}

/**
 * Generates a concise summary reference in Markdown for fast editing.
 */
export function generateConciseSummaryMarkdown(report: NormalizedReportData): string {
  const lines: string[] = [];

  lines.push('# ResumeAI — ATS Quick Reference Summary');
  lines.push('');
  lines.push(`**Role:** ${report.targetRole} | **Score:** ${report.overallScore}/100 (${report.grade}) | **Date:** ${report.dateFormatted}`);
  lines.push('');
  lines.push('---');
  lines.push('');

  // Top Strengths (max 3)
  if (report.strengths.length > 0) {
    lines.push('### Key Strengths');
    report.strengths.slice(0, 3).forEach((s) => {
      lines.push(`- **${s.title}:** ${s.description}`);
    });
    lines.push('');
  }

  // Top Critical Issues (max 3)
  if (report.weaknesses.length > 0) {
    lines.push('### Top Issues to Fix');
    report.weaknesses.slice(0, 3).forEach((w) => {
      lines.push(`- **${w.title}:** ${w.description} *(Fix: ${w.recommendation || 'Revise section'})*`);
    });
    lines.push('');
  }

  // Missing Keywords (top 8)
  if (report.missingKeywords.length > 0) {
    lines.push('### Critical Missing Keywords');
    const keywords = report.missingKeywords.slice(0, 8).map((k) => `\`${k.keyword}\``);
    lines.push(keywords.join(', '));
    lines.push('');
  }

  // Top Actions (max 3)
  if (report.recommendations.length > 0) {
    lines.push('### Top Priority Actions');
    report.recommendations.slice(0, 3).forEach((r, i) => {
      lines.push(`${i + 1}. **${r.title}:** ${r.suggestedAction || r.description}`);
    });
    lines.push('');
  }

  lines.push('---');
  lines.push('*ResumeAI Fast Reference Summary*');

  return lines.join('\n');
}
