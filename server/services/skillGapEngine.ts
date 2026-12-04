/**
 * Deterministic benchmark synthesis engine for skill gap and learning roadmap.
 * Powers offline mode and provides resilient fallback when Gemini API keys are absent.
 */
export function synthesizeSkillGapAnalysis(
  resumeText: string,
  targetRole: string,
  _jobDescription?: string
): any {
  const textLower = resumeText.toLowerCase();
  const roleLower = targetRole.toLowerCase();

  const isFrontend =
    roleLower.includes('front') ||
    roleLower.includes('react') ||
    roleLower.includes('web') ||
    roleLower.includes('ui');

  type BenchmarkSkill = {
    skill: string;
    category: string;
    importance: 'High' | 'Medium' | 'Low';
    keywords: string[];
    partialKeywords: string[];
    whyItMatters: string;
    suggestedAction: string;
    stage: 1 | 2 | 3 | 4;
    duration: string;
    objectives: string[];
    exercises: string[];
    project: string;
    criteria: string;
    resources: Array<{ title: string; type: string; url: string; description: string }>;
  };

  const benchmarks: BenchmarkSkill[] = isFrontend
    ? [
        {
          skill: 'TypeScript',
          category: 'Languages',
          importance: 'High',
          keywords: ['typescript', 'ts', 'generics', 'type-safe'],
          partialKeywords: ['javascript', 'js', 'es6'],
          whyItMatters:
            'Essential for scalable enterprise frontend applications and catching type errors at compile time.',
          suggestedAction:
            'Migrate a standard JavaScript project to TypeScript with strict type checking and custom interfaces.',
          stage: 1,
          duration: '1-2 weeks',
          objectives: [
            'Master interfaces, type aliases, and union types',
            'Configure tsconfig.json for modern React projects',
            'Understand generics and utility types (Partial, Pick, Omit)',
          ],
          exercises: [
            'Refactor 5 vanilla JS functions to strictly typed TypeScript',
            'Create a reusable typed API client wrapper with generic responses',
          ],
          project:
            'Build a Type-Safe Kanban Task Board with local storage persistence and drag-and-drop state.',
          criteria: 'Application builds with 0 TypeScript compilation errors in strict mode.',
          resources: [
            {
              title: 'TypeScript Official Handbook',
              type: 'Documentation',
              url: 'https://www.typescriptlang.org/docs/handbook/intro.html',
              description:
                'Comprehensive guide to TypeScript syntax, types, and compiler configuration.',
            },
            {
              title: 'React TypeScript Cheatsheet',
              type: 'Documentation',
              url: 'https://react-typescript-cheatsheet.netlify.app/',
              description:
                'Practical typing patterns for React components, props, hooks, and events.',
            },
          ],
        },
        {
          skill: 'React & Component Architecture',
          category: 'Frameworks',
          importance: 'High',
          keywords: ['react', 'reactjs', 'jsx', 'hooks', 'usestate', 'useeffect'],
          partialKeywords: ['html', 'dom', 'jquery'],
          whyItMatters:
            'The core library required for modern declarative user interface engineering.',
          suggestedAction:
            'Build modular, decoupled functional components utilizing custom hooks.',
          stage: 1,
          duration: '1-2 weeks',
          objectives: [
            'Master React component lifecycle and hook rules',
            'Implement custom hooks for stateful logic reusability',
            'Optimize re-renders using useMemo and useCallback',
          ],
          exercises: [
            'Create a custom useDebounce and useLocalStorage hook',
            'Build a compound modal component pattern',
          ],
          project:
            'Design and deploy a responsive interactive e-commerce product catalog with faceted filtering.',
          criteria: 'Zero unnecessary component re-renders verified via React DevTools Profiler.',
          resources: [
            {
              title: 'React Official Documentation',
              type: 'Documentation',
              url: 'https://react.dev/learn',
              description:
                'Interactive official tutorials and modern React philosophy from the core team.',
            },
            {
              title: 'freeCodeCamp Frontend Development',
              type: 'Free Course',
              url: 'https://www.freecodecamp.org/learn/front-end-development-libraries/',
              description: 'Hands-on practice building interactive single-page applications.',
            },
          ],
        },
        {
          skill: 'State Management (Zustand / Redux)',
          category: 'Architecture',
          importance: 'Medium',
          keywords: ['redux', 'zustand', 'context api', 'state management', 'store'],
          partialKeywords: ['usestate', 'usereducer'],
          whyItMatters:
            'Maintains predictable global state and data flow across complex multi-view applications.',
          suggestedAction:
            'Implement lightweight store slices with Zustand or Redux Toolkit.',
          stage: 2,
          duration: '1 week',
          objectives: [
            'Learn global store initialization and selector subscriptions',
            'Manage async data fetching states with slice actions',
            'Persist selected store slices to browser storage',
          ],
          exercises: [
            'Build a global shopping cart state with add, remove, and quantity update actions',
            'Implement undo/redo state history using an immutable store',
          ],
          project:
            'Develop a Multi-step Interactive Job Application Tracker with global filtering and analytics.',
          criteria: 'State changes are predictable, immutable, and inspectable in dev tools.',
          resources: [
            {
              title: 'Zustand Official Documentation',
              type: 'Documentation',
              url: 'https://zustand.docs.pmnd.rs/getting-started/introduction',
              description: 'Lightweight, modern state management guide with minimal boilerplate.',
            },
          ],
        },
        {
          skill: 'Web Performance & Core Web Vitals',
          category: 'Optimization',
          importance: 'High',
          keywords: [
            'performance',
            'lighthouse',
            'lazy loading',
            'code-splitting',
            'vitals',
            'optimization',
          ],
          partialKeywords: ['caching', 'assets'],
          whyItMatters:
            'Directly impacts conversion rates, user retention, SEO rankings, and Lighthouse audit scores.',
          suggestedAction:
            'Profile page loads, implement dynamic import() code-splitting, and optimize image delivery.',
          stage: 2,
          duration: '1 week',
          objectives: [
            'Diagnose Largest Contentful Paint (LCP) and Cumulative Layout Shift (CLS)',
            'Implement code splitting with React.lazy and Suspense',
            'Optimize asset loading, web fonts, and SVGs',
          ],
          exercises: [
            'Audit an existing web app using Chrome DevTools Lighthouse and eliminate 3 performance bottlenecks',
            'Convert heavy static assets to modern WebP format with responsive srcset',
          ],
          project:
            'Optimize a heavy media gallery web app to achieve a 95+ Google Lighthouse performance score.',
          criteria: 'Lighthouse audit demonstrates green metrics (LCP < 2.5s, CLS < 0.1).',
          resources: [
            {
              title: 'web.dev Core Web Vitals Guide',
              type: 'Documentation',
              url: 'https://web.dev/explore/learn-core-web-vitals',
              description:
                'Google official curriculum on measuring and optimizing real-user performance metrics.',
            },
          ],
        },
        {
          skill: 'Automated Frontend Testing (Jest & RTL)',
          category: 'Testing',
          importance: 'Medium',
          keywords: [
            'jest',
            'vitest',
            'react testing library',
            'unit testing',
            'cypress',
            'playwright',
          ],
          partialKeywords: ['testing', 'debug'],
          whyItMatters:
            'Guarantees reliable software regressions prevention and confidence during frequent deployments.',
          suggestedAction:
            'Write behavior-driven component tests querying elements accessible to users.',
          stage: 3,
          duration: '1-2 weeks',
          objectives: [
            'Write unit tests for utility functions and custom hooks',
            'Test user interactions (clicks, keyboard input) using user-event',
            'Mock asynchronous REST API calls with MSW (Mock Service Worker)',
          ],
          exercises: [
            'Write unit test coverage for an authentication login form component',
            'Test edge case validation and error alert displays',
          ],
          project:
            'Implement a comprehensive test suite for a financial dashboard achieving >80% test coverage.',
          criteria: 'All test assertions pass cleanly in CI workflow without flake.',
          resources: [
            {
              title: 'React Testing Library Documentation',
              type: 'Documentation',
              url: 'https://testing-library.com/docs/react-testing-library/intro/',
              description:
                'Official guide on testing React components from an end-user perspective.',
            },
          ],
        },
        {
          skill: 'REST API Integration & Data Fetching',
          category: 'Networking',
          importance: 'High',
          keywords: ['fetch', 'axios', 'tanstack query', 'react query', 'rest api', 'endpoints'],
          partialKeywords: ['http', 'json', 'ajax'],
          whyItMatters:
            'Crucial for connecting modern frontend interfaces with real-time backend data services.',
          suggestedAction:
            'Implement resilient data fetching with TanStack Query including caching and error handling.',
          stage: 3,
          duration: '1 week',
          objectives: [
            'Handle loading, error, and refetch states gracefully',
            'Implement pagination and infinite scroll data fetching',
            'Cache responses to eliminate duplicate network requests',
          ],
          exercises: [
            'Connect to a public REST API (e.g. GitHub or OpenWeather) with retry backoff',
            'Implement optimistic UI updates on item deletion',
          ],
          project:
            'Build a Real-Time Cryptocurrency & Stock Tracker with auto-polling and error boundaries.',
          criteria:
            'Zero unhandled network exceptions and instant UI response during background refetch.',
          resources: [
            {
              title: 'MDN Fetch API Reference',
              type: 'Documentation',
              url: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API',
              description: 'Definitive browser documentation for asynchronous HTTP networking.',
            },
          ],
        },
        {
          skill: 'Frontend System Design & Technical Interviews',
          category: 'Career Prep',
          importance: 'High',
          keywords: ['system design', 'architecture', 'scalability', 'interview', 'algorithms'],
          partialKeywords: ['design', 'collaboration'],
          whyItMatters:
            'Differentiates candidates in mid-to-senior technical interviews and team leadership evaluations.',
          suggestedAction:
            'Practice designing end-to-end frontend architectures for popular web platforms.',
          stage: 4,
          duration: '1-2 weeks',
          objectives: [
            'Design scalable frontend architectures (e.g. Autocomplete search, Newsfeed, Collaborative editor)',
            'Articulate trade-offs between Client-Side Rendering (CSR) and Server-Side Rendering (SSR)',
            'Prepare concise behavioral STAR stories highlighting technical challenges solved',
          ],
          exercises: [
            'Architect a resilient offline-first document editing app on a virtual whiteboard',
            'Solve 10 classic JavaScript coding interview questions (closures, event loop, debounce)',
          ],
          project:
            'Document an end-to-end Technical Design Specification (RFC) for a high-traffic SaaS dashboard.',
          criteria: 'Demonstrates deep architectural trade-off reasoning during mock technical interviews.',
          resources: [
            {
              title: 'Frontend Interview Handbook',
              type: 'Free Course',
              url: 'https://www.frontendinterviewhandbook.com/',
              description:
                'Open-source guide covering technical questions, algorithms, and system design.',
            },
          ],
        },
      ]
    : [
        {
          skill: 'API Architecture & RESTful Design',
          category: 'Backend',
          importance: 'High',
          keywords: ['rest', 'api', 'endpoints', 'express', 'fastapi', 'routing'],
          partialKeywords: ['http', 'json', 'server'],
          whyItMatters:
            'The backbone of modern distributed systems, services, and mobile applications.',
          suggestedAction:
            'Design clean REST endpoints adhering to standard HTTP status codes, versioning, and validation.',
          stage: 1,
          duration: '1-2 weeks',
          objectives: [
            'Design idempotent and secure REST endpoints',
            'Implement request body schema validation (e.g. Zod or Joi)',
            'Structure scalable controller-service-repository patterns',
          ],
          exercises: [
            'Build a CRUD API with structured error responses',
            'Implement rate limiting and request logging middleware',
          ],
          project:
            'Develop a Secure Role-Based Document Management API with audit logging and pagination.',
          criteria: 'All endpoints pass automated integration test suites with 200/400/401/404 handling.',
          resources: [
            {
              title: 'RESTful API Design Best Practices',
              type: 'Documentation',
              url: 'https://restfulapi.net/',
              description:
                'Foundational principles of REST architectural constraints and resource modeling.',
            },
          ],
        },
        {
          skill: 'Relational Database Modeling & SQL',
          category: 'Databases',
          importance: 'High',
          keywords: ['sql', 'postgresql', 'postgres', 'mysql', 'prisma', 'orm', 'queries'],
          partialKeywords: ['database', 'data', 'tables'],
          whyItMatters:
            'Fundamental for high-integrity transactional persistence and scalable query execution.',
          suggestedAction:
            'Design normalized relational schemas with indexes, foreign keys, and query plans.',
          stage: 1,
          duration: '1-2 weeks',
          objectives: [
            'Master multi-table JOINs, aggregations, and subqueries',
            'Understand B-Tree indexing and EXPLAIN query plan execution',
            'Prevent SQL injection using parameterized prepared queries',
          ],
          exercises: [
            'Write complex analytical queries calculating monthly active users and retention',
            'Optimize a slow 500ms query down to under 15ms with targeted composite indexing',
          ],
          project:
            'Build an E-Commerce Relational Database with inventory constraints, orders, and payment tracking.',
          criteria:
            'Schema enforces strict foreign key integrity and zero full-table-scan bottlenecks.',
          resources: [
            {
              title: 'PostgreSQL Official Tutorial',
              type: 'Documentation',
              url: 'https://www.postgresql.org/docs/current/tutorial.html',
              description:
                'Comprehensive guide to modern relational database management and SQL.',
            },
          ],
        },
        {
          skill: 'Authentication, Authorization & Security',
          category: 'Security',
          importance: 'High',
          keywords: ['jwt', 'oauth', 'bcrypt', 'authentication', 'authorization', 'cors', 'tokens'],
          partialKeywords: ['security', 'login', 'passwords'],
          whyItMatters:
            'Guarantees zero-trust user isolation, privacy compliance, and protection against OWASP threats.',
          suggestedAction:
            'Implement secure JWT refresh token rotation and salted bcrypt password hashing.',
          stage: 2,
          duration: '1 week',
          objectives: [
            'Implement secure HTTP-only cookie session handling',
            'Configure Role-Based Access Control (RBAC) middleware',
            'Defend against common vulnerabilities (OWASP Top 10, CSRF, XSS)',
          ],
          exercises: [
            'Build a token refresh rotation mechanism with instant revocation',
            'Implement signed authorization headers validation',
          ],
          project: 'Create an Enterprise Multi-Tenant User Management & Auth Microservice.',
          criteria: 'Passes automated security vulnerability scans with no token leaks.',
          resources: [
            {
              title: 'OWASP Security Cheat Sheet',
              type: 'Documentation',
              url: 'https://cheatsheetseries.owasp.org/',
              description:
                'Practical developer guidance on implementing secure authentication and session management.',
            },
          ],
        },
        {
          skill: 'Containerization & Docker',
          category: 'DevOps',
          importance: 'Medium',
          keywords: ['docker', 'container', 'dockerfile', 'compose', 'kubernetes', 'k8s'],
          partialKeywords: ['linux', 'deployment'],
          whyItMatters:
            'Standardizes environments from local development to production cloud deployment.',
          suggestedAction:
            'Containerize an application using lightweight multi-stage Docker builds.',
          stage: 2,
          duration: '1 week',
          objectives: [
            'Write efficient multi-stage Dockerfiles to minimize image size',
            'Configure multi-container environments with docker-compose',
            'Manage container volume persistence and network isolation',
          ],
          exercises: [
            'Package a full-stack app into a reproducible 80MB Alpine container image',
            'Spin up an automated dev environment with backend, database, and cache',
          ],
          project:
            'Create a fully containerized local microservices stack with automated health checks.',
          criteria: 'Single command `docker compose up` starts the entire system cleanly.',
          resources: [
            {
              title: 'Docker Official Get Started Guide',
              type: 'Documentation',
              url: 'https://docs.docker.com/get-started/',
              description:
                'Hands-on tutorial covering containerization, images, volumes, and networking.',
            },
          ],
        },
        {
          skill: 'Caching & Caching Strategies (Redis)',
          category: 'Performance',
          importance: 'Medium',
          keywords: ['redis', 'cache', 'caching', 'memcached', 'pub/sub', 'in-memory'],
          partialKeywords: ['memory', 'speed'],
          whyItMatters:
            'Reduces database load by orders of magnitude and accelerates API response latency.',
          suggestedAction:
            'Implement cache-aside strategy and rate-limiting using Redis in-memory storage.',
          stage: 3,
          duration: '1 week',
          objectives: [
            'Master Cache-Aside and Write-Through caching patterns',
            'Implement Time-To-Live (TTL) key expiration policies',
            'Use Redis for sliding-window API rate limiting',
          ],
          exercises: [
            'Cache heavy database query results and benchmark latency reduction',
            'Implement distributed token bucket rate limiting in Redis',
          ],
          project:
            'Build a High-Throughput URL Shortener with Redis caching and click analytics.',
          criteria: 'Cache hit ratio exceeds 90% for repeated queries with sub-5ms response times.',
          resources: [
            {
              title: 'Redis University Free Courses',
              type: 'Free Course',
              url: 'https://university.redis.com/',
              description:
                'Free interactive courses on Redis data structures and system architecture.',
            },
          ],
        },
        {
          skill: 'Backend System Design & Scalability',
          category: 'System Design',
          importance: 'High',
          keywords: ['system design', 'scalability', 'microservices', 'load balancing', 'concurrency'],
          partialKeywords: ['architecture', 'design'],
          whyItMatters:
            'Essential for technical interview rounds and engineering robust high-traffic services.',
          suggestedAction:
            'Study distributed systems patterns: load balancing, partitioning, and message queues.',
          stage: 4,
          duration: '1-2 weeks',
          objectives: [
            'Master horizontal vs vertical scaling trade-offs',
            'Understand CAP theorem, event-driven architecture, and queues',
            'Design systems handling 10,000+ concurrent requests',
          ],
          exercises: [
            'Draw the architectural blueprint for an Instagram-like photo sharing feed',
            'Design a resilient distributed background job worker system',
          ],
          project:
            'Document a detailed Architecture RFC for a Distributed Notification Delivery Engine.',
          criteria: 'Clear articulation of database sharding, caching layers, and fault tolerance.',
          resources: [
            {
              title: 'System Design Primer',
              type: 'Documentation',
              url: 'https://github.com/donnemartin/system-design-primer',
              description:
                'Industry-standard open source guide to learning large-scale distributed systems.',
            },
          ],
        },
      ];

  const matchedSkills: any[] = [];
  const partiallyMatchedSkills: any[] = [];
  const missingSkills: any[] = [];

  benchmarks.forEach((b) => {
    const isMatched = b.keywords.some((kw) => textLower.includes(kw));
    const isPartial = !isMatched && b.partialKeywords.some((pkw) => textLower.includes(pkw));

    if (isMatched) {
      const matchedKw = b.keywords.find((kw) => textLower.includes(kw)) || b.skill;
      const idx = textLower.indexOf(matchedKw);
      const snippetStart = Math.max(0, idx - 40);
      const snippetEnd = Math.min(resumeText.length, idx + matchedKw.length + 60);
      const evidence = `"...${resumeText.substring(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim()}..."`;

      matchedSkills.push({
        skill: b.skill,
        status: 'matched',
        importance: b.importance,
        category: b.category,
        whyItMatters: b.whyItMatters,
        resumeEvidence: evidence,
        suggestedAction:
          'Continue highlighting this strength with quantified impact metrics in your resume bullets.',
      });
    } else if (isPartial) {
      const partialKw =
        b.partialKeywords.find((pkw) => textLower.includes(pkw)) || 'related concept';
      partiallyMatchedSkills.push({
        skill: b.skill,
        status: 'partially_matched',
        importance: b.importance,
        category: b.category,
        whyItMatters: b.whyItMatters,
        resumeEvidence: `Found foundational knowledge of "${partialKw}" in resume, but missing direct demonstration of production ${b.skill}.`,
        suggestedAction: b.suggestedAction,
      });
    } else {
      missingSkills.push({
        skill: b.skill,
        status: 'missing',
        importance: b.importance,
        category: b.category,
        whyItMatters: b.whyItMatters,
        suggestedAction: b.suggestedAction,
      });
    }
  });

  const totalIdentifiedSkills = benchmarks.length;
  const matchedSkillsCount = matchedSkills.length;
  const partialSkillsCount = partiallyMatchedSkills.length;
  const missingSkillsCount = missingSkills.length;

  const readinessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(((matchedSkillsCount * 1.0 + partialSkillsCount * 0.5) / totalIdentifiedSkills) * 100)
    )
  );

  const readinessLevel =
    readinessScore >= 80
      ? 'Strong Match'
      : readinessScore >= 60
      ? 'Good Match'
      : readinessScore >= 40
      ? 'Developing'
      : 'Foundational';

  const highPriorityGaps = missingSkills
    .filter((m) => m.importance === 'High')
    .map((m) => m.skill)
    .concat(partiallyMatchedSkills.filter((p) => p.importance === 'High').map((p) => p.skill))
    .slice(0, 3);

  const stagesMap: Record<
    number,
    { title: string; description: string; duration: string; items: any[] }
  > = {
    1: {
      title: 'Stage 1: Fundamentals & Core Gaps',
      description:
        'Close high-priority conceptual gaps and master the baseline tools required on day one.',
      duration: '2-3 weeks',
      items: [],
    },
    2: {
      title: 'Stage 2: Applied Skills & Advanced Techniques',
      description:
        'Deepen proficiency with real-world architecture, optimization, and production workflows.',
      duration: '2-3 weeks',
      items: [],
    },
    3: {
      title: 'Stage 3: Practical Projects & Proof-of-Skill',
      description:
        'Build portfolio-ready projects demonstrating verified hands-on capability to employers.',
      duration: '3-4 weeks',
      items: [],
    },
    4: {
      title: 'Stage 4: Interview & Job Preparation',
      description:
        'Prepare technical system design concepts, live coding fluency, and resume bullet accomplishments.',
      duration: '1-2 weeks',
      items: [],
    },
  };

  benchmarks.forEach((b, idx) => {
    stagesMap[b.stage].items.push({
      id: `item-${b.stage}-${idx + 1}`,
      skill: b.skill,
      priority: b.importance,
      estimatedDuration: b.duration,
      keyObjectives: b.objectives,
      practicalExercises: b.exercises,
      projectTask: b.project,
      completionCriteria: b.criteria,
      resources: b.resources,
      status: 'not_started',
    });
  });

  const roadmapStages = [1, 2, 3, 4].map((stageNum) => ({
    stageNumber: stageNum,
    title: stagesMap[stageNum].title,
    description: stagesMap[stageNum].description,
    estimatedDuration: stagesMap[stageNum].duration,
    items: stagesMap[stageNum].items,
  }));

  return {
    readiness: {
      totalIdentifiedSkills,
      matchedSkillsCount,
      partialSkillsCount,
      missingSkillsCount,
      readinessScore,
      readinessLevel,
      calculationFormula:
        '(Matched Skills × 1.0 + Partial Skills × 0.5) / Total Target Skills × 100',
      summaryText: `Your resume demonstrates ${readinessLevel.toLowerCase()} alignment (${readinessScore}%) with benchmark requirements for ${targetRole}. Focus first on closing the high-priority gap in ${highPriorityGaps.join(', ') || 'core tooling'} to significantly enhance interview callback rates.`,
      highPriorityGaps,
    },
    matchedSkills,
    partiallyMatchedSkills,
    missingSkills,
    roadmapStages,
  };
}
