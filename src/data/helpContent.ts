/**
 * Comprehensive Help & Career Knowledge Hub Data
 * Structured content for FAQ, Myth Buster, and Formatting Guidelines.
 */

export interface FaqCategory {
  id: string;
  name: string;
  description: string;
}

export interface FaqItem {
  id: string;
  categoryId: string;
  question: string;
  answer: string;
  tags: string[];
}

export interface AtsMyth {
  id: string;
  myth: string;
  reality: string;
  takeaway: string;
}

export interface FormattingRule {
  id: string;
  category: 'layout' | 'typography' | 'content' | 'elements';
  title: string;
  recommendation: string;
  whyItMatters: string;
  exampleGood: string;
  exampleAvoid: string;
}

export interface FileFormatComparison {
  format: string;
  extension: string;
  bestFor: string;
  pros: string[];
  cons: string[];
  guidance: string;
}

export const FAQ_CATEGORIES: FaqCategory[] = [
  {
    id: 'all',
    name: 'All Topics',
    description: 'Browse all ATS questions and guidance',
  },
  {
    id: 'basics',
    name: 'ATS Basics',
    description: 'Core concepts of how applicant tracking software functions',
  },
  {
    id: 'systems',
    name: 'Real ATS Platforms',
    description: 'Practical nuances of Workday, Greenhouse, Taleo, and more',
  },
  {
    id: 'formatting',
    name: 'Formatting & Layout',
    description: 'Columns, tables, fonts, headings, and visual elements',
  },
  {
    id: 'files',
    name: 'File Formats',
    description: 'When and how to use PDF, DOCX, and plain text',
  },
  {
    id: 'keywords',
    name: 'Keywords & Content',
    description: 'Natural keyword integration and truthful qualification',
  },
  {
    id: 'strategy',
    name: 'Application Strategy',
    description: 'Tailoring applications and navigating recruitment funnels',
  },
];

