export type NavSectionId =
  | 'overview'
  | 'seo-engine'
  | 'seo-strategy'
  | 'search-intelligence'
  | 'landing-intelligence'
  | 'aeo-engine'
  | 'geo-engine'
  | 'aio-engine'
  | 'local-seo'
  | 'competitors'
  | 'content-studio'
  | 'autopilot'
  | 'citations'
  | 'crawler-auditor'
  | 'reports'
  | 'integrations'
  | 'agency'
  | 'developer-api'
  | 'notifications'
  | 'billing'
  | 'settings'
  | 'playground'
  | 'automation-map'
  | 'admin';

export type AppScreen = 'landing' | 'auth' | 'onboarding' | 'dashboard';

export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error';

export type PlanTierId = 'free' | 'starter' | 'growth' | 'agency' | 'business-pro';

export interface PlanTier {
  id: PlanTierId;
  name: string;
  priceMonthly: string;
  priceNumeric: number;
  audience: string;
  highlighted?: boolean;
  limits: {
    websites: number;
    pagesPerMonth: string;
    aiPrompts: number;
    autoPilotCms: boolean;
  };
  features: string[];
}

export type AutoPilotStatus =
  | 'Suggested'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Published'
  | 'Verified'
  | 'Failed'
  | 'Rejected';

export interface AutoPilotAction {
  id: string;
  code: string;
  siteId: string;
  status: AutoPilotStatus;
  category: string;
  impact: 'High Impact' | 'Medium Impact' | 'Low Impact';
  confidence?: number;
  title: string;
  inspectorTitle: string;
  description: string;
  errorNote?: string;
  target: string;
  evidence: string[];
  diff: string[];
  publishedAgo?: string;
}

export interface SiteKpis {
  overallVisibility: { value: string; delta: string; subtitle: string };
  technicalHealth: { value: string; delta: string; subtitle: string };
  aiMentionRate: { value: string; delta: string; subtitle: string };
  citationCoverage: { value: string; delta: string; subtitle: string };
  localVisibility: { value: string; delta: string; subtitle: string };
}

export interface TrendPoint {
  month: string;
  google: number;
  ai: number;
  source?: string;
}

export interface PlatformShare {
  name: string;
  percent: number;
  barColorClass: string;
  measured?: boolean;
  statusLabel?: string;
  lastRunAt?: string | null;
}

export interface CompetitorGapItem {
  id: string;
  category: 'schema' | 'content_depth' | 'metadata' | 'topic_opportunity' | 'technical';
  severity: 'High' | 'Medium' | 'Low';
  title: string;
  competitorDomain: string;
  evidence: string;
  recommendedAction: string;
  suggestedTopic?: string;
  competitorUrls: string[];
}

export interface CompetitorComparisonSnapshot {
  id: string;
  competitorId: string;
  competitorDomain: string;
  comparedAt: string;
  pagesSampled: Array<{
    url: string;
    httpStatus: number;
    title: string | null;
    metaDescription: string | null;
    h1: string | null;
    wordCount: number;
    schemaTypes: string[];
    responseTimeMs: number | null;
  }>;
  extractedTopics: Array<{ topic: string; occurrences: number; urls: string[] }>;
  gaps: CompetitorGapItem[];
  ownSummary: {
    pagesCrawled: number;
    avgWordCount: number;
    schemaCoveragePct: number;
    titleCoveragePct: number;
    metaDescriptionCoveragePct: number;
    h1CoveragePct: number;
    schemaTypes: string[];
  };
  competitorSummary: {
    pagesCrawled: number;
    indexablePages: number;
    avgWordCount: number;
    avgResponseTimeMs: number | null;
    schemaCoveragePct: number;
    titleCoveragePct: number;
    metaDescriptionCoveragePct: number;
    h1CoveragePct: number;
    schemaTypes: string[];
    robotsFound: boolean;
    sitemapFound: boolean;
  };
}

export interface CompetitorRow {
  id?: string;
  domain: string;
  isSelf?: boolean;
  google: string;
  aiRate: string;
  local: string;
  schemaCoverage: string;
  domainAuthority: number;
  crawlStatus?: 'not_crawled' | 'crawling' | 'completed' | 'failed';
  lastCrawledAt?: string | null;
  pagesCrawled?: number;
  indexablePages?: number;
  avgWordCount?: number | null;
  avgResponseTimeMs?: number | null;
  titleCoveragePct?: number | null;
  metaDescriptionCoveragePct?: number | null;
  h1CoveragePct?: number | null;
  schemaTypes?: string[];
  robotsFound?: boolean | null;
  sitemapFound?: boolean | null;
  lastError?: string | null;
  comparison?: CompetitorComparisonSnapshot | null;
}

export interface FindingItem {
  id: string;
  icon: string;
  iconColorClass: string;
  title: string;
  subtitle: string;
  badgeText: string;
  badgeVariant: 'warning' | 'success' | 'info';
  linkedActionId?: string;
}

