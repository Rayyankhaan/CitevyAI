'use client';

import React, { useState } from 'react';
import type { AutoPilotRuleTemplateClient } from '@/src/services/cmsPublisher';
import type {
  AutoPilotActionType,
  AutoPilotRuleRecord,
  AutomationConditionOperator,
  AutomationEngineScope,
  AutomationTriggerType,
} from '@/src/types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

const TRIGGER_OPTIONS: Array<{ value: AutomationTriggerType; label: string; scope: AutomationEngineScope }> = [
  { value: 'critical_seo_finding', label: 'Critical SEO Finding Detected', scope: 'seo' },
  { value: 'technical_score_drop', label: 'Technical SEO Score Drop', scope: 'seo' },
  { value: 'robots_sitemap_change', label: 'Robots.txt / Sitemap Alert', scope: 'seo' },
  { value: 'keyword_opportunity_detected', label: 'Keyword Opportunity Detected', scope: 'keywords' },
  { value: 'ranking_drop', label: 'Tracked Ranking Drop', scope: 'keywords' },
  { value: 'competitor_citation_gain', label: 'Competitor AI Citation Gap', scope: 'ai_visibility' },
  { value: 'brand_mention_drop', label: 'AI Brand Mention Drop', scope: 'ai_visibility' },
  { value: 'content_draft_approved', label: 'Content Draft Approved', scope: 'content' },
  { value: 'outdated_content', label: 'Outdated Content Detected', scope: 'content' },
  { value: 'missing_internal_links', label: 'Missing Internal Links', scope: 'content' },
  { value: 'publishing_failure', label: 'CMS Publishing Failure', scope: 'system' },
];

const ACTION_OPTIONS: Array<{ value: AutoPilotActionType; label: string }> = [
  { value: 'create_recommendation', label: 'Create Recommendation' },
  { value: 'create_content_brief', label: 'Create Content Brief' },
  { value: 'generate_content_draft', label: 'Generate Content Draft (AI)' },
  { value: 'create_citation_opportunity', label: 'Create AI Citation Opportunity' },
  { value: 'create_notification', label: 'Create Workspace Notification' },
  { value: 'schedule_content', label: 'Schedule in Content Calendar' },
  { value: 'publish_cms_content', label: 'Stage CMS Content Publish' },
  { value: 'trigger_recrawl', label: 'Trigger Website Re-Crawl' },
  { value: 'generate_report', label: 'Queue Executive Report' },
];

const OPERATOR_OPTIONS: Array<{ value: AutomationConditionOperator; label: string }> = [
  { value: 'eq', label: 'Equals' },
  { value: 'neq', label: 'Not Equals' },
  { value: 'gte', label: '>=' },
  { value: 'gt', label: '>' },
  { value: 'lte', label: '<=' },
  { value: 'lt', label: '<' },
  { value: 'contains', label: 'Contains' },
  { value: 'in', label: 'In List (comma-sep)' },
  { value: 'exists', label: 'Exists' },
];

