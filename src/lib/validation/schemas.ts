import { z } from 'zod';
import { BRAND } from '@/src/config/brand';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  'metadata.google.internal',
  '169.254.169.254',
]);

const PRIVATE_IP_REGEX =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})$/;

export function normalizeAndValidateDomain(raw: string): { ok: true; domain: string } | { ok: false; error: string } {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');

  if (!cleaned || cleaned.length < 3 || cleaned.length > 253) {
    return { ok: false, error: 'Domain must be between 3 and 253 characters.' };
  }

  if (BLOCKED_HOSTNAMES.has(cleaned) || PRIVATE_IP_REGEX.test(cleaned) || cleaned.endsWith('.local') || cleaned.endsWith('.internal')) {
    return { ok: false, error: 'Localhost, private IP ranges, and internal hostnames are not allowed.' };
  }

  const domainRegex = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/;
  if (!domainRegex.test(cleaned)) {
    return { ok: false, error: 'Enter a valid public domain name (e.g. koradental.in).' };
  }

  return { ok: true, domain: cleaned };
}

export const domainSchema = z
  .string()
  .trim()
  .min(3, 'Enter a valid website domain.')
  .max(253)
  .transform((val, ctx) => {
    const res = normalizeAndValidateDomain(val);
    if (!res.ok) {
      ctx.addIssue({ code: 'custom', message: res.error });
      return z.NEVER;
    }
    return res.domain;
  });

export const onboardingPayloadSchema = z.object({
  organizationName: z.string().trim().min(2, 'Organization name must be at least 2 characters.').max(120),
  domain: domainSchema,
  businessName: z.string().trim().min(2, 'Business name is required.').max(120),
  industry: z.string().trim().min(2).max(80),
  regionLabel: z.string().trim().min(2).max(120),
  competitors: z.array(domainSchema).max(5).optional().default([]),
  initialPrompt: z.string().trim().max(300).optional(),
});

export type OnboardingPayload = z.infer<typeof onboardingPayloadSchema>;

export const authCredentialsSchema = z.object({
  email: z.string().trim().email('Please enter a valid work email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  fullName: z.string().trim().min(2).max(100).optional(),
});

export const startCrawlSchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  maxPages: z.coerce.number().int().min(1).max(100).optional().default(25),
  maxDepth: z.coerce.number().int().min(1).max(5).optional().default(3),
  concurrency: z.coerce.number().int().min(1).max(4).optional().default(3),
  timeoutMs: z.coerce.number().int().min(2000).max(15000).optional().default(8000),
  userAgent: z
    .string()
    .trim()
    .min(3)
    .max(180)
    .optional()
    .default(BRAND.crawlerUserAgent),
  respectRobotsTxt: z.boolean().optional().default(true),
  checkExternalLinks: z.boolean().optional().default(true),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
  search: z.string().trim().max(200).optional().default(''),
});

export const findingsFilterSchema = paginationQuerySchema.extend({
  websiteId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  severity: z.enum(['All', 'Critical', 'High', 'Medium', 'Low']).optional().default('All'),
  category: z
    .enum(['All', 'content', 'indexability', 'links', 'images', 'technical', 'performance', 'robots_sitemap'])
    .optional()
    .default('All'),
  status: z.enum(['All', 'open', 'queued', 'resolved', 'dismissed']).optional().default('All'),
});

export const analyzeJobSchema = z.object({
  jobId: z.string().uuid('Valid jobId is required.'),
});

export const updateFindingStatusSchema = z.object({
  findingId: z.string().uuid('Valid findingId is required.'),
  status: z.enum(['open', 'queued', 'resolved', 'dismissed']),
});

export const updateRecommendationStatusSchema = z.object({
  status: z.enum(['pending', 'approved', 'dismissed', 'completed']).optional(),
  action: z.enum(['approve', 'reject', 'assign', 'mark_manual_done', 'verify_via_crawl']).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  rejectedReason: z.string().trim().max(500).optional(),
});

export const websiteCrawlConfigSchema = z.object({
  maxPages: z.coerce.number().int().min(1).max(100).optional().default(25),
  maxDepth: z.coerce.number().int().min(1).max(5).optional().default(3),
  crawlFrequency: z.enum(['manual', 'daily', 'weekly']).optional().default('manual'),
  respectRobotsTxt: z.boolean().optional().default(true),
  checkExternalLinks: z.boolean().optional().default(true),
});