export interface GscDailyPoint {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface WebsiteGoogleTelemetrySummary {
  gscConnected: boolean;
  gscStatus: GoogleConnectionRecord['status'];
  gscProperty: string | null;
  gscClicks: number | null;
  gscImpressions: number | null;
  gscCtr: number | null;
  gscAvgPosition: number | null;
  gscLastSyncedAt: string | null;
  gscDailySeries?: GscDailyPoint[];
  ga4Connected: boolean;
  ga4Status: GoogleConnectionRecord['status'];
  ga4Property: string | null;
  ga4Sessions: number | null;
  ga4OrganicSessions: number | null;
  ga4Conversions: number | null;
  ga4LastSyncedAt: string | null;
  gbpStatus: GoogleConnectionRecord['status'];
  gbpEligibility: GoogleConnectionRecord['eligibilityStatus'];
  gbpLastSyncedAt: string | null;
}

export type WebsiteVerificationStatus = 'unverified' | 'verified' | 'failed';
export type WebsiteVerificationMethod = 'dns_txt' | 'html_meta' | 'html_file';

export interface WebsiteCrawlConfig {
  maxPages: number;
  maxDepth: number;
  crawlFrequency: 'manual' | 'daily' | 'weekly';
  respectRobotsTxt: boolean;
  checkExternalLinks: boolean;
}

export interface OverviewRecommendationSummary {
  id: string;
  title: string;
  severity: string;
  effort: string;
  status: string;
  estimatedImpact: string | null;
  verificationStatus?: string | null;
}

export interface OverviewAutopilotSummary {
  id: string;
  code: string;
  title: string;
  lifecycleState: string;
  category: string;
  targetUrl: string | null;
  updatedAt: string;
}

export interface WebsiteProfile {
  id: string;
  orgId: string;
  domain: string;
  businessName: string;
  industry: string;
  regionLabel: string;
  isLiveConnected: boolean;
  verificationStatus?: WebsiteVerificationStatus;
  verificationMethod?: WebsiteVerificationMethod;
  verificationToken?: string | null;
  verifiedAt?: string | null;
  verificationError?: string | null;
  crawlConfig?: WebsiteCrawlConfig;
  lastCrawledAt?: string | null;
  latestCrawlJob?: LiveCrawlJobSummary | null;
  crawlHistory?: LiveCrawlJobSummary[];
  lastAiRunAt?: string | null;
  googleTelemetry?: WebsiteGoogleTelemetrySummary;
  topRecommendations?: OverviewRecommendationSummary[];
  recentAutopilotActions?: OverviewAutopilotSummary[];
  kpis: SiteKpis;
  trends: TrendPoint[];
  platforms: PlatformShare[];
  competitors: CompetitorRow[];
  recentFindings: FindingItem[];
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  planId: PlanTierId;
  planName: string;
  planPrice: string;
  promptsUsed: number;
  promptsLimit: number;
  pagesCrawled: number;
  pagesLimit: number;
}

export type CommercialOrgRole = 'owner' | 'admin' | 'manager' | 'analyst' | 'editor' | 'viewer';
export type DisplayOrgRole = 'Owner' | 'Admin' | 'Manager' | 'Analyst' | 'Editor' | 'Viewer';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: DisplayOrgRole;
  isAuthenticated: boolean;
  authMode: 'demo' | 'email' | 'oauth';
  isPlatformAdmin?: boolean;
}

export interface TeamMember {
  id: string;
  userId?: string;
  name: string;
  email: string;
  role: DisplayOrgRole;
  status: 'Active' | 'Invited';
  lastActive: string;
}

export interface TechnicalPageRow {
  id: string;
  url: string;
  statusCode: number;
  lcp: string;
  cls: string;
  inp: string;
  indexable: boolean;
  titleLength: number;
  schemaStatus: 'Valid' | 'Missing FAQPage' | 'Duplicate Title' | 'Missing LocalBusiness';
  severity: 'Critical' | 'Warning' | 'Healthy';
  issues: number;
  recommendation: string;
}

export interface AiPromptRow {
  id: string;
  prompt: string;
  intent: 'Commercial' | 'Transactional' | 'Local' | 'Informational';
  chatgpt: 'Cited #1' | 'Mentioned' | 'Not Cited';
  gemini: 'Cited #1' | 'Mentioned' | 'Not Cited';
  perplexity: 'Cited #1' | 'Mentioned' | 'Not Cited';
  claude: 'Cited #1' | 'Mentioned' | 'Not Cited';
  sentiment: 'Positive' | 'Neutral' | 'Absent';
  topCompetitor: string;
  excerpt: string;
}

export interface AioOpportunity {
  id: string;
  engine: 'SEO' | 'AEO' | 'GEO' | 'Local';
  title: string;
  summary: string;
  evidence: string[];
  estimatedUplift: string;
  confidence: number;
  effort: 'Low' | 'Medium' | 'High';
  status: 'New' | 'Queued' | 'Dismissed';
}

export interface LocalLocationItem {
  id: string;
  name: string;
  address: string;
  phone: string;
  city: string;
  gbpHealth: number;
  rating: string;
  reviews: number;
  unansweredReviews: number;
  napStatus: 'Consistent' | 'Phone Mismatch' | 'Hours Outdated';
  packRank: string;
  hoursSummary: string;
}

export interface CitationDirectory {
  id: string;
  directory: string;
  category: string;
  listingStatus: 'Consistent' | 'Mismatch' | 'Missing';
  napMatch: string;
  authority: number;
  detectedIssue?: string;
}

export interface CrawlerPolicy {
  bot: string;
  vendor: string;
  purpose: string;
  allowed: boolean;
  lastCrawled: string;
}

export interface IntegrationItem {
  id: string;
  name: string;
  category: string;
  connected: boolean;
  statusLabel: 'Connected' | 'Token Expired' | 'Not Connected';
  accountDetail: string;
  lastSynced: string;
}

export interface InvoiceRecord {
  id: string;
  date: string;
  plan: string;
  amount: string;
  status: 'Paid' | 'Pending';
}

export type ContentFormatType =
  | 'FAQPage Schema'
  | 'AEO Direct Answer'
  | 'SEO Page Brief'
  | 'SEO Article'
  | 'Landing Page Copy'
  | 'Landing Page Optimization'
  | 'Product Description'
  | 'FAQ Block'
  | 'Meta Tags'
  | 'Content Refresh'
  | 'Comparison Article'
  | 'Tutorial Guide';

export type ContentDraftWorkflowStatus =
  | 'draft'
  | 'in_review'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'archived';

