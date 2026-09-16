import { ActionVerb, ActionVerbCategory } from '../types';

export const ACTION_VERBS: ActionVerb[] = [
  // Engineering
  {
    verb: 'Developed',
    category: 'Engineering',
    description: 'Use when describing end-to-end creation of systems, features, APIs, or software applications.',
    roleAlignment: ['Software Engineer', 'Full Stack Developer', 'Backend Developer', 'Frontend Developer', 'Mobile Developer'],
  },
  {
    verb: 'Engineered',
    category: 'Engineering',
    description: 'Emphasizes technical rigor, fault-tolerant design, and complex problem-solving.',
    roleAlignment: ['Software Engineer', 'Systems Engineer', 'DevOps Engineer', 'Cloud Architect'],
  },
  {
    verb: 'Optimized',
    category: 'Engineering',
    description: 'Ideal for demonstrating performance gains, memory reduction, speed improvements, or latency cuts.',
    roleAlignment: ['Software Engineer', 'Backend Developer', 'Database Administrator', 'Site Reliability Engineer'],
  },
  {
    verb: 'Architected',
    category: 'Engineering',
    description: 'Highlights high-level system design, microservices, cloud infrastructure, or multi-tier schemas.',
    roleAlignment: ['Tech Lead', 'Solutions Architect', 'Principal Engineer', 'Staff Engineer'],
  },
  {
    verb: 'Automated',
    category: 'Engineering',
    description: 'Shows initiative in eliminating manual toil through CI/CD pipelines, scripting, or batch tasks.',
    roleAlignment: ['DevOps Engineer', 'QA Engineer', 'Backend Developer', 'Cloud Engineer'],
  },
  {
    verb: 'Refactored',
    category: 'Engineering',
    description: 'Demonstrates code hygiene, debt reduction, maintainability, and clean architecture implementation.',
    roleAlignment: ['Software Engineer', 'Frontend Developer', 'Backend Developer'],
  },
  {
    verb: 'Integrated',
    category: 'Engineering',
    description: 'Best for connecting third-party APIs, legacy databases, payment gateways, or webhooks.',
    roleAlignment: ['Full Stack Developer', 'Backend Developer', 'Integration Specialist'],
  },
  {
    verb: 'Scaled',
    category: 'Engineering',
    description: 'Proves capability to support traffic surges, higher concurrency, or petabyte-scale data pipelines.',
    roleAlignment: ['Backend Developer', 'Cloud Engineer', 'DevOps Engineer', 'Data Engineer'],
  },
  {
    verb: 'Implemented',
    category: 'Engineering',
    description: 'Solid verb for putting specifications, design patterns, security standards, or algorithms into practice.',
    roleAlignment: ['Software Engineer', 'Frontend Developer', 'Security Engineer'],
  },

  // Leadership
  {
    verb: 'Led',
    category: 'Leadership',
    description: 'Core leadership verb for guiding multidisciplinary teams, sprints, or cross-functional groups.',
    roleAlignment: ['Engineering Manager', 'Team Lead', 'Product Manager', 'Director', 'Scrum Master'],
  },
  {
    verb: 'Spearheaded',
    category: 'Leadership',
    description: 'Indicates pioneering an initiative from inception, showing autonomous drive and vision.',
    roleAlignment: ['Tech Lead', 'Staff Engineer', 'Product Manager', 'Founder'],
  },
  {
    verb: 'Orchestrated',
    category: 'Leadership',
    description: 'Reflects complex stakeholder alignment, multi-phase project releases, or enterprise-wide programs.',
    roleAlignment: ['Project Manager', 'Program Manager', 'Director', 'Engineering Manager'],
  },
  {
    verb: 'Mentored',
    category: 'Leadership',
    description: 'Highlights dedication to junior developer growth, peer onboarding, code reviews, and talent retention.',
    roleAlignment: ['Senior Engineer', 'Tech Lead', 'Engineering Manager', 'Team Lead'],
  },
  {
    verb: 'Championed',
    category: 'Leadership',
    description: 'Shows advocacy for engineering excellence, accessibility, security best practices, or customer needs.',
    roleAlignment: ['Product Manager', 'UX Lead', 'Principal Architect', 'Staff Engineer'],
  },
  {
    verb: 'Directed',
    category: 'Leadership',
    description: 'Conveys executive authority, team management, strategy allocation, and department governance.',
    roleAlignment: ['Director', 'Head of Engineering', 'VP of Product', 'General Manager'],
  },
  {
    verb: 'Delegated',
    category: 'Leadership',
    description: 'Shows managerial maturity in distributing responsibilities according to team strengths.',
    roleAlignment: ['Project Manager', 'Engineering Manager', 'Scrum Master'],
  },

  // Data
  {
    verb: 'Analyzed',
    category: 'Data',
    description: 'Essential for investigating datasets, user behavior patterns, root causes, or system logs.',
    roleAlignment: ['Data Analyst', 'Data Scientist', 'Business Analyst', 'Product Analyst'],
  },
  {
    verb: 'Modeled',
    category: 'Data',
    description: 'Highlights statistical simulations, machine learning training, predictive models, or relational schemas.',
    roleAlignment: ['Machine Learning Engineer', 'Data Scientist', 'BI Analyst'],
  },
  {
    verb: 'Visualized',
    category: 'Data',
    description: 'Demonstrates communication of insights via Tableau, PowerBI, D3.js, or executive dashboards.',
    roleAlignment: ['Data Analyst', 'BI Developer', 'Frontend Developer'],
  },
  {
    verb: 'Forecasted',
    category: 'Data',
    description: 'Proves capability in financial modeling, trend projection, demand estimation, or capacity planning.',
    roleAlignment: ['Data Scientist', 'Financial Analyst', 'Operations Research Analyst'],
  },
  {
    verb: 'Audited',
    category: 'Data',
    description: 'Shows rigor in data integrity, compliance checking, security auditing, or quality validation.',
    roleAlignment: ['Data Governance Analyst', 'Security Analyst', 'Compliance Officer'],
  },
  {
    verb: 'Synthesized',
    category: 'Data',
    description: 'Reflects ability to distill complex disparate sources into actionable strategic recommendations.',
    roleAlignment: ['Business Analyst', 'Product Strategist', 'Research Scientist'],
  },

  // Product
  {
    verb: 'Defined',
    category: 'Product',
    description: 'Conveys clarity in formulating product requirements (PRDs), user stories, and acceptance criteria.',
    roleAlignment: ['Product Manager', 'Product Owner', 'Technical Product Manager'],
  },
  {
    verb: 'Prioritized',
    category: 'Product',
    description: 'Demonstrates strategic trade-off decision making using RICE/MoSCoW frameworks for sprint backlogs.',
    roleAlignment: ['Product Manager', 'Product Owner', 'Scrum Master'],
  },
  {
    verb: 'Shipped',
    category: 'Product',
    description: 'High-energy verb denoting successful customer-facing product launch and delivery to production.',
    roleAlignment: ['Product Manager', 'Software Engineer', 'Founder'],
  },
  {
    verb: 'Discovered',
    category: 'Product',
    description: 'Highlights continuous user research, interviews, and market opportunity validation.',
    roleAlignment: ['Product Manager', 'UX Researcher', 'Product Designer'],
  },
  {
    verb: 'Roadmapped',
    category: 'Product',
    description: 'Shows forward-looking vision and timeline governance for multi-quarter feature deliverables.',
    roleAlignment: ['Product Manager', 'Director of Product', 'Program Manager'],
  },

  // Design
  {
    verb: 'Crafted',
    category: 'Design',
    description: 'Emphasizes intentionality, polish, and artisanal attention to UI details and design systems.',
    roleAlignment: ['Product Designer', 'UI/UX Designer', 'Frontend Engineer'],
  },
  {
    verb: 'Standardized',
    category: 'Design',
    description: 'Highlights creation of design tokens, component libraries, and unified brand guidelines.',
    roleAlignment: ['Design System Lead', 'UI Designer', 'Frontend Architect'],
  },
  {
    verb: 'Wireframed',
    category: 'Design',
    description: 'Reflects low-to-high fidelity user flow prototyping in Figma, testing IA before development.',
    roleAlignment: ['UX Designer', 'Interaction Designer', 'Product Designer'],
  },
  {
    verb: 'Conceptualized',
    category: 'Design',
    description: 'Shows early-stage creative ideation, mood boards, and novel interaction paradigms.',
    roleAlignment: ['Creative Director', 'Lead Designer', 'Art Director'],
  },

  // Marketing
  {
    verb: 'Launched',
    category: 'Marketing',
    description: 'Ideal for go-to-market (GTM) rollouts, advertising campaigns, and public feature debuts.',
    roleAlignment: ['Marketing Manager', 'Growth Marketer', 'Product Marketing Manager'],
  },
  {
    verb: 'Converted',
    category: 'Marketing',
    description: 'Emphasizes customer acquisition, landing page conversion rate optimization, and funnel progression.',
    roleAlignment: ['Growth Marketer', 'Performance Marketer', 'Content Strategist'],
  },
  {
    verb: 'Positioned',
    category: 'Marketing',
    description: 'Shows strategic brand differentiation, competitive messaging, and target demographic resonance.',
    roleAlignment: ['Product Marketing Manager', 'Brand Strategist', 'CMO'],
  },
  {
    verb: 'Amplified',
    category: 'Marketing',
    description: 'Highlights scaling organic reach, viral loops, influencer partnerships, or social media impressions.',
    roleAlignment: ['Social Media Manager', 'Content Marketer', 'Community Manager'],
  },

  // Operations
  {
    verb: 'Streamlined',
    category: 'Operations',
    description: 'Excellence in simplifying workflows, cutting bottlenecks, and accelerating turnaround times.',
    roleAlignment: ['Operations Manager', 'Project Manager', 'Process Engineer', 'Scrum Master'],
  },
  {
    verb: 'Centralized',
    category: 'Operations',
    description: 'Consolidating fragmented documentation, tools, or vendors into a single source of truth.',
    roleAlignment: ['Operations Lead', 'Knowledge Manager', 'IT Administrator'],
  },
  {
    verb: 'Negotiated',
    category: 'Operations',
    description: 'Cost-savings and contract terms with SaaS vendors, hardware suppliers, or enterprise clients.',
    roleAlignment: ['Procurement Specialist', 'Operations Manager', 'Account Executive'],
  },
];

