export type PlaygroundModuleId =
  | 'website-audit'
  | 'seo-explorer'
  | 'ai-visibility'
  | 'citation-map'
  | 'content-studio'
  | 'automation-workflow'
  | 'autopilot-approval'
  | 'kill-switch'
  | 'growth-analytics';

export interface PlaygroundScenario {
  id: string;
  domain: string;
  businessName: string;
  industry: string;
  baseTechnicalScore: number;
  baseAiVisibilityRate: number;
  robotsSummary: {
    status: number;
    sitemapsDeclared: string[];
    aiBots: Array<{ bot: string; policy: 'Allowed' | 'Blocked' }>;
  };
  crawledPages: Array<{
    url: string;
    status: number;
    title: string;
    metaDescription: string | null;
    wordCount: number;
    schemaTypes: string[];
    h1: string | null;
  }>;
  seoFindings: Array<{
    id: string;
    severity: 'Critical' | 'High' | 'Medium' | 'Low';
    category: 'On-Page SEO' | 'Technical' | 'Schema' | 'Crawlability';
    title: string;
    affectedUrl: string;
    evidence: string;
    recommendedFix: string;
    scoreDelta: number;
  }>;
  aiVisibilityPrompts: Array<{
    id: string;
    engine: 'ChatGPT' | 'Gemini' | 'Perplexity' | 'Claude';
    intent: 'Commercial' | 'Transactional' | 'Informational';
    prompt: string;
    brandMentioned: boolean;
    citationRank: number | null;
    citedUrl: string | null;
    excerpt: string;
  }>;
  competitorShareOfVoice: Array<{
    brand: string;
    domain: string;
    isSelf?: boolean;
    mentionRate: number;
    citationRate: number;
  }>;
  citationSources: Array<{
    id: string;
    sourceDomain: string;
    authorityTier: 'High' | 'Medium';
    citedByEngines: string[];
    citesSelf: boolean;
    citesCompetitor: string | null;
    targetTopic: string;
    actionType: 'outreach' | 'comparison_page' | 'schema_proof';
  }>;
  contentSample: {
    title: string;
    targetKeyword: string;
    targetUrl: string;
    initialDraft: string;
    aeoDirectAnswerBlock: string;
    faqSchemaBlock: string;
    internalLinkBlock: string;
  };
  automationRuleSample: {
    ruleName: string;
    triggerType: string;
    cooldownMinutes: number;
    maxDailyRuns: number;
    conditions: Array<{ field: string; operator: string; expected: string; logic: 'AND' | 'OR' }>;
    sampleEvents: Array<{
      id: string;
      label: string;
      engine: string;
      severity: 'critical' | 'high' | 'medium';
      scoreDrop: number;
      targetUrl: string;
    }>;
  };
  approvalCandidate: {
    code: string;
    title: string;
    adapter: 'WordPress' | 'Webflow' | 'Webhook CMS';
    targetUrl: string;
    confidence: number;
    evidence: string[];
    beforeTitle: string;
    beforeMeta: string;
    afterTitle: string;
    afterMeta: string;
  };
  growthSeries: Record<
    '7d' | '30d' | '90d',
    Array<{
      label: string;
      seoScore: number;
      aiCitationPct: number;
      contentPublished: number;
      verifiedExecutions: number;
    }>
  >;
}