export const ATS_MYTHS: AtsMyth[] = [
  {
    id: 'myth-rejection-design',
    myth: 'ATS systems automatically reject resumes simply because they lack fancy designs.',
    reality:
      'ATS workflows primarily depend on text parsing, keyword queries, knock-out screening questions (e.g., work authorization, years of experience), and human recruiter filtering. Visual decoration does not advance a resume; in fact, overly complex graphics often obstruct the parser from extracting your text.',
    takeaway:
      'Prioritize clean, machine-readable text structure and authentic qualification match over visual flourishes.',
  },
  {
    id: 'myth-keyword-stuffing',
    myth: 'Repeating keywords dozens of times or hiding white text in margins tricks the ATS into giving a 100% score.',
    reality:
      'Modern ATS parsers strip formatting and present the extracted text in a plain, uniform recruiter viewer where repetitive words or hidden white text become glaringly visible. Keyword stuffing harms your credibility with the human recruiter who ultimately makes the interview decision.',
    takeaway:
      'Incorporate relevant job description terminology naturally and contextually within your bullet points and skills list.',
  },
  {
    id: 'myth-graphics-charts',
    myth: 'Using skill rating bars, infographics, and charts demonstrates modern creative competence.',
    reality:
      'Most ATS document parsers cannot interpret raster images or canvas graphics. A visual bar indicating "React: 90%" is frequently extracted as blank space or meaningless numbers, causing the ATS to register zero proficiency for that skill.',
    takeaway:
      'List competencies as explicit, textual terms (e.g., "React, TypeScript, Next.js") rather than graphic progress bars.',
  },
  {
    id: 'myth-fake-skills',
    myth: 'You can add skills you do not actually have just to satisfy the initial ATS filter.',
    reality:
      'ResumeAI strictly advocates truthful optimization. Claiming unverified skills risks severe disqualification during technical screenings, reference checks, or background verifications. Dishonesty damages your professional standing.',
    takeaway:
      'Focus on spotlighting your genuine, transferable achievements and actual technical capabilities.',
  },
  {
    id: 'myth-pdf-never-read',
    myth: 'ATS systems can never read PDF files, so you must always use Microsoft Word (.docx).',
    reality:
      'Modern ATS platforms handle standard text-based PDFs reliably. The risk with PDFs arises only when the document is an image-only scan, uses unusual font encodings, or contains layered vector text boxes. Always check the specific upload instructions of the employer.',
    takeaway:
      'Submit a text-based PDF when requested, ensuring text can be selected and copied with your cursor.',
  },
  {
    id: 'myth-universal-algorithm',
    myth: 'There is one universal ATS algorithm that grades and ranks all resumes across all companies.',
    reality:
      'Different platforms (such as Workday, Greenhouse, Taleo, iCIMS, or Lever) use varied parsing engines (e.g., Sovren, Textkernel, Daxtra). Moreover, each employer configures their own search criteria, knockout questions, and stage workflows.',
    takeaway:
      'Aim for universal structural clarity rather than trying to game a hypothetical single scoring algorithm.',
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-what-is-ats',
    categoryId: 'basics',
    question: 'What is an Applicant Tracking System (ATS)?',
    answer:
      'An Applicant Tracking System (ATS) is software utilized by recruiters and hiring organizations to collect, categorize, search, and manage job applications throughout the hiring lifecycle. Instead of manually reviewing thousands of raw files in an email inbox, hiring teams use an ATS database to store applicant records, search candidate profiles by skill, and route qualified resumes to hiring managers.',
    tags: ['ats basics', 'overview', 'recruiter workflow'],
  },
  {
    id: 'faq-how-it-parses',
    categoryId: 'basics',
    question: 'How does an ATS parse a resume?',
    answer:
      'When you upload your resume file (PDF or DOCX), an automated text extractor strips visual styling, reads the raw character stream, and uses natural language parsing rules to organize your text into structured fields: Candidate Name, Contact Information, Work Experience, Job Titles, Employers, Dates, Education, and Skills. This structured profile is what recruiters query.',
    tags: ['parsing', 'text extraction', 'data fields'],
  },
  {
    id: 'faq-does-ats-reject',
    categoryId: 'basics',
    question: 'Does an ATS automatically "reject" candidates on its own?',
    answer:
      'In the vast majority of companies, an ATS does not autonomously reject candidates based solely on an arbitrary percentage score. Automated rejections are typically driven by employer-defined knockout questions (e.g., "Do you require visa sponsorship?", "Do you have 5+ years of clinical licensure?"). For standard resumes, humans make the final rejection or advancement decision, assisted by ATS search queries.',
    tags: ['rejection', 'knockout questions', 'automation'],
  },
  {
    id: 'faq-why-keywords-matter',
    categoryId: 'keywords',
    question: 'Why are keywords so critical for ATS visibility?',
    answer:
      'Recruiters frequently manage requisitions with hundreds of applicants. To identify suitable candidates, they run keyword searches within their ATS database (e.g., "Senior Frontend Engineer" + "TypeScript" + "GraphQL"). If your resume does not contain the exact industry terminology or skills matching the job description, your profile may sit unranked in search results.',
    tags: ['keywords', 'search queries', 'job match'],
  },
  {
    id: 'faq-real-systems-workday',
    categoryId: 'systems',
    question: 'How does Workday handle resume parsing?',
    answer:
      'Workday is widely used by enterprise and Fortune 500 organizations. When you upload a resume to Workday, it attempts to pre-fill multi-step form fields (job titles, companies, dates). Complex multi-column layouts frequently cause Workday to misalign dates with wrong employers or combine company names with job titles. Reviewing the auto-filled fields before final submission is crucial.',
    tags: ['workday', 'enterprise', 'auto-fill'],
  },
  {
    id: 'faq-real-systems-greenhouse-lever',
    categoryId: 'systems',
    question: 'How do modern platforms like Greenhouse and Lever operate?',
    answer:
      'Greenhouse and Lever are prominent in technology companies and high-growth startups. Both platforms emphasize recruiter readability, displaying the original resume document side-by-side with an extracted text feed. While their parsers are modern, single-column documents ensure that text extraction reflects your intended reading flow accurately.',
    tags: ['greenhouse', 'lever', 'modern ats'],
  },
  {
    id: 'faq-real-systems-taleo',
    categoryId: 'systems',
    question: 'What should I know about Oracle Taleo parsing?',
    answer:
      'Oracle Taleo is an established enterprise platform. Historically, Taleo parsing rules have been stricter with visual elements such as tables, text boxes, and complex header margins. Candidates applying to organizations using Taleo benefit from conservative, single-column formatting with standard headings.',
    tags: ['taleo', 'oracle', 'legacy parsers'],
  },
  {
    id: 'faq-single-vs-multi-column',
    categoryId: 'formatting',
    question: 'Are two-column or multi-column resumes ATS friendly?',
    answer:
      'While some modern parsers can handle clean multi-column layouts, many systems read text horizontally across the entire page from left to right. This can cause content in column A to merge with adjacent content in column B, turning coherent sentences into scrambled text. A clean, single-column layout is the safest and most reliable format across all platforms.',
    tags: ['columns', 'layout', 'reading order'],
  },
  {
    id: 'faq-tables-and-text-boxes',
    categoryId: 'formatting',
    question: 'Can ATS parsers read tables and text boxes?',
    answer:
      'Text boxes are often treated as independent floating graphic layers by PDF generators. Some ATS parsers skip floating objects entirely or dump their text at the very bottom of the document. Tables can also cause parsing discrepancies when cell borders split date ranges. Avoid text boxes completely, and use standard tab stops or clean whitespace instead of tables for layout.',
    tags: ['tables', 'text boxes', 'layout traps'],
  },
  {
    id: 'faq-headers-and-footers',
    categoryId: 'formatting',
    question: 'Should I put my contact information in the document header?',
    answer:
      'No. Many ATS document converters are configured to ignore document header and footer zones to prevent page numbers, document titles, or repetitive headers from interfering with the candidate profile. Keep your Name, Email, Phone, and Location in the top body section of page one.',
    tags: ['headers', 'footers', 'contact info'],
  },
  {
    id: 'faq-images-icons-graphics',
    categoryId: 'formatting',
    question: 'How do ATS parsers handle images, photos, and icons?',
    answer:
      'Standard ATS text parsers do not perform OCR on embedded images. Headshots, logos, and graphic icons are discarded. Furthermore, replacing written text labels with icons (e.g., using a phone icon without the word "Phone" or a link icon without the URL text) can prevent the contact parser from detecting the field.',
    tags: ['images', 'photos', 'icons'],
  },
  {
    id: 'faq-fonts-recommendations',
    categoryId: 'formatting',
    question: 'Which fonts are best for ATS compatibility?',
    answer:
      'Stick to standard, widely installed system fonts such as Arial, Calibri, Helvetica, Georgia, and Times New Roman. Avoid custom downloaded web fonts, novelty scripts, or decorative serif typefaces, which may fail to embed correctly in PDF exports and cause character encoding glitches.',
    tags: ['fonts', 'typography', 'readability'],
  },
  {
    id: 'faq-bullet-points-formula',
    categoryId: 'formatting',
    question: 'What is the best way to write ATS-friendly resume bullet points?',
    answer:
      'Begin each bullet point with a vigorous action verb, detail the scope of the problem solved, incorporate relevant technical skills, and include measurable metrics whenever authentic. ResumeAI recommends the XYZ formula: "Accomplished [X], measured by [Y], by doing [Z]". Keep bullets concise (1–3 lines).',
    tags: ['bullets', 'xyz formula', 'action verbs'],
  },
  {
    id: 'faq-section-headings',
    categoryId: 'formatting',
    question: 'Why do section headings need to be standard?',
    answer:
      'ATS parsers use keyword patterns to detect where sections begin and end. Standard titles like "Work Experience", "Education", "Skills", and "Certifications" are recognized by 100% of parsers. Creative titles like "My Professional Odyssey" or "Things I Love Doing" may be categorized as miscellaneous notes or ignored entirely.',
    tags: ['headings', 'sections', 'categorization'],
  },
  {
    id: 'faq-pdf-vs-docx',
    categoryId: 'files',
    question: 'Should I submit a PDF or a Word (.docx) document?',
    answer:
      'If the employer portal specifies a preferred format, always follow their instruction. When both are accepted, a text-based PDF is generally preferred because it locks your typography and formatting for human reviewers while parsing reliably. If an older portal specifically requests .docx, provide a Word file.',
    tags: ['pdf', 'docx', 'file formats'],
  },
  {
    id: 'faq-date-formatting',
    categoryId: 'formatting',
    question: 'What is the best way to format employment dates?',
    answer:
      'Consistency is the key rule. Use Month Year to Month Year, such as "Jan 2022 – Present" or "January 2022 – May 2024". Avoid ambiguous numerical formats like "03/04/22", which can be interpreted as either March 4th or April 3rd by international systems.',
    tags: ['dates', 'employment timeline', 'consistency'],
  },
];