export const createWebsiteSchema = z.object({
  organizationId: z.string().uuid('Valid organizationId is required.'),
  domain: domainSchema,
  businessName: z.string().trim().min(2, 'Business name is required.').max(120),
  industry: z.string().trim().min(2).max(80).optional().default('General'),
  regionLabel: z.string().trim().min(2).max(120).optional().default('Global'),
  crawlConfig: websiteCrawlConfigSchema.optional(),
});

export const updateWebsiteSchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  businessName: z.string().trim().min(2).max(120).optional(),
  industry: z.string().trim().min(2).max(80).optional(),
  regionLabel: z.string().trim().min(2).max(120).optional(),
  crawlConfig: websiteCrawlConfigSchema.optional(),
  regenerateToken: z.boolean().optional(),
});

export const verifyWebsiteSchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  method: z.enum(['dns_txt', 'html_meta', 'html_file']),
});

export const cancelCrawlSchema = z.object({
  jobId: z.string().uuid('Valid jobId is required.'),
  action: z.literal('cancel'),
});

// ============================================================================
// PHASE 3: AI SEARCH INTELLIGENCE VALIDATION SCHEMAS
// ============================================================================

export const createPromptGroupSchema = z.object({
  websiteId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(250).optional().default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#4888ff'),
});

export const createTrackedPromptSchema = z.object({
  websiteId: z.string().uuid(),
  promptText: z.string().trim().min(5, 'Prompt must be at least 5 characters.').max(400),
  topic: z.string().trim().min(2).max(80).optional().default('General'),
  intent: z
    .enum(['Commercial', 'Transactional', 'Local', 'Informational', 'Comparison'])
    .optional()
    .default('Commercial'),
  country: z.string().trim().min(2).max(10).optional().default('IN'),
  language: z.string().trim().min(2).max(16).optional().default('en'),
  targetBrand: z.string().trim().max(120).optional(),
  groupId: z.string().uuid().nullable().optional(),
  competitors: z.array(domainSchema).max(6).optional().default([]),
});

export const updateTrackedPromptSchema = z.object({
  promptId: z.string().uuid(),
  isActive: z.boolean().optional(),
  topic: z.string().trim().min(2).max(80).optional(),
  groupId: z.string().uuid().nullable().optional(),
});

export const startVisibilityRunSchema = z.object({
  websiteId: z.string().uuid(),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
  modelId: z.string().trim().min(3).max(80).optional(),
  enableGrounding: z.boolean().optional().default(true),
  country: z.string().trim().min(2).max(10).optional().default('IN'),
  language: z.string().trim().min(2).max(16).optional().default('en'),
  promptIds: z.array(z.string().uuid()).max(25).optional(),
});

