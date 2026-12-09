import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrgRole } from '@/src/server/authContext';
import type {
  AutoPilotActionType,
  AutoPilotRuleActionSpec,
  AutoPilotRuleConditionRecord,
  AutoPilotRuleRecord,
  AutomationConditionOperator,
  AutomationEngineScope,
  AutomationMonitoringEventRecord,
  AutomationTriggerType,
  LiveAutoPilotActionRecord,
} from '@/src/types/rankpilot';
import {
  executeAutoPilotAction,
  isInternalWorkflowActionType,
  stageAutoPilotAction,
  transitionAutoPilotApproval,
} from './executionService';
import { getKillSwitchState, getOrInitSafetyPolicy } from './safetyService';

export interface AutoPilotRuleTemplate {
  templateKey: string;
  name: string;
  description: string;
  engineScope: AutomationEngineScope;
  triggerType: AutomationTriggerType;
  frequency: 'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual';
  priority: number;
  requiresApproval: boolean;
  maxExecutionsPerDay: number;
  cooldownMinutes: number;
  conditions: Array<{
    fieldPath: string;
    operator: AutomationConditionOperator;
    comparisonValue: unknown;
    logicalGroup: 'AND' | 'OR';
  }>;
  actions: Array<{
    actionType: AutoPilotActionType;
    config: Record<string, unknown>;
  }>;
}