export const PLAYGROUND_SCENARIOS: PlaygroundScenario[] = [
  {
    id: 'cleandata',
    domain: 'cleandata-studio.vercel.app',
    businessName: 'CleanData Studio',
    industry: 'B2B Data Quality & SQL Observability SaaS',
    baseTechnicalScore: 76,
    baseAiVisibilityRate: 42,
    robotsSummary: {
      status: 200,
      sitemapsDeclared: ['https://cleandata-studio.vercel.app/sitemap.xml'],
      aiBots: [
        { bot: 'GPTBot', policy: 'Allowed' },
        { bot: 'OAI-SearchBot', policy: 'Allowed' },
        { bot: 'PerplexityBot', policy: 'Allowed' },
        { bot: 'ClaudeBot', policy: 'Blocked' },
        { bot: 'Google-Extended', policy: 'Allowed' },
      ],
    },
    crawledPages: [
      {
        url: 'https://cleandata-studio.vercel.app/',
        status: 200,
        title: 'CleanData Studio | Automated SQL Schema Drift',
        metaDescription: null,
        wordCount: 840,
        schemaTypes: ['SoftwareApplication'],
        h1: 'Stop silent pipeline failures before dashboards break',
      },
      {
        url: 'https://cleandata-studio.vercel.app/pricing',
        status: 200,
        title: 'Pricing | CleanData Studio',
        metaDescription: 'Compare Starter, Growth, and Enterprise data observability tiers.',
        wordCount: 620,
        schemaTypes: ['SoftwareApplication', 'Offer'],
        h1: 'Simple pricing for modern data teams',
      },
      {
        url: 'https://cleandata-studio.vercel.app/guides/sql-drift',
        status: 200,
        title: 'Detecting SQL Schema Drift in Postgres & Snowflake',
        metaDescription: 'Practical checklist for detecting breaking SQL schema drift in CI/CD.',
        wordCount: 1480,
        schemaTypes: ['Article'],
        h1: 'Detecting SQL Schema Drift in Postgres & Snowflake',
      },
      {
        url: 'https://cleandata-studio.vercel.app/docs/legacy-v1',
        status: 404,
        title: 'Not Found',
        metaDescription: null,
        wordCount: 42,
        schemaTypes: [],
        h1: null,
      },
    ],
    seoFindings: [
      {
        id: 'cd-f1',
        severity: 'Critical',
        category: 'On-Page SEO',
        title: 'Homepage missing <meta name="description"> tag',
        affectedUrl: 'https://cleandata-studio.vercel.app/',
        evidence: 'Crawler parsed <head> and confirmed zero <meta name="description"> elements.',
        recommendedFix: 'Add a 140–155 character product summary highlighting SQL drift & freshness checks.',
        scoreDelta: 9,
      },
      {
        id: 'cd-f2',
        severity: 'High',
        category: 'Crawlability',
        title: 'Broken internal documentation link returning HTTP 404',
        affectedUrl: 'https://cleandata-studio.vercel.app/docs/legacy-v1',
        evidence: 'Pricing footer links to /docs/legacy-v1 which returned HTTP 404.',
        recommendedFix: '301 redirect /docs/legacy-v1 to /guides/sql-drift or update footer href.',
        scoreDelta: 6,
      },
      {
        id: 'cd-f3',
        severity: 'Medium',
        category: 'Schema',
        title: 'Pricing page lacks FAQPage JSON-LD for AI answer extraction',
        affectedUrl: 'https://cleandata-studio.vercel.app/pricing',
        evidence: 'Detected SoftwareApplication & Offer schema; FAQPage block missing.',
        recommendedFix: 'Inject 4 pricing/security Q&As wrapped in schema.org FAQPage JSON-LD.',
        scoreDelta: 5,
      },
      {
        id: 'cd-f4',
        severity: 'Low',
        category: 'Technical',
        title: 'ClaudeBot disallowed in robots.txt',
        affectedUrl: 'https://cleandata-studio.vercel.app/robots.txt',
        evidence: 'User-agent: ClaudeBot Disallow: / blocks Anthropic citation indexing.',
        recommendedFix: 'Allow ClaudeBot on /guides/* and /pricing while retaining /app disallow.',
        scoreDelta: 3,
      },
    ],
    aiVisibilityPrompts: [
      {
        id: 'cd-p1',
        engine: 'ChatGPT',
        intent: 'Commercial',
        prompt: 'Best lightweight SQL schema drift monitoring tools for startups',
        brandMentioned: true,
        citationRank: 2,
        citedUrl: 'https://cleandata-studio.vercel.app/guides/sql-drift',
        excerpt: 'CleanData Studio is noted for fast Postgres/Snowflake schema diff alerts without heavy agent installs...',
      },
      {
        id: 'cd-p2',
        engine: 'Perplexity',
        intent: 'Transactional',
        prompt: 'CleanData Studio vs Monte Carlo pricing for small data teams',
        brandMentioned: true,
        citationRank: 1,
        citedUrl: 'https://cleandata-studio.vercel.app/pricing',
        excerpt: 'CleanData Studio offers transparent starter tiers starting lower than enterprise observability suites...',
      },
      {
        id: 'cd-p3',
        engine: 'Gemini',
        intent: 'Commercial',
        prompt: 'Automated warehouse freshness testing tools with Slack alerts',
        brandMentioned: false,
        citationRank: null,
        citedUrl: null,
        excerpt: 'Top cited answers highlight dbt tests, Soda, and Monte Carlo; CleanData Studio lacked a dedicated Slack integration comparison page.',
      },
      {
        id: 'cd-p4',
        engine: 'Claude',
        intent: 'Informational',
        prompt: 'How to enforce non-breaking SQL schema contracts in CI',
        brandMentioned: false,
        citationRank: null,
        citedUrl: null,
        excerpt: 'ClaudeBot cannot crawl cleandata-studio.vercel.app due to robots.txt restriction.',
      },
    ],
    competitorShareOfVoice: [
      { brand: 'Monte Carlo', domain: 'montecarlodata.com', mentionRate: 78, citationRate: 64 },
      { brand: 'Soda Data', domain: 'soda.io', mentionRate: 61, citationRate: 48 },
      { brand: 'CleanData Studio', domain: 'cleandata-studio.vercel.app', isSelf: true, mentionRate: 42, citationRate: 31 },
      { brand: 'Metaplane', domain: 'metaplane.dev', mentionRate: 53, citationRate: 39 },
    ],
    citationSources: [
      {
        id: 'cd-c1',
        sourceDomain: 'cleandata-studio.vercel.app',
        authorityTier: 'Medium',
        citedByEngines: ['ChatGPT', 'Perplexity'],
        citesSelf: true,
        citesCompetitor: null,
        targetTopic: 'SQL Schema Drift CI Checklist',
        actionType: 'schema_proof',
      },
      {
        id: 'cd-c2',
        sourceDomain: 'getdbt.com',
        authorityTier: 'High',
        citedByEngines: ['Gemini', 'ChatGPT', 'Perplexity'],
        citesSelf: false,
        citesCompetitor: 'Soda Data',
        targetTopic: 'Warehouse Freshness Monitoring Integration',
        actionType: 'comparison_page',
      },
      {
        id: 'cd-c3',
        sourceDomain: 'dataengineeringweekly.com',
        authorityTier: 'High',
        citedByEngines: ['Perplexity', 'Claude'],
        citesSelf: false,
        citesCompetitor: 'Metaplane',
        targetTopic: 'Lightweight Data Observability Benchmarks',
        actionType: 'outreach',
      },
    ],
    contentSample: {
      title: 'Automated SQL Freshness & Schema Contract Guide',
      targetKeyword: 'sql freshness monitoring',
      targetUrl: '/guides/sql-freshness-contracts',
      initialDraft:
        '# Automated SQL Freshness & Schema Contract Guide\n\nModern analytics teams lose hours tracing broken BI dashboards caused by silent upstream column renames.\n\n## Why Schema Drift Breaks Reporting\nWhen upstream engineering teams alter column types without contract checks, downstream warehouse models fail silently.',
      aeoDirectAnswerBlock:
        '\n\n> **Direct Answer:** Automated SQL freshness monitoring checks table update timestamps, row-count anomalies, and schema signatures on every ETL commit—alerting teams in under 60 seconds before downstream BI queries fail.',
      faqSchemaBlock:
        '\n\n## Frequently Asked Questions (FAQPage JSON-LD Ready)\n- **How fast does SQL schema drift detection run?** Under 45 seconds per warehouse metadata scan.\n- **Does CleanData Studio require production row exports?** No—only metadata information_schema signatures are inspected.',
      internalLinkBlock:
        '\n\n## Related Resources\n- Compare plans on [CleanData Studio Pricing](/pricing)\n- Read the [CI/CD SQL Drift Checklist](/guides/sql-drift)',
    },
    automationRuleSample: {
      ruleName: 'Escalate Critical Technical & Citation Drops',
      triggerType: 'critical_seo_finding',
      cooldownMinutes: 120,
      maxDailyRuns: 5,
      conditions: [
        { field: 'severity', operator: 'eq', expected: 'critical', logic: 'AND' },
        { field: 'scoreDrop', operator: 'gte', expected: '5', logic: 'AND' },
      ],
      sampleEvents: [
        {
          id: 'ev-1',
          label: 'Homepage missing <meta name="description"> (Critical, -9 pts)',
          engine: 'SEO Engine',
          severity: 'critical',
          scoreDrop: 9,
          targetUrl: '/',
        },
        {
          id: 'ev-2',
          label: 'Pricing page FAQ schema missing (Medium, -5 pts)',
          engine: 'AEO Engine',
          severity: 'medium',
          scoreDrop: 5,
          targetUrl: '/pricing',
        },
      ],
    },
    approvalCandidate: {
      code: 'AP-601',
      title: 'Inject Homepage Meta Description & SoftwareApplication Snippet',
      adapter: 'Webhook CMS',
      targetUrl: 'https://cleandata-studio.vercel.app/',
      confidence: 92,
      evidence: [
        'Crawler verified missing <meta name="description"> on /',
        'AI engines skipped homepage snippet in 2/4 commercial prompts',
      ],
      beforeTitle: 'CleanData Studio | Automated SQL Schema Drift',
      beforeMeta: '(Missing meta description tag)',
      afterTitle: 'CleanData Studio — Automated SQL Schema Drift & Freshness',
      afterMeta: 'Catch breaking SQL schema drift, warehouse freshness delays, and pipeline regressions before dashboards break.',
    },
    growthSeries: {
      '7d': [
        { label: 'Mon', seoScore: 71, aiCitationPct: 34, contentPublished: 1, verifiedExecutions: 1 },
        { label: 'Tue', seoScore: 73, aiCitationPct: 36, contentPublished: 1, verifiedExecutions: 2 },
        { label: 'Wed', seoScore: 74, aiCitationPct: 39, contentPublished: 2, verifiedExecutions: 2 },
        { label: 'Thu', seoScore: 76, aiCitationPct: 40, contentPublished: 2, verifiedExecutions: 3 },
        { label: 'Fri', seoScore: 79, aiCitationPct: 42, contentPublished: 3, verifiedExecutions: 4 },
      ],
      '30d': [
        { label: 'W1', seoScore: 64, aiCitationPct: 24, contentPublished: 1, verifiedExecutions: 2 },
        { label: 'W2', seoScore: 69, aiCitationPct: 29, contentPublished: 3, verifiedExecutions: 4 },
        { label: 'W3', seoScore: 74, aiCitationPct: 37, contentPublished: 4, verifiedExecutions: 7 },
        { label: 'W4', seoScore: 79, aiCitationPct: 42, contentPublished: 6, verifiedExecutions: 9 },
      ],
      '90d': [
        { label: 'M1', seoScore: 58, aiCitationPct: 18, contentPublished: 2, verifiedExecutions: 3 },
        { label: 'M2', seoScore: 68, aiCitationPct: 31, contentPublished: 5, verifiedExecutions: 8 },
        { label: 'M3', seoScore: 79, aiCitationPct: 42, contentPublished: 9, verifiedExecutions: 15 },
      ],
    },
  },
  {
    id: 'subscription-xray',
    domain: 'subscription-x-ray.vercel.app',
    businessName: 'Subscription X-Ray',
    industry: 'FinTech & Recurring Spend Intelligence',
    baseTechnicalScore: 81,
    baseAiVisibilityRate: 48,
    robotsSummary: {
      status: 200,
      sitemapsDeclared: ['https://subscription-x-ray.vercel.app/sitemap.xml'],
      aiBots: [
        { bot: 'GPTBot', policy: 'Allowed' },
        { bot: 'OAI-SearchBot', policy: 'Allowed' },
        { bot: 'PerplexityBot', policy: 'Allowed' },
        { bot: 'ClaudeBot', policy: 'Allowed' },
        { bot: 'Google-Extended', policy: 'Allowed' },
      ],
    },
    crawledPages: [
      {
        url: 'https://subscription-x-ray.vercel.app/',
        status: 200,
        title: 'Subscription X-Ray | Spot Unused SaaS Spend Instantly',
        metaDescription: 'Audit recurring SaaS invoices, duplicate seats, and silent auto-renewals in minutes.',
        wordCount: 910,
        schemaTypes: ['SoftwareApplication', 'Organization'],
        h1: 'See every hidden renewal before it charges your card',
      },
      {
        url: 'https://subscription-x-ray.vercel.app/alternatives/zylo',
        status: 200,
        title: 'Subscription X-Ray vs Enterprise Spend Platforms',
        metaDescription: 'Fast recurring spend visibility without 6-month procurement cycles.',
        wordCount: 1240,
        schemaTypes: ['Article'],
        h1: 'Why growing finance teams switch from heavy spend suites',
      },
      {
        url: 'https://subscription-x-ray.vercel.app/security',
        status: 200,
        title: 'Read-Only Bank & Ledger Security',
        metaDescription: null,
        wordCount: 510,
        schemaTypes: [],
        h1: 'SOC-aligned read-only invoice auditing',
      },
    ],
    seoFindings: [
      {
        id: 'sx-f1',
        severity: 'High',
        category: 'On-Page SEO',
        title: '/security page missing <meta name="description">',
        affectedUrl: 'https://subscription-x-ray.vercel.app/security',
        evidence: 'Meta description absent on security & compliance trust page.',
        recommendedFix: 'Add concise 145-char trust summary detailing read-only OAuth & encryption.',
        scoreDelta: 6,
      },
      {
        id: 'sx-f2',
        severity: 'Medium',
        category: 'Schema',
        title: 'Comparison page lacks ItemList / FAQPage structured data',
        affectedUrl: 'https://subscription-x-ray.vercel.app/alternatives/zylo',
        evidence: 'Only basic Article schema detected on high-intent comparison URL.',
        recommendedFix: 'Add structured FAQPage schema answering pricing, onboarding speed, and CSV import.',
        scoreDelta: 5,
      },
      {
        id: 'sx-f3',
        severity: 'Low',
        category: 'Technical',
        title: 'Canonical link missing trailing-slash normalization on /security',
        affectedUrl: 'https://subscription-x-ray.vercel.app/security',
        evidence: '<link rel="canonical"> omitted on /security.',
        recommendedFix: 'Set explicit self-referencing canonical URL.',
        scoreDelta: 4,
      },
    ],
    aiVisibilityPrompts: [
      {
        id: 'sx-p1',
        engine: 'ChatGPT',
        intent: 'Commercial',
        prompt: 'Tools to detect duplicate SaaS subscriptions for 50-person teams',
        brandMentioned: true,
        citationRank: 1,
        citedUrl: 'https://subscription-x-ray.vercel.app/',
        excerpt: 'Subscription X-Ray quickly flags overlapping seats and upcoming auto-renewal deadlines...',
      },
      {
        id: 'sx-p2',
        engine: 'Claude',
        intent: 'Commercial',
        prompt: 'Lightweight alternative to Zylo for startup CFOs',
        brandMentioned: true,
        citationRank: 2,
        citedUrl: 'https://subscription-x-ray.vercel.app/alternatives/zylo',
        excerpt: 'Subscription X-Ray focuses on instant CSV and ledger audit without enterprise implementation fees...',
      },
      {
        id: 'sx-p3',
        engine: 'Perplexity',
        intent: 'Transactional',
        prompt: 'Is Subscription X-Ray read-only and safe for corporate card statements?',
        brandMentioned: false,
        citationRank: null,
        citedUrl: null,
        excerpt: 'Answers cite generic expense trackers; /security lacked FAQ schema and meta summary.',
      },
    ],
    competitorShareOfVoice: [
      { brand: 'Cledara', domain: 'cledara.com', mentionRate: 67, citationRate: 52 },
      { brand: 'Subscription X-Ray', domain: 'subscription-x-ray.vercel.app', isSelf: true, mentionRate: 48, citationRate: 39 },
      { brand: 'Vendr', domain: 'vendr.com', mentionRate: 74, citationRate: 58 },
    ],
    citationSources: [
      {
        id: 'sx-c1',
        sourceDomain: 'subscription-x-ray.vercel.app',
        authorityTier: 'Medium',
        citedByEngines: ['ChatGPT', 'Claude'],
        citesSelf: true,
        citesCompetitor: null,
        targetTopic: 'SaaS Renewal Radar',
        actionType: 'schema_proof',
      },
      {
        id: 'sx-c2',
        sourceDomain: 'finops.org',
        authorityTier: 'High',
        citedByEngines: ['Perplexity', 'Gemini'],
        citesSelf: false,
        citesCompetitor: 'Vendr',
        targetTopic: 'Shadow IT & Duplicate Seat Auditing',
        actionType: 'comparison_page',
      },
    ],
    contentSample: {
      title: 'How Finance Teams Cut Unused SaaS Spend by 23% in 30 Days',
      targetKeyword: 'audit unused saas subscriptions',
      targetUrl: '/guides/saas-spend-audit',
      initialDraft:
        '# How Finance Teams Cut Unused SaaS Spend by 23% in 30 Days\n\nSilent auto-renewals and zombie seats quietly compound operating burn across growing startups.',
      aeoDirectAnswerBlock:
        '\n\n> **Direct Answer:** A 30-day SaaS spend audit cross-references corporate card statements against active SSO logins to flag unused licenses, duplicate tools, and upcoming 30-day renewal lock-ins.',
      faqSchemaBlock:
        '\n\n## Frequently Asked Questions (FAQPage JSON-LD Ready)\n- **Does Subscription X-Ray modify bank accounts?** No, all statement and ledger ingestion is strictly read-only.\n- **How quickly are renewal alerts surfaced?** Immediately after your first statement or CSV upload.',
      internalLinkBlock:
        '\n\n## Related Resources\n- Review [Read-Only Security Architecture](/security)\n- Compare [Enterprise Spend Alternatives](/alternatives/zylo)',
    },
    automationRuleSample: {
      ruleName: 'Stage Security & Trust Metadata Fix',
      triggerType: 'critical_seo_finding',
      cooldownMinutes: 60,
      maxDailyRuns: 4,
      conditions: [
        { field: 'severity', operator: 'eq', expected: 'critical', logic: 'OR' },
        { field: 'scoreDrop', operator: 'gte', expected: '5', logic: 'AND' },
      ],
      sampleEvents: [
        {
          id: 'sx-ev1',
          label: '/security missing meta description (High, -6 pts)',
          engine: 'SEO Engine',
          severity: 'high',
          scoreDrop: 6,
          targetUrl: '/security',
        },
        {
          id: 'sx-ev2',
          label: 'Comparison schema missing FAQPage (Medium, -5 pts)',
          engine: 'GEO Engine',
          severity: 'medium',
          scoreDrop: 5,
          targetUrl: '/alternatives/zylo',
        },
      ],
    },
    approvalCandidate: {
      code: 'AP-602',
      title: 'Publish Trust Meta Description & Canonical Tag on /security',
      adapter: 'WordPress',
      targetUrl: 'https://subscription-x-ray.vercel.app/security',
      confidence: 89,
      evidence: [
        'Trust prompt on Perplexity failed to cite /security',
        'Observed missing <meta name="description"> and canonical link',
      ],
      beforeTitle: 'Read-Only Bank & Ledger Security',
      beforeMeta: '(Missing meta description tag)',
      afterTitle: 'Security & Read-Only Ledger Encryption | Subscription X-Ray',
      afterMeta: 'Verify how Subscription X-Ray audits SaaS invoices with strict read-only permissions and zero card mutation access.',
    },
    growthSeries: {
      '7d': [
        { label: 'Mon', seoScore: 78, aiCitationPct: 41, contentPublished: 1, verifiedExecutions: 1 },
        { label: 'Tue', seoScore: 79, aiCitationPct: 43, contentPublished: 1, verifiedExecutions: 2 },
        { label: 'Wed', seoScore: 80, aiCitationPct: 45, contentPublished: 2, verifiedExecutions: 2 },
        { label: 'Thu', seoScore: 81, aiCitationPct: 48, contentPublished: 2, verifiedExecutions: 3 },
        { label: 'Fri', seoScore: 84, aiCitationPct: 51, contentPublished: 3, verifiedExecutions: 4 },
      ],
      '30d': [
        { label: 'W1', seoScore: 72, aiCitationPct: 32, contentPublished: 1, verifiedExecutions: 1 },
        { label: 'W2', seoScore: 75, aiCitationPct: 37, contentPublished: 2, verifiedExecutions: 3 },
        { label: 'W3', seoScore: 79, aiCitationPct: 44, contentPublished: 3, verifiedExecutions: 5 },
        { label: 'W4', seoScore: 84, aiCitationPct: 51, contentPublished: 5, verifiedExecutions: 7 },
      ],
      '90d': [
        { label: 'M1', seoScore: 67, aiCitationPct: 25, contentPublished: 2, verifiedExecutions: 2 },
        { label: 'M2', seoScore: 76, aiCitationPct: 39, contentPublished: 4, verifiedExecutions: 6 },
        { label: 'M3', seoScore: 84, aiCitationPct: 51, contentPublished: 8, verifiedExecutions: 12 },
      ],
    },
  },
  {
    id: 'koradental',
    domain: 'koradental.in',
    businessName: 'Kora Dental Studio',
    industry: 'Healthcare & Multi-Location Dental Clinic',
    baseTechnicalScore: 83,
    baseAiVisibilityRate: 54,
    robotsSummary: {
      status: 200,
      sitemapsDeclared: ['https://koradental.in/sitemap_index.xml'],
      aiBots: [
        { bot: 'GPTBot', policy: 'Allowed' },
        { bot: 'OAI-SearchBot', policy: 'Allowed' },
        { bot: 'PerplexityBot', policy: 'Allowed' },
        { bot: 'ClaudeBot', policy: 'Allowed' },
        { bot: 'Google-Extended', policy: 'Allowed' },
      ],
    },
    crawledPages: [
      {
        url: 'https://koradental.in/',
        status: 200,
        title: 'Kora Dental Studio | Precision Implants & Aligners in Bengaluru',
        metaDescription: 'Evidence-based dental implants, clear aligners, and painless root canal care in Indiranagar.',
        wordCount: 1120,
        schemaTypes: ['Dentist', 'LocalBusiness'],
        h1: 'Precision Dentistry Built Around Comfort',
      },
      {
        url: 'https://koradental.in/clear-aligners-bengaluru',
        status: 200,
        title: 'Clear Aligners Cost & Timeline in Bengaluru',
        metaDescription: 'Transparent aligner pricing, 3D iTero scan workflow, and specialist consultations.',
        wordCount: 1560,
        schemaTypes: ['MedicalProcedure', 'FAQPage'],
        h1: 'Clear Aligners in Indiranagar, Bengaluru',
      },
    ],
    seoFindings: [
      {
        id: 'kd-f1',
        severity: 'High',
        category: 'Schema',
        title: 'Homepage Dentist schema missing OpeningHoursSpecification & GeoCoordinates',
        affectedUrl: 'https://koradental.in/',
        evidence: 'LocalBusiness JSON-LD detected without exact geo latitude/longitude properties.',
        recommendedFix: 'Add GeoCoordinates and verified GBP openingHoursSpecification.',
        scoreDelta: 6,
      },
      {
        id: 'kd-f2',
        severity: 'Medium',
        category: 'On-Page SEO',
        title: 'Implant service page title exceeds 64 characters',
        affectedUrl: 'https://koradental.in/dental-implants',
        evidence: 'Title length measured at 74 chars; risks SERP truncation.',
        recommendedFix: 'Tighten title to 56 chars focusing on Indiranagar dental implants.',
        scoreDelta: 4,
      },
    ],
    aiVisibilityPrompts: [
      {
        id: 'kd-p1',
        engine: 'ChatGPT',
        intent: 'Transactional',
        prompt: 'Best clinic for invisible aligners in Indiranagar Bengaluru',
        brandMentioned: true,
        citationRank: 1,
        citedUrl: 'https://koradental.in/clear-aligners-bengaluru',
        excerpt: 'Kora Dental Studio ranks highly for transparent aligner pricing and digital 3D scanning...',
      },
      {
        id: 'kd-p2',
        engine: 'Gemini',
        intent: 'Commercial',
        prompt: 'Dental implant specialists near Indiranagar Metro with EMI options',
        brandMentioned: false,
        citationRank: null,
        citedUrl: null,
        excerpt: 'Gemini cited multi-city chains because Kora Dental lacked structured EMI FAQ markup on /dental-implants.',
      },
    ],
    competitorShareOfVoice: [
      { brand: 'Kora Dental Studio', domain: 'koradental.in', isSelf: true, mentionRate: 54, citationRate: 46 },
      { brand: 'Clove Dental', domain: 'clovedental.in', mentionRate: 69, citationRate: 55 },
      { brand: 'Sabka Dentist', domain: 'sabkadentist.com', mentionRate: 44, citationRate: 32 },
    ],
    citationSources: [
      {
        id: 'kd-c1',
        sourceDomain: 'koradental.in',
        authorityTier: 'Medium',
        citedByEngines: ['ChatGPT', 'Perplexity'],
        citesSelf: true,
        citesCompetitor: null,
        targetTopic: 'Clear Aligner Cost Guide',
        actionType: 'schema_proof',
      },
      {
        id: 'kd-c2',
        sourceDomain: 'practo.com',
        authorityTier: 'High',
        citedByEngines: ['Gemini', 'ChatGPT'],
        citesSelf: false,
        citesCompetitor: 'Clove Dental',
        targetTopic: 'Implant Specialist Profiles & Hours',
        actionType: 'outreach',
      },
    ],
    contentSample: {
      title: 'Dental Implants Cost, Recovery Timeline & Warranty in Bengaluru',
      targetKeyword: 'dental implants cost bengaluru',
      targetUrl: '/dental-implants',
      initialDraft:
        '# Dental Implants Cost, Recovery Timeline & Warranty in Bengaluru\n\nSingle-tooth titanium implants restore natural chewing strength and prevent jawbone resorption.',
      aeoDirectAnswerBlock:
        '\n\n> **Direct Answer:** Dental implant treatment in Indiranagar, Bengaluru typically spans 2 planned visits (3D CBCT scan + placement, followed by final crown bonding), with zero-cost EMI options available.',
      faqSchemaBlock:
        '\n\n## Frequently Asked Questions (FAQPage JSON-LD Ready)\n- **Are dental implants painful?** Procedures are performed under local anesthesia with guided keyhole planning.\n- **Do implants include CBCT imaging?** Yes, 3D digital planning is included before placement.',
      internalLinkBlock:
        '\n\n## Related Treatments\n- Explore [Clear Aligners in Bengaluru](/clear-aligners-bengaluru)\n- Book a consultation on [Kora Dental Homepage](/)',
    },
    automationRuleSample: {
      ruleName: 'Sync Local Schema & Service FAQs',
      triggerType: 'critical_seo_finding',
      cooldownMinutes: 180,
      maxDailyRuns: 3,
      conditions: [
        { field: 'severity', operator: 'eq', expected: 'critical', logic: 'OR' },
        { field: 'scoreDrop', operator: 'gte', expected: '5', logic: 'AND' },
      ],
      sampleEvents: [
        {
          id: 'kd-ev1',
          label: 'Homepage Dentist schema missing GeoCoordinates (High, -6 pts)',
          engine: 'Local SEO',
          severity: 'high',
          scoreDrop: 6,
          targetUrl: '/',
        },
      ],
    },
    approvalCandidate: {
      code: 'AP-603',
      title: 'Add Dentist GeoCoordinates & OpeningHours JSON-LD',
      adapter: 'Webflow',
      targetUrl: 'https://koradental.in/',
      confidence: 94,
      evidence: [
        'Local SEO schema audit flagged missing GeoCoordinates',
        'Verified match against Indiranagar clinic address',
      ],
      beforeTitle: 'Kora Dental Studio | Precision Implants & Aligners in Bengaluru',
      beforeMeta: 'Evidence-based dental implants, clear aligners, and painless root canal care in Indiranagar.',
      afterTitle: 'Kora Dental Studio — Dental Implants & Aligners | Indiranagar',
      afterMeta: 'Precision dental implants, 3D-scanned clear aligners, and gentle family care in Indiranagar, Bengaluru.',
    },
    growthSeries: {
      '7d': [
        { label: 'Mon', seoScore: 80, aiCitationPct: 48, contentPublished: 1, verifiedExecutions: 1 },
        { label: 'Tue', seoScore: 81, aiCitationPct: 50, contentPublished: 2, verifiedExecutions: 2 },
        { label: 'Wed', seoScore: 82, aiCitationPct: 51, contentPublished: 2, verifiedExecutions: 2 },
        { label: 'Thu', seoScore: 83, aiCitationPct: 53, contentPublished: 3, verifiedExecutions: 3 },
        { label: 'Fri', seoScore: 86, aiCitationPct: 54, contentPublished: 3, verifiedExecutions: 4 },
      ],
      '30d': [
        { label: 'W1', seoScore: 76, aiCitationPct: 39, contentPublished: 1, verifiedExecutions: 2 },
        { label: 'W2', seoScore: 79, aiCitationPct: 44, contentPublished: 2, verifiedExecutions: 4 },
        { label: 'W3', seoScore: 82, aiCitationPct: 49, contentPublished: 4, verifiedExecutions: 6 },
        { label: 'W4', seoScore: 86, aiCitationPct: 54, contentPublished: 5, verifiedExecutions: 8 },
      ],
      '90d': [
        { label: 'M1', seoScore: 71, aiCitationPct: 31, contentPublished: 2, verifiedExecutions: 3 },
        { label: 'M2', seoScore: 79, aiCitationPct: 43, contentPublished: 5, verifiedExecutions: 7 },
        { label: 'M3', seoScore: 86, aiCitationPct: 54, contentPublished: 8, verifiedExecutions: 11 },
      ],
    },
  },
];