export const websiteAiActionSchema = z.object({
  websiteId: z.string().uuid(),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const contentGenerateSchema = z.object({
  websiteId: z.string().uuid(),
  topic: z.string().trim().min(3, 'Enter a content topic.').max(250),
  format: z.enum([
    'FAQPage Schema',
    'AEO Direct Answer',
    'SEO Page Brief',
    'SEO Article',
    'Landing Page Copy',
    'Landing Page Optimization',
    'Product Description',
    'FAQ Block',
    'Meta Tags',
    'Content Refresh',
  ]),
  targetUrl: z.string().trim().min(1).max(300),
  targetKeyword: z.string().trim().max(120).optional(),
  searchIntent: z
    .enum(['Informational', 'Commercial', 'Transactional', 'Local', 'Navigational'])
    .optional()
    .default('Informational'),
  instructions: z.string().trim().max(1500).optional(),
  existingContent: z.string().trim().max(6000).optional(),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const contentUpdateSchema = z.object({
  action: z.enum(['update', 'duplicate', 'restore']).optional().default('update'),
  title: z.string().trim().min(2).max(160).optional(),
  body: z.string().min(1).max(25000).optional(),
  targetUrl: z.string().trim().min(1).max(300).optional(),
  status: z.enum(['draft', 'approved', 'archived']).optional(),
  changeNote: z.string().trim().max(250).optional(),
  restoreVersionNumber: z.coerce.number().int().min(1).optional(),
});

export const knowledgeExtractSchema = z.object({
  websiteId: z.string().uuid(),
  useAiEnrichment: z.boolean().optional().default(true),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const knowledgeReviewSchema = z.object({
  targetType: z.enum(['entity', 'fact']),
  verificationStatus: z.enum(['verified', 'pending_review', 'corrected', 'rejected']),
  correctedValue: z.string().trim().min(1).max(500).optional(),
});

export const createUserKnowledgeFactSchema = z.object({
  websiteId: z.string().uuid(),
  entityType: z
    .enum([
      'business',
      'product_service',
      'location',
      'contact',
      'terminology',
      'service_area',
      'faq',
      'other_entity',
    ])
    .optional()
    .default('other_entity'),
  entityName: z.string().trim().min(2).max(120),
  factKey: z.string().trim().min(2).max(80),
  factValue: z.string().trim().min(1).max(500),
  sourceUrl: z.string().trim().max(400).optional(),
});

// ============================================================================
// PHASE 4: SEO STRATEGY PLANNER, LANDING PAGE INTELLIGENCE & CHECKPOINTS
// ============================================================================

export const strategyAnalyzeSchema = z.object({
  websiteId: z.string().uuid(),
  useAiSuggestions: z.boolean().optional().default(true),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const upsertPageMapSchema = z
  .object({
    websiteId: z.string().uuid(),
    pageMapId: z.string().uuid().optional(),
    pageUrl: z.string().trim().min(1).max(500),
    proposedNewUrl: z.string().trim().max(500).optional(),
    redirectPlan: z.string().trim().max(500).optional(),
    pageType: z
      .enum([
        'home',
        'service',
        'product',
        'pillar',
        'cluster_industry',
        'cluster_location',
        'cluster_use_case',
        'comparison',
        'calculator',
        'case_study',
        'article',
        'hub',
        'landing',
        'other',
      ])
      .optional(),
    primaryQuery: z.string().trim().max(200).nullable().optional(),
    supportingQueries: z.array(z.string().trim().min(1).max(200)).max(12).optional(),
    searchIntent: z
      .enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None'])
      .optional(),
    firstChange: z.string().trim().max(300).optional(),
    status: z.enum(['Proposed', 'Shipped', 'Waiting', 'Hold', 'Done']).optional(),
    internalLinkTargets: z.array(z.string().trim().max(400)).max(15).optional(),
    commodityEvidence: z.array(z.string().trim().max(300)).max(10).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) => {
      if (data.proposedNewUrl && data.proposedNewUrl.trim() !== '' && data.proposedNewUrl.trim() !== data.pageUrl.trim()) {
        return Boolean(data.redirectPlan && data.redirectPlan.trim().length >= 5);
      }
      return true;
    },
    {
      message: 'A 301 redirect plan is required whenever changing an existing working URL.',
      path: ['redirectPlan'],
    }
  );

export const keywordResearchCreateSchema = z.object({
  websiteId: z.string().uuid(),
  keyword: z.string().trim().min(2).max(200),
  searchIntent: z
    .enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational'])
    .optional()
    .default('Commercial'),
  monthlyVolume: z.coerce.number().int().min(0).max(50_000_000).nullable().optional(),
  keywordDifficulty: z.coerce.number().int().min(0).max(100).nullable().optional(),
  cpcUsd: z.coerce.number().min(0).max(10_000).nullable().optional(),
  researchSource: z.string().trim().min(2).max(120),
  countryDatabase: z.string().trim().min(2).max(16).optional().default('US'),
  retrievedAt: z.string().datetime().optional(),
  isStale: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
});

export const createContentPlanSchema = z.object({
  websiteId: z.string().uuid(),
  planKind: z.enum(['new_page', 'cluster_page', 'content_queue']).optional().default('new_page'),
  pageName: z.string().trim().min(2).max(160),
  targetUrl: z.string().trim().min(1).max(400),
  pillarUrl: z.string().trim().max(400).optional(),
  clusterType: z
    .enum(['service', 'industry', 'use_case', 'location', 'comparison', 'calculator', 'case_study', 'how_to', 'other'])
    .optional()
    .default('service'),
  primaryQuery: z.string().trim().max(200).nullable().optional(),
  supportingQueries: z.array(z.string().trim().min(1).max(200)).max(10).optional().default([]),
  searchIntent: z
    .enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None'])
    .optional()
    .default('Commercial'),
  monthlyVolume: z.coerce.number().int().min(0).nullable().optional(),
  keywordDifficulty: z.coerce.number().int().min(0).max(100).nullable().optional(),
  cpcUsd: z.coerce.number().min(0).nullable().optional(),
  subQuestions: z.array(z.string().trim().min(3).max(240)).max(12).optional().default([]),
  firstPartyProofNeeded: z.array(z.string().trim().min(2).max(240)).max(8).optional().default([]),
  firstPartyEvidenceSupplied: z.array(z.string().trim().min(3).max(300)).max(8).optional().default([]),
  serpLiveCheckNotes: z.string().trim().max(600).optional().default(''),
  shipsOnlyIf: z.string().trim().max(300).optional().default(''),
  mustNotTarget: z.array(z.string().trim().max(200)).max(8).optional().default([]),
  internalLinksToAdd: z.array(z.string().trim().max(300)).max(10).optional().default([]),
});

export const updateContentPlanSchema = z.object({
  planId: z.string().uuid(),
  status: z
    .enum(['Proposed', 'Waiting for Data', 'Blocked', 'Draft', 'Ready for Approval', 'Approved', 'Shipped', 'Hold'])
    .optional(),
  firstPartyEvidenceSupplied: z.array(z.string().trim().min(3).max(300)).max(8).optional(),
  serpLiveCheckNotes: z.string().trim().max(600).optional(),
  primaryQuery: z.string().trim().max(200).nullable().optional(),
});

export const landingAuditRequestSchema = z.object({
  websiteId: z.string().uuid(),
  pageUrl: z.string().trim().min(1).max(500),
  audience: z.string().trim().max(300).optional().default(''),
  offer: z.string().trim().max(300).optional().default(''),
  conversionGoal: z
    .enum(['trial', 'demo', 'buy', 'waitlist', 'download', 'consultation'])
    .optional()
    .default('demo'),
  trafficSource: z.enum(['ads', 'search', 'social', 'email', 'direct']).optional().default('search'),
  brandVoice: z.enum(['professional', 'casual']).optional().default('professional'),
  fetchLiveIfMissing: z.boolean().optional().default(true),
  useAiEnrichment: z.boolean().optional().default(true),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const landingOptimizeRequestSchema = z.object({
  websiteId: z.string().uuid(),
  auditId: z.string().uuid().optional(),
  pageUrl: z.string().trim().min(1).max(500),
  audience: z.string().trim().min(2).max(300),
  offer: z.string().trim().min(2).max(300),
  conversionGoal: z
    .enum(['trial', 'demo', 'buy', 'waitlist', 'download', 'consultation'])
    .optional()
    .default('demo'),
  trafficSource: z.enum(['ads', 'search', 'social', 'email', 'direct']).optional().default('search'),
  brandVoice: z.enum(['professional', 'casual']).optional().default('professional'),
  originalCopy: z.string().trim().max(8000).optional().default(''),
  instructions: z.string().trim().max(1500).optional().default(''),
  provider: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
});

export const updateLandingRecSchema = z.object({
  recommendationId: z.string().uuid(),
  status: z.enum(['open', 'drafted', 'approved', 'dismissed']),
});

export const createSeoCheckpointSchema = z
  .object({
    websiteId: z.string().uuid(),
    pageMapId: z.string().uuid().optional(),
    draftId: z.string().uuid().optional(),
    affectedUrl: z.string().trim().min(1).max(500),
    changeType: z.enum([
      'title_meta',
      'copy_section',
      'internal_link',
      'new_page',
      'landing_optimization',
      'redirect',
      'schema',
    ]),
    originalValue: z.string().trim().min(1).max(6000),
    proposedValue: z.string().trim().min(1).max(6000),
    reason: z.string().trim().min(5).max(800),
    evidence: z.array(z.string().trim().min(2).max(400)).min(1).max(10),
    expectedOutcome: z.string().trim().min(5).max(600),
    redirectPlan: z.string().trim().max(500).optional(),
    measurementMetric: z.string().trim().min(4).max(300),
    rollbackCondition: z.string().trim().min(5).max(500),
    baselineClicks14d: z.coerce.number().int().min(0).optional(),
    baselineImpressions14d: z.coerce.number().int().min(0).optional(),
    baselineAvgPosition: z.coerce.number().min(0).max(200).optional(),
    stageInAutopilot: z.boolean().optional().default(true),
  })
  .refine(
    (d) => {
      if (d.changeType === 'redirect') {
        return Boolean(d.redirectPlan && d.redirectPlan.trim().length >= 5);
      }
      return true;
    },
    {
      message: 'Redirect plan is required when proposing a URL change or redirect.',
      path: ['redirectPlan'],
    }
  );

export const updateSeoCheckpointSchema = z.object({
  action: z.enum(['approve', 'reject', 'mark_deployed', 'evaluate_14d', 'evaluate_30d', 'rollback']),
  measuredClicks: z.coerce.number().int().min(0).optional(),
  measuredImpressions: z.coerce.number().int().min(0).optional(),
  measuredAvgPosition: z.coerce.number().min(0).max(200).optional(),
  indexed: z.boolean().optional(),
  googleUpdateDetected: z.boolean().optional().default(false),
  note: z.string().trim().max(600).optional(),
});

// ============================================================================
// PHASE 4: AUTONOMOUS AUTOPILOT ENGINE & INTEGRATIONS SCHEMAS
// ============================================================================

export const autopilotActionTypeEnum = z.enum([
  'seo_metadata',
  'title_description',
  'canonical_change',
  'robots_directive',
  'json_ld_schema',
  'faq_content_update',
  'internal_linking',
  'cms_content_update',
  'landing_page_copy',
]);

export const autopilotPlanRequestSchema = z.object({
  websiteId: z.string().uuid(),
  maxActions: z.coerce.number().int().min(1).max(25).optional().default(12),
  includeSources: z
    .array(z.enum(['seo_findings', 'recommendations', 'seo_page_maps', 'landing_audits', 'content_drafts', 'aeo_opportunities', 'crawler_policies']))
    .optional(),
});

export const createAutoPilotActionSchema = z.object({
  websiteId: z.string().uuid(),
  actionType: autopilotActionTypeEnum,
  title: z.string().trim().min(4).max(180),
  inspectorTitle: z.string().trim().min(4).max(200).optional(),
  description: z.string().trim().min(6).max(1200),
  category: z.string().trim().min(2).max(80).optional().default('Technical SEO'),
  impact: z.enum(['High Impact', 'Medium Impact', 'Low Impact']).optional().default('Medium Impact'),
  confidence: z.coerce.number().int().min(0).max(100).optional().default(82),
  targetUrl: z.string().trim().min(1).max(500),
  adapterProvider: z
    .enum(['wordpress', 'shopify', 'webflow', 'webhook', 'custom_cms', 'manual_preview'])
    .optional()
    .default('manual_preview'),
  evidence: z.array(z.string().trim().min(2).max(400)).min(1).max(12),
  previousSnapshot: z.record(z.string(), z.unknown()).nullable().optional(),
  proposedPayload: z.record(z.string(), z.unknown()),
  diffLines: z.array(z.string().max(600)).max(60).optional(),
  initialState: z.enum(['DISCOVERED', 'PLANNED', 'AWAITING_APPROVAL']).optional().default('AWAITING_APPROVAL'),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
  expiresInDays: z.coerce.number().int().min(1).max(90).optional().default(14),
});

export const approveAutoPilotActionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'cancel', 'request_approval']),
  reason: z.string().trim().max(500).optional(),
  expectedChangeHash: z.string().trim().min(16).max(128).optional(),
});

export const executeAutoPilotActionSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  expectedChangeHash: z.string().trim().min(16).max(128).optional(),
  queueOnly: z.boolean().optional().default(false),
  allowOverlap: z.boolean().optional().default(false),
});

export const verifyAutoPilotActionSchema = z.object({
  overrideUrl: z.string().trim().url().optional(),
});

export const rollbackAutoPilotActionSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  forceOverwriteConflict: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional(),
});

export const updateAutoPilotSafetySchema = z.object({
  websiteId: z.string().uuid(),
  emergencyStopActive: z.boolean().optional(),
  emergencyStopReason: z.string().trim().max(400).optional(),
  requireApproval: z.boolean().optional(),
  minApproverRole: z.enum(['owner', 'admin', 'editor']).optional(),
  minConfidence: z.coerce.number().int().min(0).max(100).optional(),
  maxDailyExecutions: z.coerce.number().int().min(1).max(200).optional(),
  allowedActionTypes: z.array(autopilotActionTypeEnum).optional(),
  blockedActionTypes: z.array(autopilotActionTypeEnum).optional(),
  allowedUrlPrefixes: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  blockOverlappingChanges: z.boolean().optional(),
  requireSafeSnapshotForRollback: z.boolean().optional(),
});

export const configureIntegrationSchema = z.object({
  websiteId: z.string().uuid(),
  provider: z.enum(['wordpress', 'shopify', 'webflow', 'webhook', 'custom_cms', 'gsc', 'ga4', 'gbp']),
  accountDetail: z.string().trim().min(2).max(200),
  endpointUrl: z.string().trim().url().optional().or(z.literal('')),
  authMode: z.enum(['basic_app_password', 'bearer_token', 'hmac_webhook', 'oauth_token', 'api_key']).optional().default('bearer_token'),
  username: z.string().trim().max(120).optional(),
  secretToken: z.string().trim().min(4).max(2048).optional(),
  webhookSecret: z.string().trim().min(8).max(512).optional(),
  testConnection: z.boolean().optional().default(false),
});

export const addCompetitorSchema = z.object({
  websiteId: z.string().uuid(),
  domain: domainSchema,
  runCrawlNow: z.boolean().optional().default(true),
  maxPages: z.coerce.number().int().min(1).max(12).optional().default(8),
});

export const analyzeCompetitorSchema = z.object({
  websiteId: z.string().uuid(),
  competitorId: z.string().uuid(),
  maxPages: z.coerce.number().int().min(1).max(12).optional().default(8),
});

export const updateOrganizationSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters.').max(120).optional(),
  webhookUrl: z.string().trim().url('Enter a valid public HTTPS webhook URL.').or(z.literal('')).optional(),
});

