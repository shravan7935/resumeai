import { JobMatchResult, ResumeAnalysis } from '../types';

export interface DemoDashboardSummary {
  averageAtsScore: number;
  resumesEvaluated: number;
  targetRoleMatches: number;
  skillsVerified: number;
  latestAnalysis: {
    id: string;
    fileName: string;
    targetJobTitle: string;
    overallScore: number;
    atsScore: number;
    skillsScore: number;
    formatScore: number;
    analysisDate: string;
    topStrengths: string[];
    topImprovements: string[];
  };
}

export const DEMO_DASHBOARD_SUMMARY: DemoDashboardSummary = {
  averageAtsScore: 88,
  resumesEvaluated: 3,
  targetRoleMatches: 2,
  skillsVerified: 14,
  latestAnalysis: {
    id: 'demo',
    fileName: 'Sample_Software_Engineer_Resume.pdf',
    targetJobTitle: 'Software Engineer',
    overallScore: 88,
    atsScore: 92,
    skillsScore: 85,
    formatScore: 90,
    analysisDate: '2026-10-15T10:00:00.000Z',
    topStrengths: [
      'Clean single-column ATS-compliant layout and hierarchy',
      'Quantified frontend and API latency improvements (35% faster renders)',
    ],
    topImprovements: [
      'Add CI/CD deployment metrics and automated test coverage numbers',
      'Include missing target keywords: GraphQL, Redis, and Kubernetes',
    ],
  },
};

export const DEMO_RESUME_ANALYSIS: ResumeAnalysis & {
  topStrengths: string[];
  topImprovements: string[];
} = {
  id: 'demo',
  fileName: 'Sample_Software_Engineer_Resume.pdf',
  targetRole: 'Software Engineer',
  experienceLevel: '0–2 Years',
  createdAt: '2026-10-15T10:00:00.000Z',
  overallScore: 88,
  atsScore: 92,
  contentScore: 87,
  skillsScore: 85,
  experienceScore: 84,
  formattingScore: 90,
  keywordScore: 86,
  roleMatchScore: 87,
  summary:
    'Strong foundational software engineering resume with clean single-column ATS readability, clear technical categorization, and measurable project outcomes. Adding missing cloud-native keywords and quantifying backend scale will push this profile above the 90+ threshold.',
  matchedSkills: [
    'TypeScript',
    'React',
    'Node.js',
    'Express',
    'PostgreSQL',
    'REST APIs',
    'Tailwind CSS',
    'Git',
    'Docker',
    'Vitest',
  ],
  topStrengths: [
    'Clean single-column ATS-compliant layout and hierarchy',
    'Quantified frontend and API latency improvements (35% faster renders)',
    'Strong alignment across TypeScript, React, and Node.js core competencies',
  ],
  topImprovements: [
    'Add CI/CD deployment metrics and automated test coverage numbers',
    'Include missing target keywords: GraphQL, Redis, and Kubernetes',
  ],
  strengths: [
    {
      title: 'ATS-Friendly Single-Column Structure',
      description:
        'Standard headings (Summary, Technical Skills, Experience, Education) parse cleanly without multi-column table distortion.',
      impact: 'High',
    },
    {
      title: 'Measurable Engineering Impact',
      description:
        'Experience bullets highlight concrete outcomes such as 35% rendering speed improvement and 88% unit test coverage.',
      impact: 'High',
    },
    {
      title: 'Modern Full-Stack Skill Coverage',
      description:
        'Demonstrates end-to-end proficiency across TypeScript, React, Node.js, PostgreSQL, and Docker.',
      impact: 'Medium',
    },
  ],
  weaknesses: [
    {
      title: 'Missing Cloud & Caching Keywords',
      description:
        'Target Software Engineer postings frequently screen for Redis caching, CI/CD pipelines, and container orchestration.',
      impact: 'High',
      recommendation: 'Include Redis, CI/CD, and deployment metrics where applicable.',
    },
    {
      title: 'Under-Quantified Backend Throughput',
      description:
        'API integration bullets mention endpoints built but omit request volume, latency targets, or error-rate reductions.',
      impact: 'Medium',
      recommendation: 'Quantify API latency reductions or throughput metrics.',
    },
  ],
  missingSkills: [
    {
      skill: 'Redis',
      importance: 'Medium',
      reason: 'Frequently requested for session caching and rate-limiting in Node.js backend roles.',
    },
    {
      skill: 'CI/CD (GitHub Actions)',
      importance: 'High',
      reason: 'Signals production readiness and automated release validation.',
    },
    {
      skill: 'GraphQL',
      importance: 'Low',
      reason: 'Helpful secondary API paradigm for full-stack product engineering teams.',
    },
  ],
  missingKeywords: [
    {
      keyword: 'CI/CD Pipelines',
      importance: 'High',
      reason: 'Include in Technical Skills or Experience bullets if you have automated tests/builds.',
    },
    {
      keyword: 'Observability / Logging',
      importance: 'Medium',
      reason: 'Reference structured logging, monitoring, or error tracking experience.',
    },
    {
      keyword: 'System Design',
      importance: 'Medium',
      reason: 'Highlight scalability trade-offs or caching strategies used in projects.',
    },
  ],
  recommendations: [
    {
      title: 'Quantify Backend API Impact',
      description: 'API integration bullets lack latency, throughput, or reliability metrics.',
      impact: 'High',
      category: 'Experience',
      suggestedAction:
        'Rewrite "Integrated backend REST API endpoints" to include response time improvements or request volume handled.',
    },
    {
      title: 'Surface CI/CD & Testing Workflows',
      description: 'Automated pipeline tooling is buried or omitted from experience descriptions.',
      impact: 'High',
      category: 'Keywords',
      suggestedAction:
        'Add a bullet detailing automated Vitest/Jest checks and build validation in your project or internship section.',
    },
    {
      title: 'Tailor Summary to Target Role',
      description:
        'Summary is broad and does not explicitly mirror key qualifications from the job posting.',
      impact: 'Medium',
      category: 'Summary',
      suggestedAction:
        'Mention 2–3 core stack specializations and your target engineering focus in the opening two lines.',
    },
  ],
  jobReadiness: {
    level: 'Strong',
    summary:
      'Well-structured for Software Engineer screening; minor keyword and metric refinements will maximize callback rates.',
  },
};

