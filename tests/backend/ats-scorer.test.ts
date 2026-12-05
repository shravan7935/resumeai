import { describe, it, expect } from 'vitest';
import {
  extractDeterministicResumeSignals,
  computeHybridAtsBreakdown,
} from '../../server/utils/atsScorer';

describe('Hybrid Deterministic + AI ATS Scorer', () => {
  it('detects resume sections, contact links, quantified metrics, and Full Stack keywords accurately', () => {
    const sampleResume = `
      SUDHIR CHAUDHARY
      sudhir@example.com | +91 9876543210 | github.com/sudhir | linkedin.com/in/sudhir

      SUMMARY
      Full Stack Developer fresher building web apps.

      TECHNICAL SKILLS
      React, TypeScript, JavaScript, Node.js, Express, MongoDB, PostgreSQL, REST API, Git, Docker

      PROJECTS
      • Built TaskFlow Kanban platform improving API response latency by 42% for 500+ active users.
      • Designed automated integration test suite achieving 92% branch coverage.

      EDUCATION
      B.Tech in Computer Science, 2025
    `;

    const signals = extractDeterministicResumeSignals({
      resumeText: sampleResume,
      targetRole: 'Full Stack Developer',
    });

    expect(signals.contactInfo.hasEmail).toBe(true);
    expect(signals.contactInfo.hasPhone).toBe(true);
    expect(signals.contactInfo.hasProfileLink).toBe(true);
    expect(signals.contactInfo.score).toBe(100);
    expect(signals.detectedSections.summary).toBe(true);
    expect(signals.detectedSections.skills).toBe(true);
    expect(signals.detectedSections.projects).toBe(true);
    expect(signals.detectedSections.education).toBe(true);
    expect(signals.quantifiedMetricsCount).toBeGreaterThanOrEqual(3);
    expect(signals.bulletCount).toBeGreaterThanOrEqual(2);
    expect(signals.deterministicAtsScore).toBeGreaterThanOrEqual(75);
    expect(signals.deterministicKeywordScore).toBeGreaterThanOrEqual(60);

    const breakdown = computeHybridAtsBreakdown({
      signals,
      aiAtsScore: 84,
      aiKeywordScore: 80,
    });

    expect(breakdown.hybridAtsScore).toBeGreaterThanOrEqual(75);
    expect(breakdown.hybridAtsScore).toBeLessThanOrEqual(100);
    expect(breakdown.methodology).toContain('Not a proprietary score from any specific ATS platform');
  });

  it('produces lower deterministic scores when contact details, sections, and JD keywords are missing', () => {
    const sparseText = 'Looking for an opportunity in software.';
    const signals = extractDeterministicResumeSignals({
      resumeText: sparseText,
      targetRole: 'Full Stack Developer',
      jobDescription: 'Require React, TypeScript, Kubernetes, PostgreSQL, Microservices.',
    });

    expect(signals.contactInfo.score).toBe(0);
    expect(signals.sectionCount).toBe(0);
    expect(signals.deterministicAtsScore).toBeLessThan(35);
    expect(signals.deterministicKeywordScore).toBe(0);
  });
});