// ============================================================================
// PHASE 2: REAL KEYWORD INTELLIGENCE, CONTENT GAPS & RANK TRACKING SCHEMAS
// ============================================================================

export const searchProviderEnum = z.enum([
  'auto',
  'dataforseo',
  'serper',
  'serpapi',
  'google_search_console',
  'google_autocomplete',
]);

export const keywordIntentEnum = z.enum([
  'Informational',
  'Commercial',
  'Transactional',
  'Navigational',
]);

export const runKeywordDiscoverySchema = z.object({
  websiteId: z.string().uuid(),
  seedKeyword: z.string().trim().min(2, 'Enter a seed keyword (at least 2 characters).').max(160),
  country: z.string().trim().min(2).max(4).optional().default('US'),
  language: z.string().trim().min(2).max(8).optional().default('en'),
  targetIntent: z
    .enum(['All', 'Informational', 'Commercial', 'Transactional', 'Navigational'])
    .optional()
    .default('All'),
  competitorDomains: z.array(domainSchema).max(5).optional().default([]),
  provider: searchProviderEnum.optional().default('auto'),
  limit: z.coerce.number().int().min(5).max(50).optional().default(30),
  useAi: z.boolean().optional().default(true),
});

export const overrideKeywordIntentSchema = z.object({
  websiteId: z.string().uuid(),
  keywordId: z.string().uuid(),
  intent: keywordIntentEnum,
});

export const analyzeContentGapsSchema = z.object({
  websiteId: z.string().uuid(),
  useAi: z.boolean().optional().default(true),
});

export const updateContentGapStatusSchema = z.object({
  websiteId: z.string().uuid(),
  gapId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  gapStatus: z.enum(['open', 'in_progress', 'addressed', 'dismissed']).optional(),
  opportunityStatus: z.enum(['open', 'sent_to_studio', 'drafted', 'dismissed']).optional(),
});

export const sendOpportunityToStudioSchema = z.object({
  websiteId: z.string().uuid(),
});

export const addTrackedKeywordSchema = z.object({
  websiteId: z.string().uuid(),
  keyword: z.string().trim().min(2, 'Keyword must be at least 2 characters.').max(180),
  targetUrl: z.string().trim().max(400).optional(),
  country: z.string().trim().min(2).max(4).optional().default('US'),
  language: z.string().trim().min(2).max(8).optional().default('en'),
  device: z.enum(['desktop', 'mobile']).optional().default('desktop'),
});

export const runRankCheckSchema = z.object({
  websiteId: z.string().uuid(),
  keywordIds: z.array(z.string().uuid()).max(15).optional(),
  provider: searchProviderEnum.optional().default('auto'),
});

