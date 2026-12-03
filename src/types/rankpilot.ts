export type NavSectionId =
  | 'overview'
  | 'seo-engine'
  | 'seo-strategy'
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
  | 'billing'
  | 'settings';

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
}

export interface PlatformShare {
  name: string;
  percent: number;
  barColorClass: string;
}

export interface CompetitorRow {
  domain: string;
  isSelf?: boolean;
  google: string;
  aiRate: string;
  local: string;
  schemaCoverage: string;
  domainAuthority: number;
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

export interface WebsiteProfile {
  id: string;
  orgId: string;
  domain: string;
  businessName: string;
  industry: string;
  regionLabel: string;
  isLiveConnected: boolean;
  lastCrawledAt?: string | null;
  latestCrawlJob?: LiveCrawlJobSummary | null;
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

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: 'Owner' | 'Admin' | 'Editor' | 'Viewer';
  isAuthenticated: boolean;
  authMode: 'demo' | 'email' | 'oauth';
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: 'Owner' | 'Admin' | 'Editor' | 'Viewer';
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

export interface ContentDraftItem {
  id: string;
  title?: string;
  topic: string;
  format:
    | 'FAQPage Schema'
    | 'AEO Direct Answer'
    | 'SEO Page Brief'
    | 'SEO Article'
    | 'Landing Page Copy'
    | 'Landing Page Optimization'
    | 'Product Description'
    | 'FAQ Block'
    | 'Meta Tags'
    | 'Content Refresh';
  targetUrl: string;
  targetKeyword?: string;
  searchIntent?: string;
  score: number;
  wordCount: number;
  body: string;
  status?: 'draft' | 'approved' | 'archived';
  currentVersion?: number;
  metadata?: {
    metaTitle?: string;
    metaDescription?: string;
    suggestedHeadings?: string[];
    internalLinkTargets?: string[];
    usedVerifiedFactKeys?: string[];
  };
  createdAt: string;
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

export type CrawlJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface LiveCrawlJobSummary {
  id: string;
  status: CrawlJobStatus;
  pages_discovered: number;
  pages_crawled: number;
  pages_queued: number;
  errors_count: number;
  technical_score: number | null;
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