export const DEMO_JOB_MATCHES: JobMatchResult[] = [
  {
    id: 'demo-match-1',
    userId: 'demo-user',
    resumeId: 'demo-resume-1',
    resumeFileName: 'Sample_Software_Engineer_Resume.pdf',
    targetRole: 'Senior Frontend Engineer (Sample)',
    jobDescription:
      'Seeking a Frontend Engineer experienced in React, TypeScript, state management, web performance optimization, accessibility (WCAG), and automated testing with Vitest or Playwright.',
    matchScore: 91,
    summary:
      'Strong alignment with core frontend requirements including React, TypeScript, Tailwind CSS, and performance optimization. Adding explicit WCAG accessibility and Playwright E2E examples will close the remaining gap.',
    matchingSkills: [
      { skill: 'React', importance: 'High', evidence: 'Listed in Frontend Development & Experience' },
      { skill: 'TypeScript', importance: 'High', evidence: 'Used across dashboard components' },
      { skill: 'Tailwind CSS', importance: 'Medium', evidence: 'Listed in Frontend stack' },
      { skill: 'Vite', importance: 'Medium', evidence: 'Listed in build tooling' },
      { skill: 'REST APIs', importance: 'High', evidence: 'Integrated backend REST API endpoints' },
      { skill: 'Vitest', importance: 'Medium', evidence: '88% unit test coverage bullet' },
    ],
    missingSkills: [
      {
        skill: 'Web Accessibility (WCAG 2.1)',
        importance: 'High',
        reason: 'Explicitly listed in the sample role qualifications for enterprise UI components.',
      },
      {
        skill: 'Playwright E2E Testing',
        importance: 'Medium',
        reason: 'Complements existing unit testing experience with end-to-end browser verification.',
      },
    ],
    keywordMatch: {
      matchedKeywords: [
        { keyword: 'React', importance: 'High', reason: 'Present in summary and skills' },
        { keyword: 'TypeScript', importance: 'High', reason: 'Present across projects' },
        { keyword: 'Performance', importance: 'High', reason: '35% rendering speed metric' },
      ],
      missingKeywords: [
        { keyword: 'WCAG 2.1', importance: 'High', reason: 'Requested for accessible UI components' },
        { keyword: 'Playwright', importance: 'Medium', reason: 'Mentioned for E2E verification' },
      ],
    },
    experienceMatch: {
      score: 88,
      assessment: 'Project and internship metrics align closely with frontend engineering expectations.',
    },
    responsibilityMatch: {
      matched: [
        {
          responsibility: 'Building modular React + TypeScript UI components',
          assessment: 'Directly supported by dashboard internship bullet.',
        },
        {
          responsibility: 'Improving client-side rendering performance',
          assessment: 'Quantified 35% rendering speed improvement.',
        },
      ],
      gaps: [
        {
          responsibility: 'Documenting accessibility audits and keyboard navigation standards',
          assessment: 'Not yet explicitly referenced in resume bullets.',
        },
      ],
    },
    educationMatch: {
      score: 95,
      assessment: 'B.S. in Computer Science satisfies the degree requirement.',
      gaps: [],
    },
    recommendations: [
      {
        title: 'Highlight Accessibility Standards',
        description: 'Demonstrate inclusive UI engineering for enterprise web apps.',
        impact: 'High',
        category: 'Skills',
        suggestedAction:
          'Add ARIA and keyboard-navigation improvements made to interactive modals or forms.',
      },
      {
        title: 'Reference Core Web Vitals',
        description: 'Reinforce frontend optimization credentials.',
        impact: 'Medium',
        category: 'Experience',
        suggestedAction:
          'Mention LCP/CLS or Lighthouse metrics alongside your 35% rendering speedup.',
      },
    ],
    readinessLevel: 'Strong Match',
    readinessSummary:
      'Highly competitive for this role once accessibility and E2E testing keywords are surfaced.',
    createdAt: '2026-10-15T10:15:00.000Z',
  },
  {
    id: 'demo-match-2',
    userId: 'demo-user',
    resumeId: 'demo-resume-1',
    resumeFileName: 'Sample_Software_Engineer_Resume.pdf',
    targetRole: 'Full Stack Developer (Sample)',
    jobDescription:
      'Full Stack Developer building scalable web apps with React, Node.js, Express, PostgreSQL, Redis caching, Docker, and CI/CD pipelines.',
    matchScore: 84,
    summary:
      'Solid match across React, Node.js, Express, PostgreSQL, and Docker. Surfacing Redis caching and CI/CD pipeline ownership will strengthen backend readiness.',
    matchingSkills: [
      { skill: 'React', importance: 'High', evidence: 'Frontend component architecture' },
      { skill: 'TypeScript', importance: 'High', evidence: 'Primary project language' },
      { skill: 'Node.js', importance: 'High', evidence: 'Backend REST API work' },
      { skill: 'Express', importance: 'High', evidence: 'Listed in backend stack' },
      { skill: 'PostgreSQL', importance: 'Medium', evidence: 'Listed in database skills' },
      { skill: 'Docker', importance: 'Medium', evidence: 'Listed in tools & cloud' },
    ],
    missingSkills: [
      {
        skill: 'Redis Caching',
        importance: 'High',
        reason: 'Key requirement for reducing database load on high-traffic API endpoints.',
      },
      {
        skill: 'GitHub Actions CI/CD',
        importance: 'Medium',
        reason: 'Demonstrates automated testing and deployment workflow ownership.',
      },
    ],
    keywordMatch: {
      matchedKeywords: [
        { keyword: 'React', importance: 'High', reason: 'Matched in skills and experience' },
        { keyword: 'Node.js', importance: 'High', reason: 'Matched in backend skills' },
        { keyword: 'PostgreSQL', importance: 'Medium', reason: 'Matched in database skills' },
      ],
      missingKeywords: [
        { keyword: 'Redis', importance: 'High', reason: 'Expected for caching layer' },
        { keyword: 'CI/CD', importance: 'Medium', reason: 'Expected for automated releases' },
      ],
    },
    experienceMatch: {
      score: 82,
      assessment: 'Demonstrates both frontend and API integration experience.',
    },
    responsibilityMatch: {
      matched: [
        {
          responsibility: 'Full-stack feature delivery with React and Node.js',
          assessment: 'Evident across experience & projects.',
        },
        {
          responsibility: 'Containerized local workflows with Docker',
          assessment: 'Docker listed in technical skills.',
        },
      ],
      gaps: [
        {
          responsibility: 'Distributed caching and production deployment automation',
          assessment: 'Add concrete examples of caching or CI/CD workflows.',
        },
      ],
    },
    educationMatch: {
      score: 95,
      assessment: 'Relevant Computer Science degree and coursework.',
      gaps: [],
    },
    recommendations: [
      {
        title: 'Quantify Database & API Optimization',
        description: 'Show measurable backend scalability and latency improvements.',
        impact: 'High',
        category: 'Experience',
        suggestedAction:
          'Specify query latency reductions, caching hit rates, or payload size improvements.',
      },
    ],
    readinessLevel: 'Good Match',
    readinessSummary: 'Good baseline alignment; add backend caching and CI/CD details before applying.',
    createdAt: '2026-10-14T16:30:00.000Z',
  },
];