export const FORMATTING_GUIDELINES: FormattingRule[] = [
  {
    id: 'rule-single-column',
    category: 'layout',
    title: 'Single-Column Structure as Safe Default',
    recommendation: 'Format all experience, education, and skills in a linear, single-column reading hierarchy.',
    whyItMatters:
      'Parsers read text top-to-bottom and left-to-right. Multi-column resumes frequently cause columns to be spliced together into jumbled sentences.',
    exampleGood: 'Company Name | Senior Software Engineer | Jan 2023 – Present\n• Developed distributed data pipelines in TypeScript and Node.js.',
    exampleAvoid: 'Left column containing company names while right column contains dates and bullet points in an unlinked table.',
  },
  {
    id: 'rule-margins',
    category: 'layout',
    title: 'Practical Margins (0.5 to 1.0 Inch)',
    recommendation: 'Maintain standard page margins between 0.5 inches (12.7mm) and 1.0 inch (25.4mm).',
    whyItMatters:
      'Overly narrow margins (<0.4 in) risk clipping when printed or converted, while margins >1.2 in waste valuable page real estate needed for substantive accomplishments.',
    exampleGood: '0.75 inch uniform margins around all four sides for optimal balance of whitespace and density.',
    exampleAvoid: '0.2 inch margins that crowd page edges and make the document look cramped and difficult to scan.',
  },
  {
    id: 'rule-fonts',
    category: 'typography',
    title: 'Universal System Fonts',
    recommendation: 'Use clean, universally recognized fonts: Arial, Calibri, Helvetica, Georgia, or Times New Roman.',
    whyItMatters:
      'Rare or custom web fonts often lack embedded character mappings in PDFs, leading the parser to replace letters with replacement symbols.',
    exampleGood: 'Calibri 10.5pt for body text with 14pt bold section headings.',
    exampleAvoid: 'Unusual script, gothic, or hand-drawn decorative fonts downloaded from online typography sites.',
  },
  {
    id: 'rule-xyz-formula',
    category: 'content',
    title: 'ResumeAI XYZ Achievement Formula',
    recommendation: 'Structure bullet points as: Accomplished [X], measured by [Y], by doing [Z].',
    whyItMatters:
      'Recruiters look for verifiable business outcomes rather than passive job duty lists. Include truthful numbers when available; never fabricate statistics.',
    exampleGood: '• Reduced API latency by 42% (measured by Datadog P99 metrics) by re-architecting Redis caching layers.',
    exampleAvoid: '• Responsible for working on API performance and cache tickets.',
  },
  {
    id: 'rule-headings',
    category: 'content',
    title: 'Recognizable Standard Section Headings',
    recommendation: 'Use canonical section titles: Summary, Experience, Education, Skills, Projects, Certifications.',
    whyItMatters:
      'Parsers match headings against predefined dictionaries. Creative headings confuse the classification algorithms.',
    exampleGood: 'Experience (or Work Experience), Skills (or Technical Skills), Education.',
    exampleAvoid: 'Where I Made An Impact, Knowledge Vault, My Life in Code.',
  },
  {
    id: 'rule-dates',
    category: 'content',
    title: 'Consistent Chronological Dates',
    recommendation: 'Use standard Month + Year formats consistently: "Mar 2021 – Present" or "March 2021 – May 2023".',
    whyItMatters:
      'ATS platforms calculate total years of experience automatically. Missing or ambiguous dates disrupt tenure calculation.',
    exampleGood: 'Aug 2021 – Nov 2024 (consistent three-letter month abbreviations throughout).',
    exampleAvoid: 'Mixing "2021-08", "Fall 2022", and "2 years ago" across different roles.',
  },
  {
    id: 'rule-contact-info',
    category: 'elements',
    title: 'Clean Textual Contact Information',
    recommendation: 'Place Full Name, Phone Number, Email Address, Location, and LinkedIn in the top body section.',
    whyItMatters:
      'If your phone or email is placed only inside graphic icons or document headers, the ATS may fail to capture your contact details.',
    exampleGood: 'Jane Doe | San Francisco, CA | (555) 123-4567 | jane@example.com | linkedin.com/in/janedoe',
    exampleAvoid: 'Embedding telephone numbers inside a PNG badge or only in a Word header margin.',
  },
  {
    id: 'rule-visual-elements',
    category: 'elements',
    title: 'Eliminate Tables, Text Boxes & Floating Objects',
    recommendation: 'Use standard text paragraphs, indentation, and bullet points instead of nested tables and text boxes.',
    whyItMatters:
      'Floating text boxes and borderless tables are the #1 cause of scrambled text reading order in automated text extractors.',
    exampleGood: 'Standard bulleted lists with tab alignment.',
    exampleAvoid: 'Multi-cell tables used to place job title on left and dates on right.',
  },
];

