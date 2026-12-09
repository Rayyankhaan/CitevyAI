import crypto from 'node:crypto';
import { getServerEnv } from '@/src/lib/env';
import { serverLog } from '@/src/server/logger';
import { estimateTokenCostUsd } from './pricingAndLimiter';
import {
  AiProviderError,
  type AiProviderAdapter,
  type AiStructuredGenerationRequest,
  type AiStructuredGenerationResult,
  type AiTextGenerationRequest,
  type AiTextGenerationResult,
  type GroundedCitationSource,
} from './types';

type FetchFn = typeof fetch;

function classifyHttpFailure(status: number, bodyText: string): AiProviderError {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('unauthorized')) {
    return new AiProviderError({
      message: 'Perplexity API credentials are missing or unauthorized.',
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
      provider: 'perplexity',
      retryable: false,
    });
  }
  if (status === 429) {
    return new AiProviderError({
      message: 'Perplexity rate limit or quota reached. Retry shortly.',
      code: 'RATE_LIMITED',
      statusCode: 429,
      provider: 'perplexity',
      retryable: true,
    });
  }
  if (status === 400) {
    return new AiProviderError({
      message: 'Perplexity rejected the request parameters.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: 'perplexity',
      retryable: false,
    });
  }
  if (status >= 500) {
    return new AiProviderError({
      message: `Perplexity temporarily unavailable (HTTP ${status}).`,
      code: 'PROVIDER_UNAVAILABLE',
      statusCode: 503,
      provider: 'perplexity',
      retryable: true,
    });
  }
  return new AiProviderError({
    message: `Perplexity API returned HTTP ${status}.`,
    code: 'UPSTREAM_ERROR',
    statusCode: 502,
    provider: 'perplexity',
    retryable: false,
  });
}

