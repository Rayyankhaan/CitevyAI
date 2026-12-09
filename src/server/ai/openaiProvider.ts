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
  if (status === 401 || status === 403 || lower.includes('invalid_api_key')) {
    return new AiProviderError({
      message: 'OpenAI API credentials are missing or unauthorized.',
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
      provider: 'openai',
      retryable: false,
    });
  }
  if (status === 429) {
    return new AiProviderError({
      message: 'OpenAI rate limit or quota reached. Retry shortly.',
      code: 'RATE_LIMITED',
      statusCode: 429,
      provider: 'openai',
      retryable: true,
    });
  }
  if (status === 400) {
    return new AiProviderError({
      message: 'OpenAI rejected the request parameters.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: 'openai',
      retryable: false,
    });
  }
  if (status >= 500) {
    return new AiProviderError({
      message: `OpenAI temporarily unavailable (HTTP ${status}).`,
      code: 'PROVIDER_UNAVAILABLE',
      statusCode: 503,
      provider: 'openai',
      retryable: true,
    });
  }
  return new AiProviderError({
    message: `OpenAI API returned HTTP ${status}.`,
    code: 'UPSTREAM_ERROR',
    statusCode: 502,
    provider: 'openai',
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

export class OpenAiProvider implements AiProviderAdapter {
  public readonly id = 'openai' as const;
  public readonly displayName = 'OpenAI (ChatGPT)';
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
    return (this.apiKeyOverride ?? getServerEnv().OPENAI_API_KEY).trim();
  }

  public isConfigured(): boolean {
    return Boolean(this.resolveApiKey());
  }

  public getDefaultModel(): string {
    return (this.defaultModelOverride ?? getServerEnv().OPENAI_MODEL ?? 'gpt-4o-mini').trim();
  }

  private async postChatCompletion(params: {
    payload: Record<string, unknown>;
    timeoutMs: number;
    maxRetries: number;
  }): Promise<{ json: Record<string, unknown>; requestId: string | null; latencyMs: number }> {
    const apiKey = this.resolveApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'OpenAI API is not configured on this server (OPENAI_API_KEY missing).',
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'openai',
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
        const res = await this.fetchImpl('https://api.openai.com/v1/chat/completions', {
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
          serverLog('warn', 'ai.openai.attempt_failed', {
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
              ? `OpenAI call timed out after ${params.timeoutMs}ms.`
              : `OpenAI network failure: ${err instanceof Error ? err.message : 'Unknown error'}`,
            code: isAbort ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE',
            statusCode: isAbort ? 504 : 503,
            provider: 'openai',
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
        message: 'OpenAI request failed after retries.',
        code: 'UPSTREAM_ERROR',
        statusCode: 502,
        provider: 'openai',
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
        message: 'OpenAI returned an empty completion.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'openai',
      });
    }

    const annotations = Array.isArray(message.annotations)
      ? (message.annotations as Array<Record<string, unknown>>)
      : [];
    const groundedSources: GroundedCitationSource[] = [];
    const seenUrls = new Set<string>();

    for (const ann of annotations) {
      const urlCitation = ann.url_citation as Record<string, unknown> | undefined;
      const url = typeof urlCitation?.url === 'string' ? urlCitation.url.trim() : '';
      const title = typeof urlCitation?.title === 'string' ? urlCitation.title.trim() : url;
      if (url.startsWith('http') && !seenUrls.has(url)) {
        seenUrls.add(url);
        groundedSources.push({ url, title: title || url });
      }
    }

    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.prompt_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);

    return {
      provider: 'openai',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text,
      groundingUsed: groundedSources.length > 0,
      groundedSources,
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct OpenAI API response (distinct from consumer ChatGPT web UI)',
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

    const messages: Array<{ role: 'system' | 'user'; content: string }> = [
      {
        role: 'system',
        content: [
          request.systemInstruction || '',
          'Respond strictly with a single valid JSON object matching the requested schema. Do not include markdown prose outside JSON.',
        ]
          .filter(Boolean)
          .join(' '),
      },
      { role: 'user', content: request.prompt },
    ];

    const { json, requestId, latencyMs } = await this.postChatCompletion({
      payload: {
        model: modelId,
        messages,
        response_format: { type: 'json_object' },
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
        message: 'OpenAI structured generation returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'openai',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new AiProviderError({
        message: 'OpenAI returned malformed JSON that failed parsing.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'openai',
      });
    }

    const validated = request.zodSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AiProviderError({
        message: `OpenAI structured output failed schema validation: ${validated.error.issues[0]?.message ?? 'Invalid schema'}`,
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'openai',
      });
    }

    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.prompt_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? 0);
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);

    return {
      provider: 'openai',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text: rawText,
      data: validated.data,
      groundingUsed: false,
      groundedSources: [],
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct OpenAI API structured response',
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