export const RulesBuilderTab: React.FC<{
  rules: AutoPilotRuleRecord[];
  templates: AutoPilotRuleTemplateClient[];
  busy: boolean;
  onCreateRule: (payload: {
    name: string;
    description?: string;
    templateKey?: string | null;
    engineScope: AutomationEngineScope;
    triggerType: AutomationTriggerType;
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
  }) => Promise<void>;
  onToggleRuleStatus: (rule: AutoPilotRuleRecord) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
}> = ({ rules, templates, busy, onCreateRule, onToggleRuleStatus, onDeleteRule }) => {
  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationTriggerType>('critical_seo_finding');
  const [actionType, setActionType] = useState<AutoPilotActionType>('create_recommendation');
  const [frequency, setFrequency] = useState<'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual'>('daily');
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [cooldownMinutes, setCooldownMinutes] = useState(60);
  const [maxPerDay, setMaxPerDay] = useState(10);
  const [conditions, setConditions] = useState<
    Array<{
      fieldPath: string;
      operator: AutomationConditionOperator;
      comparisonValue: string;
      logicalGroup: 'AND' | 'OR';
    }>
  >([{ fieldPath: 'severity', operator: 'in', comparisonValue: 'critical,high', logicalGroup: 'AND' }]);

  const installedTemplateKeys = new Set(rules.map((r) => r.template_key).filter(Boolean));

  const handleInstallTemplate = async (tpl: AutoPilotRuleTemplateClient) => {
    await onCreateRule({
      name: tpl.name,
      description: tpl.description,
      templateKey: tpl.templateKey,
      engineScope: tpl.engineScope,
      triggerType: tpl.triggerType,
      actions: tpl.actions,
      conditions: tpl.conditions,
      frequency: tpl.frequency,
      priority: tpl.priority,
      requiresApproval: tpl.requiresApproval,
      maxExecutionsPerDay: tpl.maxExecutionsPerDay,
      cooldownMinutes: tpl.cooldownMinutes,
    });
  };

  const handleSubmitCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const triggerMeta = TRIGGER_OPTIONS.find((t) => t.value === triggerType);

    const parsedConditions = conditions
      .filter((c) => c.fieldPath.trim().length > 0)
      .map((c) => {
        let comparisonValue: unknown = c.comparisonValue;
        if (c.operator === 'in') {
          comparisonValue = c.comparisonValue.split(',').map((s) => s.trim()).filter(Boolean);
        } else if (c.operator === 'exists') {
          comparisonValue = c.comparisonValue.trim().toLowerCase() !== 'false';
        } else if (['gt', 'gte', 'lt', 'lte'].includes(c.operator) && !Number.isNaN(Number(c.comparisonValue))) {
          comparisonValue = Number(c.comparisonValue);
        }
        return {
          fieldPath: c.fieldPath.trim(),
          operator: c.operator,
          comparisonValue,
          logicalGroup: c.logicalGroup,
        };
      });

    await onCreateRule({
      name: name.trim(),
      description: description.trim(),
      engineScope: triggerMeta?.scope ?? 'seo',
      triggerType,
      actions: [{ actionType, config: {} }],
      conditions: parsedConditions,
      frequency,
      priority: 70,
      requiresApproval,
      maxExecutionsPerDay: maxPerDay,
      cooldownMinutes,
    });
    setName('');
    setDescription('');
    setShowBuilder(false);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--text)]">
            Automation Rules ({rules.length})
          </h2>
          <p className="text-[12px] text-[var(--muted)]">
            Event-driven workflows with AND/OR conditions, cooldown windows, daily caps, and mandatory approval gates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="h-9 px-3.5 rounded-[9px] rp-btn-primary text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <FigmaIcon name="spark" size={14} />
          <span>{showBuilder ? 'Close Rule Builder' : 'New Custom Rule'}</span>
        </button>
      </div>

      {/* Custom Rule Builder */}
      {showBuilder && (
        <form onSubmit={handleSubmitCustomRule} className="glass-card p-5 flex flex-col gap-4 border-[rgba(82,120,255,0.45)]">
          <h3 className="text-[14.5px] font-semibold text-[var(--text)]">Create Custom Automation Rule</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Rule Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Escalate Critical Schema Findings"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Trigger Event</label>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as AutomationTriggerType)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              >
                {TRIGGER_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    [{t.scope.toUpperCase()}] {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what this automation rule monitors and creates..."
              className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
          </div>

          {/* AND/OR Conditions */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--muted-2)]">
                Trigger Conditions (AND / OR)
              </span>
              <button
                type="button"
                onClick={() =>
                  setConditions((prev) => [
                    ...prev,
                    { fieldPath: 'evidence_json.dropPoints', operator: 'gte', comparisonValue: '5', logicalGroup: 'AND' },
                  ])
                }
                className="text-[11.5px] font-semibold text-[#8da6ff] hover:underline"
              >
                + Add Condition
              </button>
            </div>
            {conditions.map((cond, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                {idx > 0 ? (
                  <select
                    value={cond.logicalGroup}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, logicalGroup: e.target.value as 'AND' | 'OR' } : c
                        )
                      )
                    }
                    className="col-span-2 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px]"
                  >
                    <option value="AND">AND</option>
                    <option value="OR">OR</option>
                  </select>
                ) : (
                  <span className="col-span-2 text-[11px] font-mono text-[var(--muted)] px-2">WHEN</span>
                )}
                <input
                  type="text"
                  value={cond.fieldPath}
                  onChange={(e) =>
                    setConditions((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, fieldPath: e.target.value } : c))
                    )
                  }
                  placeholder="severity or evidence_json.dropPoints"
                  className="col-span-4 h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px]"
                />
                <select
                  value={cond.operator}
                  onChange={(e) =>
                    setConditions((prev) =>
                      prev.map((c, i) =>
                        i === idx ? { ...c, operator: e.target.value as AutomationConditionOperator } : c
                      )
                    )
                  }
                  className="col-span-3 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px]"
                >
                  {OPERATOR_OPTIONS.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={cond.comparisonValue}
                  onChange={(e) =>
                    setConditions((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, comparisonValue: e.target.value } : c))
                    )
                  }
                  placeholder="value"
                  className="col-span-2 h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px]"
                />
                <button
                  type="button"
                  onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-[11px] text-[#fca5a5] hover:underline"
                >
                  Del
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--line)]">
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Action</label>
              <select
                value={actionType}
                onChange={(e) => setActionType(e.target.value as AutoPilotActionType)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px]"
              >
                {ACTION_OPTIONS.map((act) => (
                  <option key={act.value} value={act.value}>
                    {act.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Frequency</label>
              <select
                value={frequency}
                onChange={(e) =>
                  setFrequency(e.target.value as 'realtime' | 'hourly' | 'daily' | 'weekly' | 'manual')
                }
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px]"
              >
                <option value="realtime">Realtime</option>
                <option value="hourly">Hourly</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Cooldown (min)</label>
              <input
                type="number"
                min={0}
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">Max Runs / Day</label>
              <input
                type="number"
                min={1}
                value={maxPerDay}
                onChange={(e) => setMaxPerDay(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="w-4 h-4 accent-[#5278ff]"
              />
              <span>Require human approval before executing action</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
            >
              Save Automation Rule
            </button>
          </div>
        </form>
      )}

      {/* Active & Paused Rules */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {rules.map((rule) => (
          <article key={rule.id} className="glass-card p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                    rule.status === 'active'
                      ? 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]'
                      : 'bg-[var(--glass)] text-[var(--muted)] border border-[var(--line)]'
                  }`}
                >
                  {rule.status.toUpperCase()}
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[10.5px] text-[#8da6ff]">
                  {rule.engine_scope}
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[10.5px] text-[var(--muted)]">
                  {rule.requires_approval ? 'Approval Required' : 'Auto Safe'}
                </span>
              </div>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                {rule.execution_count} runs
              </span>
            </div>

            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text)]">{rule.name}</h3>
              {rule.description && (
                <p className="mt-1 text-[12px] text-[var(--muted)] leading-relaxed">{rule.description}</p>
              )}
            </div>

            <div className="text-[11px] font-mono text-[var(--muted-2)] flex flex-wrap gap-2">
              <span>Trigger: {rule.trigger_type}</span>
              <span>·</span>
              <span>Actions: {rule.actions_json.map((a) => a.action_type).join(', ')}</span>
              <span>·</span>
              <span className="tabular-nums">Cooldown: {rule.cooldown_minutes}m · Cap: {rule.max_executions_per_day}/day</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--line)]">
              <button
                type="button"
                disabled={busy}
                onClick={() => onToggleRuleStatus(rule)}
                className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold whitespace-nowrap"
              >
                {rule.status === 'active' ? 'Pause Rule' : 'Activate Rule'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDeleteRule(rule.id)}
                className="h-8 px-3 rounded-lg border border-[rgba(239,68,68,0.4)] text-[#fca5a5] text-[11.5px] font-semibold whitespace-nowrap"
              >
                Delete
              </button>
            </div>
          </article>
        ))}

        {rules.length === 0 && (
          <div className="md:col-span-2 glass-card p-6 text-center text-[12.5px] text-[var(--muted)]">
            No custom or installed rules yet. Install a recommended template below or create a custom rule above.
          </div>
        )}
      </div>

      {/* Template Library */}
      <div className="flex flex-col gap-3 pt-2">
        <div>
          <h3 className="text-[14.5px] font-semibold text-[var(--text)]">
            Pre-Built Growth Rule Templates
          </h3>
          <p className="text-[12px] text-[var(--muted)]">
            Install production-safe rules in one click with built-in cooldowns and approval protection.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {templates.map((tpl) => {
            const installed = installedTemplateKeys.has(tpl.templateKey);
            return (
              <div key={tpl.templateKey} className="glass-card p-4 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[10px] text-[#8da6ff] uppercase">
                      {tpl.engineScope}
                    </span>
                    <span className="text-[10.5px] text-[var(--muted-2)] tabular-nums">
                      {tpl.frequency} · {tpl.cooldownMinutes}m cooldown
                    </span>
                  </div>
                  <h4 className="text-[13.5px] font-semibold text-[var(--text)]">{tpl.name}</h4>
                  <p className="text-[11.5px] text-[var(--muted)] leading-relaxed">{tpl.description}</p>
                </div>
                <button
                  type="button"
                  disabled={busy || installed}
                  onClick={() => handleInstallTemplate(tpl)}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold disabled:opacity-50 whitespace-nowrap"
                >
                  {installed ? 'Installed' : 'Install Rule Template'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
