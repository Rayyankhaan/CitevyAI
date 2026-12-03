import type { ContentDraftItem } from '../types/rankpilot';

export interface GenerateArtifactInput {
  websiteId: string;
  domain: string;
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
  searchIntent?: 'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational';
  instructions?: string;
  existingContent?: string;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

/**
 * Server-side Gemini Content Studio API boundary (`/api/content/generate`).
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
        provider: 'gemini',
      }),
    });

    const json = await res.json();
    if (!res.ok || !json?.draft) {
      return {
        ok: false,
        error: json?.error || `Content generation failed (${res.status}).`,
      };
    }

    const d = json.draft;
    return {
      ok: true,
      data: {
        id: String(d.id),
        title: String(d.title ?? d.topic),
        topic: String(d.topic),
        format: d.format,
        targetUrl: String(d.target_url ?? input.targetUrl),
        targetKeyword: d.target_keyword ? String(d.target_keyword) : undefined,
        searchIntent: d.search_intent ? String(d.search_intent) : undefined,
        score: Number(d.aeo_score ?? 80),
        wordCount: Number(d.word_count ?? 0),
        body: String(d.body ?? ''),
        status: (d.status ?? 'draft') as 'draft' | 'approved' | 'archived',
        currentVersion: Number(d.current_version ?? 1),
        metadata: (d.metadata_json ?? {}) as ContentDraftItem['metadata'],
        createdAt: String(d.created_at ?? new Date().toISOString()),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Content Studio API.',
    };
  }
}