export const FILE_FORMAT_COMPARISON: FileFormatComparison[] = [
  {
    format: 'PDF',
    extension: '.pdf',
    bestFor: 'Default choice when text-based and allowed by the employer',
    pros: [
      'Preserves exact typographic layout and design on all operating systems',
      'Cannot be accidentally modified or distorted when viewed by recruiters',
      'Modern ATS parsers extract clean selectable text with high fidelity',
    ],
    cons: [
      'Scanned or image-only PDFs cannot be read without OCR',
      'Improperly exported vector text boxes can cause reading-order scrambling',
    ],
    guidance:
      'Use when text is fully selectable (copy-pasteable) and employer does not specifically ask for Word format.',
  },
  {
    format: 'Microsoft Word',
    extension: '.docx',
    bestFor: 'When an employer or agency specifically requests Word format',
    pros: [
      'Universal compatibility with legacy enterprise ATS parsers',
      'Structured text flow is straightforward for automated parsers to digest',
      'Recruiters at staffing agencies often prefer DOCX to redact candidate contact details for clients',
    ],
    cons: [
      'Font appearance and margins can shift depending on recipient Word version',
      'Users often misuse text boxes and tables inside Word documents',
    ],
    guidance:
      'Ideal when an application portal explicitly states "Upload Word document" or when working with external staffing agencies.',
  },
  {
    format: 'Plain Text',
    extension: '.txt',
    bestFor: 'Direct paste into web form boxes or high-security government portals',
    pros: [
      '100% machine-readable with zero risk of visual encoding corruption',
      'Cannot contain hidden visual formatting artifacts',
    ],
    cons: [
      'Lacks visual hierarchy, bold text, or styling for human reviewers',
      'Difficult for human hiring managers to scan quickly',
    ],
    guidance:
      'Use primarily for copy-pasting directly into online application text boxes, not as a primary attached resume document.',
  },
];