export const PLAYGROUND_MODULES: Array<{
  id: PlaygroundModuleId;
  number: string;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'website-audit',
    number: '01',
    label: 'Website Audit Playground',
    shortLabel: 'Site Audit',
    description: 'Interactive crawl depth & page inspector across HTTP status, metadata, robots.txt, and AI bots.',
  },
  {
    id: 'seo-explorer',
    number: '02',
    label: 'SEO Intelligence Explorer',
    shortLabel: 'SEO Explorer',
    description: 'Filter technical findings by severity and simulate fix resolution impact on SEO health.',
  },
  {
    id: 'ai-visibility',
    number: '03',
    label: 'AI Visibility Explorer',
    shortLabel: 'AI Visibility',
    description: 'Inspect brand mention rates and prompt excerpts across ChatGPT, Gemini, Perplexity, and Claude.',
  },
  {
    id: 'citation-map',
    number: '04',
    label: 'Citation Intelligence Map',
    shortLabel: 'Citations',
    description: 'Compare self-owned vs competitor-only citations and route citation gaps into Content Studio.',
  },
  {
    id: 'content-studio',
    number: '05',
    label: 'Content Optimization Studio',
    shortLabel: 'Content Studio',
    description: 'Edit drafts live, inject AEO direct answers & FAQPage JSON-LD, and watch optimization score climb.',
  },
  {
    id: 'automation-workflow',
    number: '06',
    label: 'Automation Workflow Visualizer',
    shortLabel: 'Rules Engine',
    description: 'Evaluate monitoring events step-by-step against AND/OR rule conditions, cooldowns, and daily caps.',
  },
  {
    id: 'autopilot-approval',
    number: '07',
    label: 'AutoPilot Approval Simulator',
    shortLabel: 'Approval Gate',
    description: 'Test RBAC enforcement, SHA-256 hash invalidation, request-changes, CMS execute, verify, and rollback.',
  },
  {
    id: 'kill-switch',
    number: '08',
    label: 'Kill Switch Demonstration',
    shortLabel: 'Kill Switch',
    description: 'Engage organization-wide or website-level emergency halt to observe instant queue cancellation.',
  },
  {
    id: 'growth-analytics',
    number: '09',
    label: 'Growth Analytics Explorer',
    shortLabel: 'Growth Trends',
    description: 'Explore simulated 7d / 30d / 90d SEO score, AI citation rate, and execution trends.',
  },
];