function stripJsonCodeFences(raw: string): string {
  return raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function extractPerplexityCitations(json: Record<string, unknown>): GroundedCitationSource[] {
  const seen = new Set<string>();
  const sources: GroundedCitationSource[] = [];

  const searchResults = Array.isArray(json.search_results)
    ? (json.search_results as Array<Record<string, unknown>>)
    : [];
  for (const item of searchResults) {
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : url;
    if (url.startsWith('http') && !seen.has(url)) {
      seen.add(url);
      sources.push({ url, title: title || url });
    }
  }

  const citations = Array.isArray(json.citations) ? json.citations : [];
  for (const rawUrl of citations) {
    if (typeof rawUrl !== 'string') continue;
    const url = rawUrl.trim();
    if (url.startsWith('http') && !seen.has(url)) {
      seen.add(url);
      sources.push({ url, title: url });
    }
  }

  return sources;
}

export class PerplexityProvider implements AiProviderAdapter {
  public readonly id = 'perplexity' as const;
  public readonly displayName = 'Perplexity (Sonar)';
  private readonly fetchImpl: FetchFn;
  private readonly apiKeyOverride?: string;
  private readonly defaultModelOverride?: string;

  constructor(options?: {
    fetchImpl?: FetchFn;
    apiKey?: string;
    defaultModel?: string;
  }) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.apiKeyOverride = options?.apiKey;
    this.defaultModelOverride = options?.defaultModel;
  }

  private resolveApiKey(): string {
    return (this.apiKeyOverride ?? getServerEnv().PERPLEXITY_API_KEY).trim();
  }

  public isConfigured(): boolean {
    return Boolean(this.resolveApiKey());
  }

  public getDefaultModel(): string {
    return (this.defaultModelOverride ?? getServerEnv().PERPLEXITY_MODEL ?? 'sonar').trim();
  }

  private async postChatCompletion(params: {
    payload: Record<string, unknown>;
    timeoutMs: number;
    maxRetries: number;
  }): Promise<{ json: Record<string, unknown>; requestId: string | null; latencyMs: number }> {
    const apiKey = this.resolveApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'Perplexity API is not configured on this server (PERPLEXITY_API_KEY missing).',
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'perplexity',
        retryable: false,
      });
    }

    const retries = Math.min(3, Math.max(0, params.maxRetries));
    const startedAt = Date.now();
    let lastError: AiProviderError | null = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), params.timeoutMs);

      try {
        const res = await this.fetchImpl('https://api.perplexity.ai/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(params.payload),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const requestId = res.headers.get('x-request-id') ?? null;

        if (!res.ok) {
          const textBody = await res.text().catch(() => '');
          const mapped = classifyHttpFailure(res.status, textBody);
          lastError = mapped;
          serverLog('warn', 'ai.perplexity.attempt_failed', {
            attempt: attempt + 1,
            status: res.status,
            code: mapped.code,
          });
          if (!mapped.retryable || attempt >= retries) {
            throw mapped;
          }
          await new Promise((r) => setTimeout(r, Math.min(4000, 350 * Math.pow(2, attempt))));
          continue;
        }

        const json = (await res.json()) as Record<string, unknown>;
        return {
          json,
          requestId: requestId || (typeof json.id === 'string' ? json.id : crypto.randomUUID()),
          latencyMs: Date.now() - startedAt,
        };
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof AiProviderError) {
          lastError = err;
          if (!err.retryable || attempt >= retries) throw err;
        } else {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          const mapped = new AiProviderError({
            message: isAbort
              ? `Perplexity call timed out after ${params.timeoutMs}ms.`
              : `Perplexity network failure: ${err instanceof Error ? err.message : 'Unknown error'}`,
            code: isAbort ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE',
            statusCode: isAbort ? 504 : 503,
            provider: 'perplexity',
            retryable: true,
          });
          lastError = mapped;
          if (attempt >= retries) throw mapped;
        }
        await new Promise((r) => setTimeout(r, Math.min(4000, 350 * Math.pow(2, attempt))));
      }
    }

    throw (
      lastError ??
      new AiProviderError({
        message: 'Perplexity request failed after retries.',
        code: 'UPSTREAM_ERROR',
        statusCode: 502,
        provider: 'perplexity',
      })
    );
  }

  public async generateText(request: AiTextGenerationRequest): Promise<AiTextGenerationResult> {
    const modelId = (request.modelId || this.getDefaultModel()).trim();
    const timeoutMs = request.timeoutMs ?? 25_000;
    const maxRetries = request.maxRetries ?? 2;

    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    if (request.systemInstruction) {
      messages.push({ role: 'system', content: request.systemInstruction });
    }
    messages.push({ role: 'user', content: request.prompt });

    const { json, requestId, latencyMs } = await this.postChatCompletion({
      payload: {
        model: modelId,
        messages,
        temperature: 0.2,
      },
      timeoutMs,
      maxRetries,
    });

    const choices = Array.isArray(json.choices) ? (json.choices as Array<Record<string, unknown>>) : [];
    const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
    const text = typeof message.content === 'string' ? message.content.trim() : '';

    if (!text) {
      throw new AiProviderError({
        message: 'Perplexity returned an empty completion.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'perplexity',
      });
    }

    const groundedSources = extractPerplexityCitations(json);
    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.prompt_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);

    return {
      provider: 'perplexity',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text,
      groundingUsed: groundedSources.length > 0,
      groundedSources,
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct Perplexity Sonar API response with native web citations',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: estimateTokenCostUsd(modelId, promptTokens, completionTokens),
        latencyMs,
      },
    };
  }

  public async generateStructured<T>(
    request: AiStructuredGenerationRequest<T>
  ): Promise<AiStructuredGenerationResult<T>> {
    const modelId = (request.modelId || this.getDefaultModel()).trim();
    const timeoutMs = request.timeoutMs ?? 30_000;
    const maxRetries = request.maxRetries ?? 2;

    const { json, requestId, latencyMs } = await this.postChatCompletion({
      payload: {
        model: modelId,
        messages: [
          {
            role: 'system',
            content: [
              request.systemInstruction || '',
              'Respond strictly with a single valid JSON object. Do not wrap in prose.',
            ]
              .filter(Boolean)
              .join(' '),
          },
          { role: 'user', content: request.prompt },
        ],
        temperature: 0.1,
      },
      timeoutMs,
      maxRetries,
    });

    const choices = Array.isArray(json.choices) ? (json.choices as Array<Record<string, unknown>>) : [];
    const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
    const rawText = typeof message.content === 'string' ? stripJsonCodeFences(message.content) : '';

    if (!rawText) {
      throw new AiProviderError({
        message: 'Perplexity structured generation returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'perplexity',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new AiProviderError({
        message: 'Perplexity returned malformed JSON that failed parsing.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'perplexity',
      });
    }

    const validated = request.zodSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AiProviderError({
        message: `Perplexity structured output failed schema validation: ${validated.error.issues[0]?.message ?? 'Invalid schema'}`,
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'perplexity',
      });
    }

    const groundedSources = extractPerplexityCitations(json);
    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.prompt_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);

    return {
      provider: 'perplexity',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text: rawText,
      data: validated.data,
      groundingUsed: groundedSources.length > 0,
      groundedSources,
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct Perplexity Sonar API structured response',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: estimateTokenCostUsd(modelId, promptTokens, completionTokens),
        latencyMs,
      },
    };
  }
}