export interface ContentDraftItem {
  id: string;
  title?: string;
  topic: string;
  format: ContentFormatType;
  targetUrl: string;
  targetKeyword?: string;
  searchIntent?: string;
  score: number;
  optimizationScore?: number | null;
  wordCount: number;
  readingTimeMinutes?: number;
  body: string;
  status?: ContentDraftWorkflowStatus;
  currentVersion?: number;
  briefId?: string | null;
  campaignId?: string | null;
  assigneeUserId?: string | null;
  lastAutosavedAt?: string | null;
  publishedAt?: string | null;
  publishedUrl?: string | null;
  remoteCmsId?: string | null;
  metadata?: {
    metaTitle?: string;
    metaDescription?: string;
    suggestedHeadings?: string[];
    internalLinkTargets?: string[];
    usedVerifiedFactKeys?: string[];
    recommendedSchemaType?: string;
    recommendedJsonLdSnippet?: string;
  };
  createdAt: string;
  updatedAt?: string;
}

export interface LiveKnowledgeEntity {
  id: string;
  entity_type: string;
  name: string;
  canonical_value: string;
  description: string;
  source_url: string | null;
  source_origin: 'crawled_page' | 'website_profile' | 'business_location' | 'user_provided';
  verification_status: 'verified' | 'pending_review' | 'corrected' | 'rejected';
  confidence: number;
  last_verified_at: string | null;
}

export interface LiveKnowledgeFact {
  id: string;
  entity_id: string;
  fact_key: string;
  fact_value: string;
  source_url: string | null;
  source_origin: 'crawled_page' | 'website_profile' | 'business_location' | 'user_provided';
  verification_status: 'verified' | 'pending_review' | 'corrected' | 'rejected';
  confidence: number;
  last_verified_at: string | null;
}

export type CrawlJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface LiveCategoryScores {
  crawlability: number | null;
  indexability: number | null;
  metadata: number | null;
  contentStructure: number | null;
  internalLinking: number | null;
  technicalHealth: number | null;
}

export interface LiveStatusDistribution {
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  transportError: number;
  blockedByRobots: number;
}