export const ACTION_VERB_CATEGORIES: ActionVerbCategory[] = [
  'All',
  'Leadership',
  'Engineering',
  'Data',
  'Product',
  'Design',
  'Marketing',
  'Operations',
];

/**
 * Filters action verbs based on search term, category filter, and optional role priority
 */
export function filterActionVerbs(
  verbs: ActionVerb[],
  options: {
    category?: ActionVerbCategory;
    searchQuery?: string;
    targetRole?: string;
  }
): { recommended: ActionVerb[]; all: ActionVerb[] } {
  const { category = 'All', searchQuery = '', targetRole = '' } = options;
  const query = searchQuery.trim().toLowerCase();
  const normalizedRole = targetRole.trim().toLowerCase();

  const filtered = verbs.filter((item) => {
    // Category match
    if (category !== 'All' && item.category !== category) {
      return false;
    }
    // Search match
    if (query) {
      const verbMatch = item.verb.toLowerCase().includes(query);
      const descMatch = item.description.toLowerCase().includes(query);
      const catMatch = item.category.toLowerCase().includes(query);
      return verbMatch || descMatch || catMatch;
    }
    return true;
  });

  // Highlight recommended verbs matching target role
  const recommended: ActionVerb[] = [];
  const other: ActionVerb[] = [];

  if (normalizedRole) {
    for (const item of filtered) {
      const isAligned =
        item.roleAlignment?.some((r) => r.toLowerCase().includes(normalizedRole) || normalizedRole.includes(r.toLowerCase())) ||
        (normalizedRole.includes('engineer') && item.category === 'Engineering') ||
        (normalizedRole.includes('developer') && item.category === 'Engineering') ||
        (normalizedRole.includes('data') && item.category === 'Data') ||
        (normalizedRole.includes('product') && item.category === 'Product') ||
        (normalizedRole.includes('design') && item.category === 'Design') ||
        (normalizedRole.includes('market') && item.category === 'Marketing') ||
        (normalizedRole.includes('lead') && item.category === 'Leadership') ||
        (normalizedRole.includes('manager') && (item.category === 'Leadership' || item.category === 'Operations'));

      if (isAligned) {
        recommended.push(item);
      } else {
        other.push(item);
      }
    }
  } else {
    other.push(...filtered);
  }

  return {
    recommended,
    all: filtered,
  };
}