export const AUTOPILOT_RULE_TEMPLATES: AutoPilotRuleTemplate[] = [
  {
    templateKey: 'seo_critical_finding_notify',
    name: 'Critical SEO Finding → Recommendation & Alert',
    description:
      'When a critical technical SEO finding is detected during crawling, create an actionable recommendation and workspace notification.',
    engineScope: 'seo',
    triggerType: 'critical_seo_finding',
    frequency: 'daily',
    priority: 90,
    requiresApproval: false,
    maxExecutionsPerDay: 15,
    cooldownMinutes: 120,
    conditions: [
      { fieldPath: 'severity', operator: 'in', comparisonValue: ['critical', 'high'], logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_recommendation', config: { engine: 'SEO', effort: 'Medium' } },
      { actionType: 'create_notification', config: { severity: 'critical' } },
    ],
  },
  {
    templateKey: 'seo_score_drop_recrawl',
    name: 'Technical Score Drop → Alert & Re-Crawl',
    description:
      'Detects technical SEO score drops of 5+ points compared to the prior crawl and queues a diagnostic re-crawl for approval.',
    engineScope: 'seo',
    triggerType: 'technical_score_drop',
    frequency: 'daily',
    priority: 85,
    requiresApproval: true,
    maxExecutionsPerDay: 4,
    cooldownMinutes: 360,
    conditions: [
      { fieldPath: 'evidence_json.dropPoints', operator: 'gte', comparisonValue: 5, logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_notification', config: { severity: 'warning' } },
      { actionType: 'trigger_recrawl', config: {} },
    ],
  },
  {
    templateKey: 'keyword_opportunity_brief',
    name: 'High-Intent Keyword Opportunity → Content Brief',
    description:
      'Turns newly discovered high-intent keyword gaps into structured Content Studio briefs staged for editor approval.',
    engineScope: 'keywords',
    triggerType: 'keyword_opportunity_detected',
    frequency: 'daily',
    priority: 75,
    requiresApproval: true,
    maxExecutionsPerDay: 10,
    cooldownMinutes: 240,
    conditions: [
      { fieldPath: 'evidence_json.keyword', operator: 'exists', comparisonValue: true, logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_recommendation', config: { engine: 'SEO', effort: 'Medium' } },
      { actionType: 'create_content_brief', config: { searchIntent: 'Commercial' } },
    ],
  },
  {
    templateKey: 'ai_competitor_citation_opp',
    name: 'AI Competitor Citation → Answer Brief & Opportunity',
    description:
      'When AI answer engines cite a competitor without citing your brand, log an AI citation opportunity and prepare an AEO brief.',
    engineScope: 'ai_visibility',
    triggerType: 'competitor_citation_gain',
    frequency: 'daily',
    priority: 88,
    requiresApproval: true,
    maxExecutionsPerDay: 10,
    cooldownMinutes: 180,
    conditions: [
      { fieldPath: 'engine', operator: 'eq', comparisonValue: 'ai_visibility', logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_citation_opportunity', config: { priority: 'High' } },
      { actionType: 'create_content_brief', config: { searchIntent: 'Informational' } },
    ],
  },
  {
    templateKey: 'ai_brand_mention_drop',
    name: 'AI Brand Mention Drop → Visibility Alert',
    description:
      'Monitors AI visibility evaluation runs for brand mention rate drops >= 5% and alerts the team.',
    engineScope: 'ai_visibility',
    triggerType: 'brand_mention_drop',
    frequency: 'daily',
    priority: 85,
    requiresApproval: false,
    maxExecutionsPerDay: 5,
    cooldownMinutes: 720,
    conditions: [
      { fieldPath: 'evidence_json.dropPct', operator: 'gte', comparisonValue: 5, logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_notification', config: { severity: 'warning' } },
      { actionType: 'create_citation_opportunity', config: { priority: 'High' } },
    ],
  },
  {
    templateKey: 'content_approved_cms_stage',
    name: 'Approved Content Draft → Schedule & Stage CMS Push',
    description:
      'When a Content Studio draft is approved, schedules a calendar slot and stages CMS publishing for mandatory human sign-off.',
    engineScope: 'content',
    triggerType: 'content_draft_approved',
    frequency: 'hourly',
    priority: 80,
    requiresApproval: true,
    maxExecutionsPerDay: 10,
    cooldownMinutes: 60,
    conditions: [
      { fieldPath: 'evidence_json.draftId', operator: 'exists', comparisonValue: true, logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'schedule_content', config: {} },
      { actionType: 'publish_cms_content', config: { targetStatus: 'draft' } },
    ],
  },
  {
    templateKey: 'content_outdated_refresh',
    name: 'Outdated Content Detected → Refresh Recommendation',
    description:
      'Flags approved/published content older than 45 days so editorial teams can verify facts and refresh rankings.',
    engineScope: 'content',
    triggerType: 'outdated_content',
    frequency: 'weekly',
    priority: 60,
    requiresApproval: true,
    maxExecutionsPerDay: 10,
    cooldownMinutes: 1440,
    conditions: [
      { fieldPath: 'evidence_json.ageDays', operator: 'gte', comparisonValue: 45, logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_recommendation', config: { engine: 'GEO', effort: 'Low' } },
    ],
  },
  {
    templateKey: 'system_publish_failure_alert',
    name: 'CMS Publishing Failure → Immediate Ops Alert',
    description:
      'Alerts workspace owners immediately whenever a Content Studio or AutoPilot CMS deployment fails.',
    engineScope: 'system',
    triggerType: 'publishing_failure',
    frequency: 'realtime',
    priority: 95,
    requiresApproval: false,
    maxExecutionsPerDay: 20,
    cooldownMinutes: 15,
    conditions: [
      { fieldPath: 'engine', operator: 'eq', comparisonValue: 'system', logicalGroup: 'AND' },
    ],
    actions: [
      { actionType: 'create_notification', config: { severity: 'critical' } },
    ],
  },
];

function readFieldPath(obj: Record<string, unknown>, fieldPath: string): unknown {
  const parts = fieldPath.split('.').map((p) => p.trim()).filter(Boolean);
  let cursor: unknown = obj;
  for (const part of parts) {
    if (cursor && typeof cursor === 'object' && !Array.isArray(cursor)) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cursor;
}

export function evaluateSingleCondition(
  condition: Pick<AutoPilotRuleConditionRecord, 'field_path' | 'operator' | 'comparison_value'>,
  context: Record<string, unknown>
): boolean {
  const actual = readFieldPath(context, condition.field_path);
  const expected = condition.comparison_value;

  switch (condition.operator) {
    case 'exists': {
      const wantExists = expected !== false;
      const doesExist =
        actual !== undefined &&
        actual !== null &&
        !(typeof actual === 'string' && actual.trim() === '');
      return wantExists ? doesExist : !doesExist;
    }
    case 'eq':
      return actual === expected || String(actual ?? '').toLowerCase() === String(expected ?? '').toLowerCase();
    case 'neq':
      return actual !== expected && String(actual ?? '').toLowerCase() !== String(expected ?? '').toLowerCase();
    case 'gt': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'gte': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a >= b;
    }
    case 'lt': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    case 'lte': {
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a <= b;
    }
    case 'contains': {
      if (Array.isArray(actual)) {
        return actual.some((item) => String(item).toLowerCase() === String(expected ?? '').toLowerCase());
      }
      if (typeof actual === 'string') {
        return actual.toLowerCase().includes(String(expected ?? '').toLowerCase());
      }
      return false;
    }
    case 'in': {
      const list = Array.isArray(expected)
        ? expected
        : typeof expected === 'string'
        ? expected.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      return list.some(
        (item) => item === actual || String(item).toLowerCase() === String(actual ?? '').toLowerCase()
      );
    }
    default:
      return false;
  }
}

/**
 * Evaluates conditions split cleanly into OR-separated AND-groups.
 * Example: [A(AND), B(AND), C(OR), D(AND)] => (A && B) || (C && D)
 */
export function evaluateRuleConditions(
  conditions: Array<Pick<AutoPilotRuleConditionRecord, 'field_path' | 'operator' | 'comparison_value' | 'logical_group'>>,
  context: Record<string, unknown>
): boolean {
  if (!conditions || conditions.length === 0) return true;

  const orGroups: Array<typeof conditions> = [[]];
  for (let i = 0; i < conditions.length; i += 1) {
    const cond = conditions[i];
    if (i > 0 && cond.logical_group === 'OR') {
      orGroups.push([cond]);
    } else {
      orGroups[orGroups.length - 1].push(cond);
    }
  }

  return orGroups.some((group) => group.every((cond) => evaluateSingleCondition(cond, context)));
}

export function doesEventMatchRuleTrigger(
  rule: Pick<AutoPilotRuleRecord, 'trigger_type' | 'engine_scope'>,
  event: Pick<AutomationMonitoringEventRecord, 'event_type' | 'engine'>
): boolean {
  if (event.event_type === rule.trigger_type) return true;
  const triggerAliases: Record<AutomationTriggerType, string[]> = {
    critical_seo_finding: ['critical_seo_finding', 'seo_finding_critical'],
    technical_score_drop: ['technical_score_drop'],
    robots_sitemap_change: ['robots_sitemap_change'],
    keyword_opportunity_detected: ['keyword_opportunity_detected', 'content_gap_found'],
    ranking_drop: ['ranking_drop'],
    competitor_citation_gain: ['competitor_citation_gain'],
    brand_mention_drop: ['brand_mention_drop'],
    content_draft_approved: ['content_draft_approved'],
    outdated_content: ['outdated_content'],
    missing_internal_links: ['missing_internal_links'],
    publishing_failure: ['publishing_failure'],
  };
  return (triggerAliases[rule.trigger_type] ?? [rule.trigger_type]).includes(event.event_type);
}

function mapRuleRows(
  ruleRows: Record<string, unknown>[],
  conditionRows: Record<string, unknown>[]
): AutoPilotRuleRecord[] {
  const condsByRule = new Map<string, AutoPilotRuleConditionRecord[]>();
  for (const row of conditionRows) {
    const ruleId = String(row.rule_id);
    const list = condsByRule.get(ruleId) ?? [];
    list.push({
      id: row.id ? String(row.id) : undefined,
      field_path: String(row.field_path),
      operator: row.operator as AutomationConditionOperator,
      comparison_value: row.comparison_value,
      logical_group: (row.logical_group === 'OR' ? 'OR' : 'AND') as 'AND' | 'OR',
      sort_order: Number(row.sort_order ?? list.length),
    });
    condsByRule.set(ruleId, list);
  }

  return ruleRows.map((row) => ({
    id: String(row.id),
    organization_id: String(row.organization_id),
    website_id: row.website_id ? String(row.website_id) : null,
    name: String(row.name),
    description: String(row.description ?? ''),
    template_key: row.template_key ? String(row.template_key) : null,
    engine_scope: row.engine_scope as AutomationEngineScope,
    trigger_type: row.trigger_type as AutomationTriggerType,
    trigger_config:
      row.trigger_config && typeof row.trigger_config === 'object'
        ? (row.trigger_config as Record<string, unknown>)
        : {},
    actions_json: Array.isArray(row.actions_json)
      ? (row.actions_json as AutoPilotRuleActionSpec[])
      : [],
    conditions: condsByRule.get(String(row.id)) ?? [],
    frequency: (row.frequency ?? 'daily') as AutoPilotRuleRecord['frequency'],
    priority: Number(row.priority ?? 50),
    requires_approval: Boolean(row.requires_approval ?? true),
    max_executions_per_day: Number(row.max_executions_per_day ?? 10),
    cooldown_minutes: Number(row.cooldown_minutes ?? 60),
    status: (row.status ?? 'active') as AutoPilotRuleRecord['status'],
    last_evaluated_at: row.last_evaluated_at ? String(row.last_evaluated_at) : null,
    last_triggered_at: row.last_triggered_at ? String(row.last_triggered_at) : null,
    execution_count: Number(row.execution_count ?? 0),
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? new Date().toISOString()),
  }));
}

export async function listAutoPilotRules(
  supabase: SupabaseClient,
  organizationId: string,
  websiteId?: string
): Promise<AutoPilotRuleRecord[]> {
  let query = supabase
    .from('autopilot_rules')
    .select('*')
    .eq('organization_id', organizationId)
    .order('priority', { ascending: false })
    .order('created_at', { ascending: false });

  if (websiteId) {
    query = query.or(`website_id.eq.${websiteId},website_id.is.null`);
  }

  const [{ data: rules }, { data: conds }] = await Promise.all([
    query,
    supabase
      .from('autopilot_rule_conditions')
      .select('*')
      .eq('organization_id', organizationId)
      .order('sort_order', { ascending: true }),
  ]);

  return mapRuleRows(
    (rules ?? []) as Record<string, unknown>[],
    (conds ?? []) as Record<string, unknown>[]
  );
}

export async function createAutoPilotRule(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string | null;
  actorUserId: string;
  name: string;
  description?: string;
  templateKey?: string | null;
  engineScope: AutomationEngineScope;
  triggerType: AutomationTriggerType;
  triggerConfig?: Record<string, unknown>;
  actions: Array<{ actionType: AutoPilotActionType; config?: Record<string, unknown> }>;
  conditions?: Array<{
    fieldPath: string;
    operator: AutomationConditionOperator;
    comparisonValue: unknown;
    logicalGroup?: 'AND' | 'OR';
  }>;
  frequency?: 'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual';
  priority?: number;
  requiresApproval?: boolean;
  maxExecutionsPerDay?: number;
  cooldownMinutes?: number;
  status?: 'active' | 'paused' | 'disabled';
}): Promise<AutoPilotRuleRecord> {
  const { data: created, error } = await params.supabase
    .from('autopilot_rules')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      name: params.name.trim(),
      description: params.description?.trim() ?? '',
      template_key: params.templateKey ?? null,
      engine_scope: params.engineScope,
      trigger_type: params.triggerType,
      trigger_config: params.triggerConfig ?? {},
      actions_json: params.actions.map((a) => ({
        action_type: a.actionType,
        config: a.config ?? {},
      })),
      frequency: params.frequency ?? 'daily',
      priority: params.priority ?? 60,
      requires_approval: params.requiresApproval ?? true,
      max_executions_per_day: params.maxExecutionsPerDay ?? 10,
      cooldown_minutes: params.cooldownMinutes ?? 60,
      status: params.status ?? 'active',
      created_by: params.actorUserId,
      updated_by: params.actorUserId,
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed creating AutoPilot rule.');
  }

  let condRows: Record<string, unknown>[] = [];
  if (params.conditions && params.conditions.length > 0) {
    const { data: insertedConds } = await params.supabase
      .from('autopilot_rule_conditions')
      .insert(
        params.conditions.map((c, idx) => ({
          organization_id: params.organizationId,
          rule_id: created.id,
          field_path: c.fieldPath,
          operator: c.operator,
          comparison_value: c.comparisonValue ?? null,
          logical_group: c.logicalGroup ?? 'AND',
          sort_order: idx,
        }))
      )
      .select('*');
    condRows = (insertedConds ?? []) as Record<string, unknown>[];
  }

  await params.supabase.from('audit_logs').insert({
    organization_id: params.organizationId,
    actor_user_id: params.actorUserId,
    event_type: 'autopilot.rule_created',
    resource_type: 'autopilot_rule',
    resource_id: created.id,
    metadata: {
      website_id: params.websiteId,
      name: params.name,
      trigger_type: params.triggerType,
      engine_scope: params.engineScope,
    },
  });

  return mapRuleRows([created as Record<string, unknown>], condRows)[0];
}

export async function updateAutoPilotRule(params: {
  supabase: SupabaseClient;
  organizationId: string;
  ruleId: string;
  actorUserId: string;
  patch: {
    name?: string;
    description?: string;
    status?: 'active' | 'paused' | 'disabled';
    frequency?: 'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual';
    priority?: number;
    requiresApproval?: boolean;
    maxExecutionsPerDay?: number;
    cooldownMinutes?: number;
    triggerConfig?: Record<string, unknown>;
    actions?: Array<{ actionType: AutoPilotActionType; config?: Record<string, unknown> }>;
    conditions?: Array<{
      fieldPath: string;
      operator: AutomationConditionOperator;
      comparisonValue: unknown;
      logicalGroup?: 'AND' | 'OR';
    }>;
  };
}): Promise<AutoPilotRuleRecord | null> {
  const updates: Record<string, unknown> = {
    updated_by: params.actorUserId,
  };
  if (params.patch.name !== undefined) updates.name = params.patch.name.trim();
  if (params.patch.description !== undefined) updates.description = params.patch.description.trim();
  if (params.patch.status !== undefined) updates.status = params.patch.status;
  if (params.patch.frequency !== undefined) updates.frequency = params.patch.frequency;
  if (params.patch.priority !== undefined) updates.priority = params.patch.priority;
  if (params.patch.requiresApproval !== undefined) {
    updates.requires_approval = params.patch.requiresApproval;
  }
  if (params.patch.maxExecutionsPerDay !== undefined) {
    updates.max_executions_per_day = params.patch.maxExecutionsPerDay;
  }
  if (params.patch.cooldownMinutes !== undefined) {
    updates.cooldown_minutes = params.patch.cooldownMinutes;
  }
  if (params.patch.triggerConfig !== undefined) updates.trigger_config = params.patch.triggerConfig;
  if (params.patch.actions !== undefined) {
    updates.actions_json = params.patch.actions.map((a) => ({
      action_type: a.actionType,
      config: a.config ?? {},
    }));
  }

  const { data: updated, error } = await params.supabase
    .from('autopilot_rules')
    .update(updates)
    .eq('id', params.ruleId)
    .eq('organization_id', params.organizationId)
    .select('*')
    .maybeSingle();

  if (error || !updated) return null;

  if (params.patch.conditions !== undefined) {
    await params.supabase
      .from('autopilot_rule_conditions')
      .delete()
      .eq('rule_id', params.ruleId)
      .eq('organization_id', params.organizationId);

    if (params.patch.conditions.length > 0) {
      await params.supabase.from('autopilot_rule_conditions').insert(
        params.patch.conditions.map((c, idx) => ({
          organization_id: params.organizationId,
          rule_id: params.ruleId,
          field_path: c.fieldPath,
          operator: c.operator,
          comparison_value: c.comparisonValue ?? null,
          logical_group: c.logicalGroup ?? 'AND',
          sort_order: idx,
        }))
      );
    }
  }

  const { data: conds } = await params.supabase
    .from('autopilot_rule_conditions')
    .select('*')
    .eq('rule_id', params.ruleId)
    .order('sort_order', { ascending: true });

  await params.supabase.from('audit_logs').insert({
    organization_id: params.organizationId,
    actor_user_id: params.actorUserId,
    event_type: 'autopilot.rule_updated',
    resource_type: 'autopilot_rule',
    resource_id: params.ruleId,
    metadata: { status: updated.status },
  });

  return mapRuleRows([updated as Record<string, unknown>], (conds ?? []) as Record<string, unknown>[])[0];
}

export async function deleteAutoPilotRule(params: {
  supabase: SupabaseClient;
  organizationId: string;
  ruleId: string;
  actorUserId: string;
}): Promise<boolean> {
  const { data: deleted, error } = await params.supabase
    .from('autopilot_rules')
    .delete()
    .eq('id', params.ruleId)
    .eq('organization_id', params.organizationId)
    .select('id')
    .maybeSingle();

  if (error || !deleted) return false;

  await params.supabase.from('audit_logs').insert({
    organization_id: params.organizationId,
    actor_user_id: params.actorUserId,
    event_type: 'autopilot.rule_deleted',
    resource_type: 'autopilot_rule',
    resource_id: params.ruleId,
    metadata: {},
  });

  return true;
}

const ALWAYS_REQUIRE_APPROVAL_ACTIONS = new Set<AutoPilotActionType>([
  'publish_cms_content',
  'cms_content_update',
  'landing_page_copy',
  'seo_metadata',
  'title_description',
  'canonical_change',
  'robots_directive',
  'json_ld_schema',
  'faq_content_update',
  'internal_linking',
]);

export async function evaluateRulesForEvents(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  events: AutomationMonitoringEventRecord[];
  actorUserId: string;
  actorRole?: OrgRole;
  nowMs?: number;
}): Promise<{
  blockedByKillSwitch: boolean;
  rulesEvaluated: number;
  triggeredActions: LiveAutoPilotActionRecord[];
  autoExecutedCount: number;
  skippedRules: Array<{ ruleId: string; ruleName: string; reason: string }>;
}> {
  const now = params.nowMs ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const [killSwitchState, safetyPolicy, allRules] = await Promise.all([
    getKillSwitchState(params.supabase, params.organizationId, params.websiteId),
    getOrInitSafetyPolicy(params.supabase, params.organizationId, params.websiteId),
    listAutoPilotRules(params.supabase, params.organizationId, params.websiteId),
  ]);

  if (killSwitchState.effectiveKillSwitchActive || safetyPolicy.automation_enabled === false) {
    return {
      blockedByKillSwitch: true,
      rulesEvaluated: 0,
      triggeredActions: [],
      autoExecutedCount: 0,
      skippedRules: [
        {
          ruleId: 'global',
          ruleName: 'Workspace Automation Gate',
          reason: killSwitchState.effectiveKillSwitchActive
            ? 'Global or Website Kill Switch is active.'
            : 'Workspace automation mode is paused.',
        },
      ],
    };
  }

  const activeRules = allRules.filter((r) => r.status === 'active');
  const triggeredActions: LiveAutoPilotActionRecord[] = [];
  const skippedRules: Array<{ ruleId: string; ruleName: string; reason: string }> = [];
  let autoExecutedCount = 0;

  const dayStartIso = new Date(new Date(now).setUTCHours(0, 0, 0, 0)).toISOString();

  for (const rule of activeRules) {
    await params.supabase
      .from('autopilot_rules')
      .update({ last_evaluated_at: nowIso })
      .eq('id', rule.id);

    // 1. Cooldown check
    if (rule.last_triggered_at && rule.cooldown_minutes > 0) {
      const lastMs = Date.parse(rule.last_triggered_at);
      if (Number.isFinite(lastMs) && now - lastMs < rule.cooldown_minutes * 60 * 1000) {
        skippedRules.push({
          ruleId: rule.id,
          ruleName: rule.name,
          reason: `In ${rule.cooldown_minutes}-minute cooldown window.`,
        });
        continue;
      }
    }

    // 2. Daily execution cap check
    const { count: ruleExecsToday } = await params.supabase
      .from('autopilot_executions')
      .select('id', { count: 'exact', head: true })
      .eq('rule_id', rule.id)
      .gte('created_at', dayStartIso);

    if ((ruleExecsToday ?? 0) >= rule.max_executions_per_day) {
      skippedRules.push({
        ruleId: rule.id,
        ruleName: rule.name,
        reason: `Daily rule limit (${rule.max_executions_per_day}/day) reached.`,
      });
      continue;
    }

    // 3. Match monitoring events + conditions
    const matchingEvents = params.events.filter((event) => {
      if (!doesEventMatchRuleTrigger(rule, event)) return false;
      const context: Record<string, unknown> = {
        engine: event.engine,
        event_type: event.event_type,
        severity: event.severity,
        entity_type: event.entity_type,
        entity_id: event.entity_id,
        title: event.title,
        summary: event.summary,
        evidence_json: event.evidence_json,
      };
      return evaluateRuleConditions(rule.conditions, context);
    });

    if (matchingEvents.length === 0) continue;

    let ruleTriggeredThisPass = false;
    for (const event of matchingEvents.slice(0, 2)) {
      const evidenceObj = (event.evidence_json ?? {}) as Record<string, unknown>;
      const targetUrl =
        typeof evidenceObj.targetUrl === 'string' && evidenceObj.targetUrl.trim()
          ? evidenceObj.targetUrl
          : '/';

      for (let specIdx = 0; specIdx < rule.actions_json.length; specIdx += 1) {
        const spec = rule.actions_json[specIdx];
        const actionType = spec.action_type;
        const idemKey = `rule-${rule.id}-${event.dedupe_key ?? event.id}-${specIdx}`;

        // Deduplicate against already-staged actions for this rule+event
        const { data: existingDup } = await params.supabase
          .from('autopilot_actions')
          .select('id')
          .eq('website_id', params.websiteId)
          .eq('idempotency_key', idemKey)
          .maybeSingle();

        if (existingDup) continue;

        const mustRequireApproval =
          rule.requires_approval ||
          safetyPolicy.require_approval ||
          ALWAYS_REQUIRE_APPROVAL_ACTIONS.has(actionType) ||
          !isInternalWorkflowActionType(actionType);

        const staged = await stageAutoPilotAction({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          domain: params.domain,
          actorUserId: params.actorUserId,
          actionType,
          title: `${rule.name}: ${event.title}`.slice(0, 175),
          description: event.summary,
          category: rule.engine_scope.toUpperCase(),
          impact: event.severity === 'critical' || event.severity === 'high' ? 'High Impact' : 'Medium Impact',
          confidence: 85,
          targetUrl,
          adapterProvider: 'manual_preview',
          evidence: [event.summary, `Triggered by rule "${rule.name}" (${rule.trigger_type})`],
          triggerEvidence: evidenceObj,
          proposedPayload: {
            ...(spec.config ?? {}),
            title: event.title,
            summary: event.summary,
            keyword: evidenceObj.keyword ?? evidenceObj.primaryKeyword,
            primaryKeyword: evidenceObj.keyword ?? evidenceObj.primaryKeyword,
            draftId: evidenceObj.draftId,
            provider: evidenceObj.provider,
          },
          initialState: 'AWAITING_APPROVAL',
          idempotencyKey: idemKey,
          expiresInDays: 14,
          ruleId: rule.id,
          approvalStatus: mustRequireApproval ? 'pending' : 'not_required',
          initiatingIdentity: 'automation_rule',
          initiatedByUserId: params.actorUserId,
        });

        triggeredActions.push(staged);
        ruleTriggeredThisPass = true;

        if (!mustRequireApproval && isInternalWorkflowActionType(actionType)) {
          const approved = await transitionAutoPilotApproval({
            supabase: params.supabase,
            actionId: staged.id,
            actorUserId: params.actorUserId,
            actorRole: params.actorRole ?? 'admin',
            decision: 'approve',
            reason: `Auto-approved non-destructive workflow under rule "${rule.name}".`,
          });

          if (approved.ok) {
            const executed = await executeAutoPilotAction({
              supabase: params.supabase,
              actionId: staged.id,
              actorUserId: params.actorUserId,
              actorRole: params.actorRole ?? 'admin',
              idempotencyKey: `autoexec-${staged.id}`,
            });
            if (executed.ok) {
              autoExecutedCount += 1;
            }
          }
        }
      }
    }

    if (ruleTriggeredThisPass) {
      await Promise.all([
        params.supabase
          .from('autopilot_rules')
          .update({
            last_triggered_at: nowIso,
            execution_count: rule.execution_count + 1,
          })
          .eq('id', rule.id),
        params.supabase.from('autopilot_executions').insert({
          organization_id: params.organizationId,
          website_id: params.websiteId,
          rule_id: rule.id,
          actor_user_id: params.actorUserId,
          execution_type: 'rule_trigger',
          response_summary: `Rule "${rule.name}" matched ${matchingEvents.length} monitoring event(s).`,
          succeeded: true,
          completed_at: nowIso,
        }),
      ]);
    }
  }

  return {
    blockedByKillSwitch: false,
    rulesEvaluated: activeRules.length,
    triggeredActions,
    autoExecutedCount,
    skippedRules,
  };
}