export interface LiveCrawlJobSummary {
  id: string;
  status: CrawlJobStatus;
  pages_discovered: number;
  pages_crawled: number;
  pages_queued: number;
  pages_failed?: number;
  errors_count: number;
  duration_ms?: number | null;
  technical_score: number | null;
  previous_score?: number | null;
  category_scores_json?: LiveCategoryScores | null;
  status_distribution_json?: LiveStatusDistribution | null;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  robots_summary?: Record<string, unknown>;
  sitemap_summary?: Record<string, unknown>;
  error_message?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface LiveCrawledPage {
  id: string;
  url: string;
  final_url: string | null;
  depth: number;
  http_status: number;
  response_time_ms: number | null;
  html_size_bytes: number | null;
  title: string | null;
  meta_description: string | null;
  canonical_url: string | null;
  robots_meta: string | null;
  x_robots_tag: string | null;
  is_indexable: boolean;
  blocked_by_robots: boolean;
  redirect_chain: Array<{ url: string; status: number }>;
  h1_texts: string[];
  internal_links_count: number;
  external_links_count: number;
  incoming_internal_links: number;
  broken_links_json: Array<{ url: string; status: number; isInternal: boolean; anchorText: string }>;
  images_total: number;
  images_missing_alt: number;
  images_missing_dimensions: number;
  html_lang: string | null;
  has_viewport: boolean;
  has_mixed_content: boolean;
  schema_types: string[];
  json_ld_valid: boolean | null;
  script_count: number;
  stylesheet_count: number;
  word_count: number;
  error_message: string | null;
  crawled_at: string;
}

export interface LiveSeoFinding {
  id: string;
  crawl_job_id: string | null;
  rule_id: string;
  engine: string;
  category: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low' | 'Warning' | 'Info';
  title: string;
  description: string;
  affected_url: string | null;
  evidence: string[];
  recommended_fix: string;
  confidence: number;
  status: 'open' | 'queued' | 'resolved' | 'dismissed';
  verification_status?: 'unverified' | 'verified_open' | 'verified_fixed' | 'uninspected_in_latest_crawl';
  resolved_in_crawl_job_id?: string | null;
  detected_at: string;
}

export interface LiveRobotsAnalysis {
  id: string;
  robots_url: string;
  fetch_status: number;
  found: boolean;
  raw_content: string | null;
  parse_errors: string[];
  sitemaps_declared: string[];
  rules_json: Array<{ userAgent: string; directive: string; pattern: string; lineNumber: number }>;
  blocked_paths_sample: string[];
  analyzed_at: string;
}

export interface LiveSitemapAnalysis {
  id: string;
  sitemap_url: string;
  sitemap_type: 'urlset' | 'sitemapindex' | 'unknown';
  fetch_status: number;
  valid: boolean;
  total_urls: number;
  sample_urls: string[];
  child_sitemaps: string[];
  errors: string[];
  missing_from_crawl_count: number;
  non_200_sample: Array<{ url: string; status: number }>;
  analyzed_at: string;
}

export interface LiveCrawlerPolicy {
  id: string;
  bot_name: string;
  vendor: string;
  purpose: string;
  allowed: boolean;
  explicit_policy: boolean;
  policy_status: 'allowed' | 'blocked' | 'partially_restricted' | 'unspecified';
  bot_category: 'search_crawler' | 'user_fetcher' | 'model_training' | 'dual_purpose';
  matched_rules: Array<{ userAgent: string; directive: string; pattern: string; lineNumber: number }>;
  source_evidence: string | null;
  explanation: string | null;
  analyzed_at: string;
}

export interface LiveRecommendation {
  id: string;
  crawl_job_id: string | null;
  rule_id: string | null;
  engine: string;
  title: string;
  problem: string | null;
  summary: string;
  affected_pages: string[];
  evidence: string[];
  severity: string;
  estimated_impact: string | null;
  confidence: number;
  effort: 'Low' | 'Medium' | 'High';
  suggested_action: string | null;
  implementation_guidance: string | null;
  status: 'pending' | 'approved' | 'dismissed' | 'completed' | 'new' | 'queued';
  assigned_to?: string | null;
  rejected_reason?: string | null;
  verification_status?: 'unverified' | 'verified_fixed' | 'still_failing' | 'manual_completed';
  verified_by_crawl_id?: string | null;
  created_at: string;
}

export type SeoPlanStatus = 'Proposed' | 'Shipped' | 'Waiting' | 'Hold' | 'Done';
export type StrategySearchIntent =
  | 'Transactional'
  | 'Commercial'
  | 'Local'
  | 'Informational'
  | 'Navigational'
  | 'None';

export interface KeywordResearchRecord {
  id: string;
  keyword: string;
  normalized_keyword: string;
  search_intent: Exclude<StrategySearchIntent, 'None'>;
  monthly_volume: number | null;
  keyword_difficulty: number | null;
  cpc_usd: number | null;
  research_source: string;
  country_database: string;
  retrieved_at: string | null;
  is_stale: boolean;
  priority_score: number;
  notes: string;
}

export interface SeoPageMapRow {
  id: string;
  page_url: string;
  page_type: string;
  primary_query: string | null;
  supporting_queries_json: string[];
  search_intent: StrategySearchIntent;
  monthly_volume: number | null;
  keyword_difficulty: number | null;
  cpc_usd: number | null;
  research_source: string;
  research_country: string;
  research_retrieved_at: string | null;
  is_research_stale: boolean;
  first_change: string;
  status: SeoPlanStatus;
  shipped_at: string | null;
  last_change_at: string | null;
  next_review_date: string | null;
  cannibalization_group: string | null;
  redirect_plan: string | null;
  internal_link_targets_json: string[];
  commodity_evidence_json: string[];
  checklist_json: {
    greenScore?: number;
    passedCount?: number;
    totalCount?: number;
    checks?: Array<{ id: string; label: string; group: string; passed: boolean; note: string }>;
  };
  notes: string;
}

export interface SeoContentPlanItem {
  id: string;
  plan_kind: 'new_page' | 'cluster_page' | 'content_queue';
  page_name: string;
  target_url: string;
  pillar_url: string | null;
  cluster_type: string | null;
  primary_query: string | null;
  supporting_queries_json: string[];
  search_intent: StrategySearchIntent;
  monthly_volume: number | null;
  keyword_difficulty: number | null;
  cpc_usd: number | null;
  priority_rank: number;
  sub_questions_json: string[];
  first_party_proof_needed: string[];
  first_party_evidence_supplied: string[];
  commodity_test_passed: boolean;
  serp_live_check_notes: string;
  ships_only_if: string;
  must_not_target_json: string[];
  internal_links_to_add: string[];
  thin_cluster_warning: string | null;
  status: string;
  linked_draft_id: string | null;
}

export interface LandingAuditRecord {
  id: string;
  page_url: string;
  audience: string;
  offer: string;
  conversion_goal: string;
  traffic_source: string;
  brand_voice: string;
  recommended_layout: 'A' | 'B' | 'C' | 'D';
  layout_rationale: string;
  overall_score: number;
  section_scores_json: Record<string, number>;
  analysis_json: {
    dimensions?: Array<{
      key: string;
      label: string;
      status: 'strong' | 'needs_work' | 'missing' | 'not_measured';
      score: number | null;
      finding: string;
      recommendation: string;
    }>;
    headlineAlternatives?: string[];
    subheadlineAlternatives?: string[];
    ctaRecommendations?: string[];
    benefitCopy?: string[];
    faqRecommendations?: Array<{ question: string; answer: string }>;
    seoMeta?: {
      indexRecommendation: 'index' | 'noindex';
      rationale: string;
      proposedTitle: string;
      proposedMetaDescription: string;
    };
    aeoImprovements?: string[];
    sectionOrdering?: string[];
    mobileUxRecommendations?: string[];
    extractedSignals?: {
      currentTitle: string | null;
      currentMetaDescription: string | null;
      currentH1: string | null;
      ctaTexts: string[];
      competingHeroCtas: boolean;
      hasHeroVisual: boolean;
      hasFaqSchema: boolean;
      hasViewport: boolean;
      wordCount: number;
      responseTimeMs: number | null;
      detectedFonts: string[];
      hyphensInHeadings: number;
      bannedFillerMatches: string[];
    };
  };
  missing_proof_items: string[];
  gsc_baseline_json: {
    connected: boolean;
    clicks?: number;
    impressions?: number;
    ctr?: number;
    avgPosition?: number;
    note?: string;
  } | null;
  ai_provider: string;
  model_id: string;
  created_at: string;
}

export interface LandingRecommendationItem {
  id: string;
  audit_id: string;
  category: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  title: string;
  current_evidence: string;
  proposed_recommendation: string;
  alternatives_json: string[];
  requires_proof: boolean;
  missing_proof_placeholder: string | null;
  status: 'open' | 'drafted' | 'approved' | 'dismissed';
}

export interface SeoChangeCheckpointItem {
  id: string;
  page_map_id: string | null;
  draft_id: string | null;
  autopilot_action_id: string | null;
  affected_url: string;
  change_type: string;
  original_value: string;
  proposed_value: string;
  reason: string;
  evidence: string[];
  expected_outcome: string;
  redirect_plan: string | null;
  approval_status:
    | 'pending_approval'
    | 'approved'
    | 'rejected'
    | 'deployed'
    | 'measured_pass'
    | 'rollback_recommended'
    | 'rolled_back';
  approved_at: string | null;
  deployed_at: string | null;
  checkpoint_14d_at: string | null;
  checkpoint_30d_at: string | null;
  measurement_metric: string;
  rollback_condition: string;
  revert_order: number;
  overlaps_checkpoint_id: string | null;
  baseline_metrics_json: { clicks14d?: number; impressions14d?: number; avgPosition?: number; source?: string } | null;
  measured_14d_json: { clicks?: number; impressions?: number; avgPosition?: number; indexed?: boolean; source?: string } | null;
  measured_30d_json: { clicks?: number; impressions?: number; avgPosition?: number; source?: string } | null;
  gsc_connected_at_measure: boolean;
  google_update_detected: boolean;
  evaluation_outcome:
    | 'awaiting_deploy'
    | 'monitoring'
    | 'hold_google_update'
    | 'healthy_pass'
    | 'rollback_recommended'
    | 'rolled_back';
  rollback_recommendation_note: string | null;
  created_at: string;
}

// ============================================================================
// PHASE 4: AUTONOMOUS AUTOPILOT ENGINE TYPES
// ============================================================================

export type AutoPilotLifecycleState =
  | 'DISCOVERED'
  | 'PLANNED'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'FAILED'
  | 'ROLLBACK_PENDING'
  | 'ROLLED_BACK'
  | 'CANCELLED'
  | 'EXPIRED';

export type AutoPilotActionType =
  | 'seo_metadata'
  | 'title_description'
  | 'canonical_change'
  | 'robots_directive'
  | 'json_ld_schema'
  | 'faq_content_update'
  | 'internal_linking'
  | 'cms_content_update'
  | 'landing_page_copy'
  | 'create_recommendation'
  | 'create_content_brief'
  | 'generate_content_draft'
  | 'create_citation_opportunity'
  | 'create_notification'
  | 'schedule_content'
  | 'publish_cms_content'
  | 'trigger_recrawl'
  | 'generate_report';

export type AutoPilotReadiness =
  | 'preview_only'
  | 'ready_for_approval'
  | 'supported_by_integration'
  | 'published'
  | 'verified';

export type IntegrationProviderId =
  | 'gsc'
  | 'ga4'
  | 'wordpress'
  | 'gbp'
  | 'shopify'
  | 'webflow'
  | 'webhook'
  | 'custom_cms'
  | 'manual_preview';

export interface LiveAutoPilotActionRecord {
  id: string;
  action_code: string;
  organization_id: string;
  website_id: string;
  finding_id: string | null;
  recommendation_id: string | null;
  checkpoint_id: string | null;
  rule_id?: string | null;
  source_type: string | null;
  source_id: string | null;
  status: string;
  lifecycle_state: AutoPilotLifecycleState;
  action_type: AutoPilotActionType;
  readiness: AutoPilotReadiness;
  category: string;
  impact: 'High Impact' | 'Medium Impact' | 'Low Impact';
  confidence: number;
  title: string;
  inspector_title: string;
  description: string;
  target_url: string | null;
  target_connector: string;
  adapter_provider: IntegrationProviderId;
  evidence: string[];
  trigger_evidence?: Record<string, unknown>;
  diff_lines: string[];
  previous_snapshot: Record<string, unknown> | null;
  proposed_payload: Record<string, unknown> | null;
  change_hash: string | null;
  approved_change_hash: string | null;
  approval_status?: 'not_required' | 'pending' | 'approved' | 'rejected' | 'changes_requested';
  changes_requested_reason?: string | null;
  initiating_identity?: 'user' | 'automation_rule' | 'worker' | 'system';
  initiated_by_user_id?: string | null;
  idempotency_key: string | null;
  error_note: string | null;
  last_error: string | null;
  retry_count: number;
  max_retries: number;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejected_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  started_at?: string | null;
  executed_at: string | null;
  published_at: string | null;
  verified_at: string | null;
  completed_at?: string | null;
  rollback_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export type AutomationEngineScope = 'seo' | 'keywords' | 'ai_visibility' | 'content' | 'system';

export interface AutoPilotSafetyPolicy {
  id: string;
  organization_id: string;
  website_id: string;
  emergency_stop_active: boolean;
  emergency_stop_reason: string | null;
  emergency_stop_triggered_by: string | null;
  emergency_stop_at: string | null;
  automation_enabled?: boolean;
  monitored_engines?: AutomationEngineScope[];
  monitoring_frequency?: 'hourly' | 'daily' | 'weekly' | 'manual';
  auto_create_recommendations?: boolean;
  auto_create_briefs?: boolean;
  auto_schedule_approved_content?: boolean;
  approval_policy_json?: {
    require_for_cms_publish: boolean;
    require_for_content_edits: boolean;
    require_for_destructive: boolean;
    auto_run_monitoring: boolean;
  };
  require_approval: boolean;
  min_approver_role: 'owner' | 'admin' | 'editor';
  min_confidence: number;
  max_daily_executions: number;
  allowed_action_types: AutoPilotActionType[];
  blocked_action_types: AutoPilotActionType[];
  allowed_url_prefixes: string[];
  block_overlapping_changes: boolean;
  require_safe_snapshot_for_rollback: boolean;
  updated_at: string;
}

export interface AutoPilotExecutionRecord {
  id: string;
  autopilot_action_id: string;
  rule_id?: string | null;
  actor_user_id: string | null;
  worker_id?: string | null;
  execution_type: string;
  idempotency_key: string | null;
  adapter_provider: string | null;
  adapter_capability: string | null;
  http_status: number | null;
  response_summary: string | null;
  error_details?: Record<string, unknown> | null;
  retry_count?: number;
  succeeded: boolean;
  attempt_number: number;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface AutoPilotVerificationRecord {
  id: string;
  autopilot_action_id: string;
  execution_id: string | null;
  live_url: string;
  http_status: number;
  verified_matched: boolean;
  expected_snapshot: Record<string, unknown>;
  observed_snapshot: Record<string, unknown>;
  evidence: string[];
  mismatch_details: string | null;
  verified_by: string | null;
  verified_at: string;
}

export interface AutoPilotRollbackRecord {
  id: string;
  autopilot_action_id: string;
  execution_id: string | null;
  checkpoint_id: string | null;
  previous_snapshot: Record<string, unknown>;
  live_state_before_rollback: Record<string, unknown>;
  third_party_conflict_detected: boolean;
  conflict_details: string | null;
  force_overwritten: boolean;
  status: 'pending' | 'completed' | 'blocked_conflict' | 'failed';
  error_message: string | null;
  rolled_back_by: string | null;
  rolled_back_at: string;
}

export interface AutoPilotAuditEventRecord {
  id: string;
  autopilot_action_id: string | null;
  actor_user_id: string | null;
  event_type: string;
  from_state: string | null;
  to_state: string | null;
  change_hash: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface LiveIntegrationSummary {
  id?: string;
  provider: Exclude<IntegrationProviderId, 'manual_preview'>;
  name: string;
  category: string;
  status: 'connected' | 'token_expired' | 'not_connected';
  account_detail: string | null;
  endpoint_url: string | null;
  capabilities: AutoPilotActionType[];
  adapter_metadata: Record<string, unknown>;
  last_synced_at: string | null;
  last_error: string | null;
  has_credentials: boolean;
}

// ============================================================================
// PHASE 5: COMMERCIAL SAAS PLATFORM TYPES
// ============================================================================

export type UsageMetricKey =
  | 'websites'
  | 'crawl_pages'
  | 'ai_prompts'
  | 'ai_provider_calls'
  | 'content_generations'
  | 'competitors'
  | 'tracked_keywords'
  | 'reports'
  | 'api_requests'
  | 'team_members'
  | 'client_workspaces'
  | 'business_locations'
  | 'autopilot_executions';

export interface PlanEntitlements {
  autoPilotCms: boolean;
  whiteLabelReports: boolean;
  developerApi: boolean;
  agencyMode: boolean;
  scheduledReports: boolean;
  overageAllowed: boolean;
}

export interface SubscriptionPlanConfig {
  id: 'free' | 'starter' | 'growth' | 'agency' | 'business_pro';
  uiId: PlanTierId;
  name: string;
  tagline: string;
  audience: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  trialDays: number;
  gracePeriodDays: number;
  highlighted: boolean;
  isActive: boolean;
  quotas: Record<UsageMetricKey, number>;
  entitlements: PlanEntitlements;
  features: string[];
}

export interface SubscriptionOverview {
  id?: string;
  organizationId: string;
  planId: SubscriptionPlanConfig['id'];
  uiPlanId: PlanTierId;
  planName: string;
  status: 'active' | 'trialing' | 'past_due' | 'canceled' | 'incomplete';
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
  provider: 'none' | 'razorpay' | 'stripe';
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  gracePeriodEndsAt: string | null;
  pastDueSince: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  lastPaymentError: string | null;
}

export interface PaymentTransactionItem {
  id: string;
  provider: 'razorpay' | 'stripe';
  plan_id: string;
  billing_cycle: 'monthly' | 'annual';
  amount_minor: number;
  currency: string;
  status: 'created' | 'pending' | 'succeeded' | 'failed' | 'refunded';
  failure_reason: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface UsageMetricSummary {
  metric: UsageMetricKey;
  label: string;
  used: number;
  limit: number;
  includedUsed: number;
  overageUsed: number;
  percent: number;
  status: 'ok' | 'warning' | 'exceeded';
}

export interface UsageOverviewPayload {
  periodMonth: string;
  overagePolicy: 'block' | 'soft_warn' | 'allow_overage';
  metrics: UsageMetricSummary[];
  recentEvents: Array<{
    id: string;
    metric: UsageMetricKey;
    units: number;
    included_units: number;
    overage_units: number;
    source_route: string | null;
    created_at: string;
  }>;
}

export type GoogleServiceId = 'gsc' | 'ga4' | 'gbp';

export interface GoogleConnectionRecord {
  id?: string;
  service: GoogleServiceId;
  name: string;
  status:
    | 'connected'
    | 'pending_property'
    | 'token_expired'
    | 'insufficient_permissions'
    | 'not_connected'
    | 'error';
  eligibilityStatus: 'unknown' | 'eligible' | 'approval_required' | 'missing_scope';
  accountEmail: string | null;
  selectedProperty: string | null;
  selectedPropertyLabel: string | null;
  scopes: string[];
  lastSyncedAt: string | null;
  lastError: string | null;
  availableProperties?: Array<{ id: string; label: string }>;
  latestSnapshot?: {
    propertyIdentifier: string;
    dateRangeStart: string;
    dateRangeEnd: string;
    summary: Record<string, unknown>;
    rows: Array<Record<string, unknown>>;
    retrievedAt: string;
  } | null;
}

export interface AgencyClientSummary {
  id: string;
  organization_id: string;
  client_name: string;
  contact_name: string;
  contact_email: string;
  industry: string;
  status: 'onboarding' | 'active' | 'paused' | 'archived';
  brand_color: string;
  logo_url: string | null;
  notes: string;
  monthly_prompt_cap: number | null;
  monthly_page_cap: number | null;
  websites: Array<{ id: string; domain: string; business_name: string; last_crawled_at: string | null }>;
  created_at: string;
}

export interface TeamInvitationItem {
  id: string;
  invited_email: string;
  role: CommercialOrgRole;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  created_at: string;
}

export interface GeneratedReportSummary {
  id: string;
  website_id: string;
  title: string;
  date_range_start: string;
  date_range_end: string;
  white_label_brand: string;
  primary_color: string;
  logo_url: string | null;
  methodology_note: string;
  limitations_note: string;
  created_at: string;
  signedDownloadUrls?: {
    html: string;
    markdown: string;
    csv: string;
  };
}

export interface ScheduledReportItem {
  id: string;
  website_id: string;
  cadence: 'weekly' | 'biweekly' | 'monthly';
  recipient_emails: string[];
  is_active: boolean;
  next_run_at: string;
  last_sent_at: string | null;
  last_status: string | null;
}

export interface LocalLocationExtended extends LocalLocationItem {
  locationUrl?: string | null;
  primaryKeyword?: string | null;
  secondaryKeywords?: string[];
  localContentSummary?: string;
  uniquenessScore?: number;
  thinContentFlag?: boolean;
  duplicateContentFlag?: boolean;
  localRecommendations?: Array<{ severity: string; title: string; detail: string }>;
  lastAuditedAt?: string | null;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  rate_limit_per_min: number;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ApiRequestLogItem {
  id: string;
  api_key_id: string | null;
  method: string;
  endpoint: string;
  status_code: number;
  latency_ms: number;
  error_code: string | null;
  created_at: string;
}

export type NotificationCategory =
  | 'seo_alert'
  | 'ai_visibility_change'
  | 'citation_change'
  | 'crawl_failure'
  | 'gsc_anomaly'
  | 'quota_warning'
  | 'billing_event'
  | 'payment_failure'
  | 'integration_failure'
  | 'autopilot_approval'
  | 'autopilot_execution'
  | 'rollback_event'
  | 'scheduled_report';

export interface NotificationRecord {
  id: string;
  organization_id: string;
  website_id: string | null;
  category: NotificationCategory;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  action_url: string | null;
  is_read: boolean;
  email_status: string | null;
  created_at: string;
}

export interface NotificationPreferencesRecord {
  in_app_enabled: boolean;
  email_enabled: boolean;
  digest_frequency: 'off' | 'daily' | 'weekly';
  whatsapp_enabled: boolean;
  categories_json: Record<NotificationCategory, boolean>;
}

// ============================================================================
// PHASE 4: ADVANCED CONTENT INTELLIGENCE & CONTENT STUDIO TYPES
// ============================================================================

export type ContentStrategyRecommendationType =
  | 'new_pillar_page'
  | 'supporting_cluster_article'
  | 'comparison_page'
  | 'faq_aeo_expansion'
  | 'refresh_existing_page'
  | 'product_or_service_page'
  | 'tutorial_guide';

export interface ContentStrategyEvidenceSource {
  sourceType:
    | 'keyword_research'
    | 'keyword_cluster'
    | 'competitor_gap'
    | 'seo_finding'
    | 'ai_citation_opportunity'
    | 'crawled_page'
    | 'website_profile';
  sourceId?: string;
  label: string;
  detail: string;
}

export interface ContentStrategyRecommendation {
  id: string;
  campaign_id: string | null;
  recommendation_type: ContentStrategyRecommendationType;
  title: string;
  target_keyword: string;
  secondary_keywords: string[];
  cluster_name: string | null;
  search_intent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  recommended_format: ContentFormatType;
  target_url: string;
  priority_level: 'Critical' | 'High' | 'Medium' | 'Low';
  priority_score: number;
  rationale: string;
  evidence_sources_json: ContentStrategyEvidenceSource[];
  ai_provider: string;
  status: 'proposed' | 'brief_created' | 'scheduled' | 'in_progress' | 'completed' | 'dismissed';
  created_at: string;
}

export interface ContentBriefOutlineNode {
  level: 'H2' | 'H3';
  heading: string;
  notes: string;
  targetKeywords?: string[];
}

export interface ContentBriefRecord {
  id: string;
  strategy_plan_id: string | null;
  campaign_id: string | null;
  seo_title: string;
  slug: string;
  target_url: string;
  meta_description: string;
  search_intent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  primary_keyword: string;
  secondary_keywords: string[];
  h1: string;
  outline_json: ContentBriefOutlineNode[];
  questions_to_answer: string[];
  recommended_sections: string[];
  internal_linking_suggestions: Array<{ url: string; anchorText: string; reason: string }>;
  external_references_json: Array<{ label: string; guidance: string }>;
  schema_recommendations: Array<{ schemaType: string; reason: string }>;
  competitor_observations: string[];
  ai_citation_opportunities: string[];
  quality_requirements: string[];
  target_word_count: number;
  ai_provider: string;
  model_id: string;
  status: 'draft' | 'approved' | 'in_production' | 'completed' | 'archived';
  created_at: string;
  updated_at: string;
}

export interface ContentOptimizationCheck {
  id: string;
  category:
    | 'metadata'
    | 'headings'
    | 'keyword_coverage'
    | 'intent'
    | 'links'
    | 'images'
    | 'readability'
    | 'structure'
    | 'schema'
    | 'duplication';
  label: string;
  score: number;
  maxScore: number;
  status: 'pass' | 'warning' | 'fail';
  evidence: string;
  recommendation: string;
}

export interface ContentOptimizationRunRecord {
  id: string;
  draft_id: string | null;
  brief_id: string | null;
  target_url: string;
  primary_keyword: string;
  overall_score: number;
  sub_scores_json: Record<string, number>;
  checks_json: ContentOptimizationCheck[];
  keyword_density_pct: number;
  stuffing_warning: boolean;
  readability_grade: string;
  word_count: number;
  recommendations_json: Array<{ priority: 'High' | 'Medium' | 'Low'; title: string; action: string }>;
  duplicate_risk_json: {
    hasOverlap: boolean;
    overlappingUrls: Array<{ url: string; overlapScore: number; reason: string }>;
  };
  created_at: string;
}

export interface ContentCampaignRecord {
  id: string;
  name: string;
  objective: string;
  target_audience: string;
  primary_topic: string;
  start_date: string | null;
  end_date: string | null;
  status: 'planned' | 'active' | 'paused' | 'completed' | 'archived';
  created_at: string;
}

export interface ContentCalendarItemRecord {
  id: string;
  campaign_id: string | null;
  brief_id: string | null;
  draft_id: string | null;
  title: string;
  topic: string;
  target_keyword: string | null;
  target_url: string;
  assignee_user_id: string | null;
  assignee_email: string | null;
  workflow_state: 'planned' | 'drafting' | 'review' | 'approved' | 'published';
  scheduled_publish_at: string | null;
  due_at: string | null;
  published_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ContentApprovalRecord {
  id: string;
  draft_id: string;
  version_number: number;
  decision: 'submitted_for_review' | 'approved' | 'changes_requested' | 'rejected';
  comment: string;
  actor_user_id: string | null;
  actor_email: string | null;
  created_at: string;
}

export interface ContentPublishingJobRecord {
  id: string;
  draft_id: string;
  integration_id: string | null;
  provider: 'wordpress' | 'webflow' | 'shopify' | 'custom_cms' | 'webhook';
  target_status: 'draft' | 'scheduled' | 'publish';
  scheduled_for: string | null;
  job_status: 'queued' | 'publishing' | 'published' | 'draft_pushed' | 'scheduled' | 'failed' | 'retry_scheduled';
  approved_by: string;
  approved_at: string;
  remote_post_id: string | null;
  remote_url: string | null;
  http_status: number | null;
  attempt_count: number;
  max_attempts: number;
  error_message: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentPerformanceRow {
  draftId: string | null;
  title: string;
  targetUrl: string;
  status: string;
  gscAvailable: boolean;
  ga4Available: boolean;
  indexAvailable: boolean;
  aiCitationsAvailable: boolean;
  impressions: number | null;
  clicks: number | null;
  ctr: number | null;
  avgPosition: number | null;
  organicSessions: number | null;
  indexedStatus: string;
  aiCitationCount: number;
  optimizationScore: number | null;
  provenanceNotes: string[];
  measuredAt: string | null;
}

// ============================================================================
// PHASE 5: AUTOPILOT & INTELLIGENT GROWTH AUTOMATION TYPES
// ============================================================================

export type AutomationTriggerType =
  | 'critical_seo_finding'
  | 'technical_score_drop'
  | 'robots_sitemap_change'
  | 'keyword_opportunity_detected'
  | 'ranking_drop'
  | 'competitor_citation_gain'
  | 'brand_mention_drop'
  | 'content_draft_approved'
  | 'outdated_content'
  | 'missing_internal_links'
  | 'publishing_failure';

export type AutomationConditionOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'in'
  | 'exists';

export interface AutoPilotRuleConditionRecord {
  id?: string;
  field_path: string;
  operator: AutomationConditionOperator;
  comparison_value: unknown;
  logical_group: 'AND' | 'OR';
  sort_order: number;
}

export interface AutoPilotRuleActionSpec {
  action_type: AutoPilotActionType;
  config?: Record<string, unknown>;
}

export interface AutoPilotRuleRecord {
  id: string;
  organization_id: string;
  website_id: string | null;
  name: string;
  description: string;
  template_key: string | null;
  engine_scope: AutomationEngineScope;
  trigger_type: AutomationTriggerType;
  trigger_config: Record<string, unknown>;
  actions_json: AutoPilotRuleActionSpec[];
  conditions: AutoPilotRuleConditionRecord[];
  frequency: 'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual';
  priority: number;
  requires_approval: boolean;
  max_executions_per_day: number;
  cooldown_minutes: number;
  status: 'active' | 'paused' | 'disabled';
  last_evaluated_at: string | null;
  last_triggered_at: string | null;
  execution_count: number;
  created_at: string;
  updated_at: string;
}

export interface AutomationMonitoringEventRecord {
  id: string;
  organization_id: string;
  website_id: string;
  engine: AutomationEngineScope;
  event_type: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  entity_type: string | null;
  entity_id: string | null;
  title: string;
  summary: string;
  evidence_json: Record<string, unknown>;
  dedupe_key: string | null;
  detected_at: string;
}

export interface AutomationApprovalRecord {
  id: string;
  autopilot_action_id: string;
  decision: 'submitted' | 'approved' | 'rejected' | 'changes_requested' | 'cancelled';
  reason: string | null;
  proposed_diff_snapshot: unknown[];
  evidence_snapshot: unknown[];
  actor_user_id: string | null;
  actor_role: string | null;
  created_at: string;
}

export interface BackgroundJobAttemptRecord {
  id: string;
  job_id: string;
  attempt_number: number;
  worker_id: string | null;
  status: 'started' | 'completed' | 'failed' | 'lease_expired' | 'cancelled';
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
}

export interface BackgroundJobRecord {
  id: string;
  organization_id: string | null;
  website_id: string | null;
  rule_id: string | null;
  job_type: string;
  payload: Record<string, unknown>;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'dead_letter';
  priority: number;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  locked_at: string | null;
  lease_expires_at: string | null;
  heartbeat_at: string | null;
  run_after: string;
  started_at: string | null;
  completed_at: string | null;
  dead_lettered_at: string | null;
  cancelled_at: string | null;
  last_error: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
  recent_attempts?: BackgroundJobAttemptRecord[];
}

export interface GlobalKillSwitchState {
  organizationKillSwitchActive: boolean;
  organizationKillSwitchReason: string | null;
  organizationKillSwitchAt: string | null;
  organizationGlobalEnabled: boolean;
  websiteEmergencyStopActive: boolean;
  websiteEmergencyStopReason: string | null;
  websiteEmergencyStopAt: string | null;
  effectiveKillSwitchActive: boolean;
}

export interface AutomationInsightsSummary {
  measuredMetrics: {
    totalActions: number;
    completedActions: number;
    failedActions: number;
    pendingApprovals: number;
    activeRulesCount: number;
    totalRulesCount: number;
    totalMonitoringEvents: number;
    queuedJobsCount: number;
    runningJobsCount: number;
    deadLetterJobsCount: number;
    failedJobsCount: number;
  };
  estimatedImpact: {
    estimatedMinutesSaved: number;
    isEstimate: true;
    methodologyNote: string;
  };
  actionsByEngine: Array<{ engine: string; count: number; completed: number; failed: number }>;
  runsOverTime: Array<{ date: string; succeeded: number; failed: number }>;
  commonIssuesDetected: Array<{ title: string; engine: string; severity: string; count: number }>;
  latestEvents: AutomationMonitoringEventRecord[];
}