export const SAMPLE_RESUME_TEXT = `Jane Doe
San Francisco, CA | (555) 234-5678 | jane.doe@example.com
linkedin.com/in/janedoe-engineer | github.com/janedoe

PROFESSIONAL SUMMARY
Senior Full Stack Engineer with 7+ years of experience building high-performance web applications and distributed cloud systems. Proven track record in TypeScript, React, Node.js, and PostgreSQL, reducing infrastructure latencies and enhancing developer productivity.

WORK EXPERIENCE
Lead Software Engineer | Apex Cloud Systems, San Francisco, CA
Jan 2022 – Present
• Architected scalable microservices handling 12M+ daily requests using TypeScript, Node.js, and Redis, improving P99 API latency by 38%.
• Led a distributed team of 6 engineers to migrate legacy monolith to modular React architecture, reducing frontend bundle size by 45%.
• Implemented automated CI/CD pipelines with GitHub Actions and Docker, accelerating production deployment frequency from weekly to daily.

Software Engineer | Stellar Tech Innovations, Seattle, WA
Jun 2018 – Dec 2021
• Developed responsive customer-facing dashboard features using React, Redux, and Tailwind CSS for 250,000+ active enterprise users.
• Designed and optimized PostgreSQL database schema and query indexes, cutting database CPU utilization by 27%.
• Collaborated closely with product managers and UX designers to build accessible, WCAG 2.1 AA compliant design system components.

TECHNICAL SKILLS
• Programming Languages: TypeScript, JavaScript (ES6+), Python, SQL, HTML5, CSS3
• Frameworks & Libraries: React, Node.js, Express, Next.js, Redux, Tailwind CSS, Jest
• Cloud & Infrastructure: AWS (S3, ECS, Lambda), Docker, PostgreSQL, Redis, Git, CI/CD
• Practices: Agile/Scrum, Test-Driven Development, RESTful API Design, Microservices

EDUCATION
Bachelor of Science in Computer Science
University of Washington, Seattle, WA | Sep 2014 – May 2018

CERTIFICATIONS
• AWS Certified Solutions Architect – Associate (2023)
• Meta Frontend Developer Professional Certificate (2022)`;
