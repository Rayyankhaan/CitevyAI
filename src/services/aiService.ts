import type { ContentDraftItem, ContentFormatType } from '../types/rankpilot';

export type ContentGenerationAction =
  | 'generate'
  | 'rewrite_section'
  | 'expand'
  | 'shorten'
  | 'improve_readability'
  | 'improve_coverage'
  | 'optimize_intent'
  | 'generate_faqs'
  | 'generate_metadata';

export interface GenerateArtifactInput {
  websiteId: string;
  domain: string;
  topic: string;
  format: ContentFormatType;
  targetUrl: string;
  targetKeyword?: string;
  searchIntent?: 'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational';
  instructions?: string;
  existingContent?: string;
  provider?: 'gemini' | 'openai' | 'anthropic';
  action?: ContentGenerationAction;
  draftId?: string;
  briefId?: string;
  sectionTarget?: string;
  tone?: string;
  audience?: string;
  confirmOverwrite?: boolean;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  requiresConfirmOverwrite?: boolean;
}

export function mapDbDraftToItem(d: Record<string, unknown>): ContentDraftItem {
  return {
    id: String(d.id),
    title: String(d.title ?? d.topic ?? 'Untitled Draft'),
    topic: String(d.topic ?? ''),
    format: (d.format ?? 'AEO Direct Answer') as ContentFormatType,
    targetUrl: String(d.target_url ?? '/'),
    targetKeyword: d.target_keyword ? String(d.target_keyword) : undefined,
    searchIntent: d.search_intent ? String(d.search_intent) : undefined,
    score: Number(d.aeo_score ?? 80),
    optimizationScore:
      d.optimization_score !== null && d.optimization_score !== undefined
        ? Number(d.optimization_score)
        : null,
    wordCount: Number(d.word_count ?? 0),
    readingTimeMinutes:
      d.reading_time_minutes !== null && d.reading_time_minutes !== undefined
        ? Number(d.reading_time_minutes)
        : undefined,
    body: String(d.body ?? ''),
    status: (d.status ?? 'draft') as ContentDraftItem['status'],
    currentVersion: Number(d.current_version ?? 1),
    briefId: d.brief_id ? String(d.brief_id) : null,
    campaignId: d.campaign_id ? String(d.campaign_id) : null,
    assigneeUserId: d.assignee_user_id ? String(d.assignee_user_id) : null,
    lastAutosavedAt: d.last_autosaved_at ? String(d.last_autosaved_at) : null,
    publishedAt: d.published_at ? String(d.published_at) : null,
    publishedUrl: d.published_url ? String(d.published_url) : null,
    remoteCmsId: d.remote_cms_id ? String(d.remote_cms_id) : null,
    metadata: (d.metadata_json ?? {}) as ContentDraftItem['metadata'],
    createdAt: String(d.created_at ?? new Date().toISOString()),
    updatedAt: d.updated_at ? String(d.updated_at) : undefined,
  };
}

/**
 * Server-side Content Studio AI generation & editorial transformation API boundary (`/api/content/generate`).
 * Never executes client-side AI calls or exposes API secrets.
 */
export async function generateContentArtifact(
  input: GenerateArtifactInput
): Promise<ApiResult<ContentDraftItem>> {
  try {
    const res = await fetch('/api/content/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: input.websiteId,
        topic: input.topic,
        format: input.format,
        targetUrl: input.targetUrl,
        targetKeyword: input.targetKeyword,
        searchIntent: input.searchIntent ?? 'Informational',
        instructions: input.instructions,
        existingContent: input.existingContent,
        provider: input.provider ?? 'gemini',
        action: input.action ?? 'generate',
        draftId: input.draftId,
        briefId: input.briefId,
        sectionTarget: input.sectionTarget,
        tone: input.tone,
        audience: input.audience,
        confirmOverwrite: input.confirmOverwrite ?? false,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.draft) {
      return {
        ok: false,
        code: typeof json?.code === 'string' ? json.code : undefined,
        requiresConfirmOverwrite: Boolean(json?.requiresConfirmOverwrite),
        error: json?.error || `Content generation failed (${res.status}).`,
      };
    }

    return {
      ok: true,
      data: mapDbDraftToItem(json.draft as Record<string, unknown>),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Content Studio API.',
    };
  }
}
