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
} from './types';

type FetchFn = typeof fetch;

function classifyHttpFailure(status: number, bodyText: string): AiProviderError {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('authentication_error')) {
    return new AiProviderError({
      message: 'Anthropic API credentials are missing or unauthorized.',
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
      provider: 'anthropic',
      retryable: false,
    });
  }
  if (status === 429) {
    return new AiProviderError({
      message: 'Anthropic rate limit or quota reached. Retry shortly.',
      code: 'RATE_LIMITED',
      statusCode: 429,
      provider: 'anthropic',
      retryable: true,
    });
  }
  if (status === 400) {
    return new AiProviderError({
      message: 'Anthropic rejected the request parameters.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: 'anthropic',
      retryable: false,
    });
  }
  if (status === 529 || status >= 500) {
    return new AiProviderError({
      message: `Anthropic temporarily unavailable (HTTP ${status}).`,
      code: 'PROVIDER_UNAVAILABLE',
      statusCode: 503,
      provider: 'anthropic',
      retryable: true,
    });
  }
  return new AiProviderError({
    message: `Anthropic API returned HTTP ${status}.`,
    code: 'UPSTREAM_ERROR',
    statusCode: 502,
    provider: 'anthropic',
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

export class AnthropicProvider implements AiProviderAdapter {
  public readonly id = 'anthropic' as const;
  public readonly displayName = 'Anthropic (Claude)';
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
    return (this.apiKeyOverride ?? getServerEnv().ANTHROPIC_API_KEY).trim();
  }

  public isConfigured(): boolean {
    return Boolean(this.resolveApiKey());
  }

  public getDefaultModel(): string {
    return (
      this.defaultModelOverride ??
      getServerEnv().ANTHROPIC_MODEL ??
      'claude-3-5-sonnet-latest'
    ).trim();
  }

  private async postMessages(params: {
    payload: Record<string, unknown>;
    timeoutMs: number;
    maxRetries: number;
  }): Promise<{ json: Record<string, unknown>; requestId: string | null; latencyMs: number }> {
    const apiKey = this.resolveApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'Anthropic API is not configured on this server (ANTHROPIC_API_KEY missing).',
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'anthropic',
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
        const res = await this.fetchImpl('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(params.payload),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const requestId = res.headers.get('request-id') ?? res.headers.get('x-request-id') ?? null;

        if (!res.ok) {
          const textBody = await res.text().catch(() => '');
          const mapped = classifyHttpFailure(res.status, textBody);
          lastError = mapped;
          serverLog('warn', 'ai.anthropic.attempt_failed', {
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
              ? `Anthropic call timed out after ${params.timeoutMs}ms.`
              : `Anthropic network failure: ${err instanceof Error ? err.message : 'Unknown error'}`,
            code: isAbort ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE',
            statusCode: isAbort ? 504 : 503,
            provider: 'anthropic',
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
        message: 'Anthropic request failed after retries.',
        code: 'UPSTREAM_ERROR',
        statusCode: 502,
        provider: 'anthropic',
      })
    );
  }

  public async generateText(request: AiTextGenerationRequest): Promise<AiTextGenerationResult> {
    const modelId = (request.modelId || this.getDefaultModel()).trim();
    const timeoutMs = request.timeoutMs ?? 25_000;
    const maxRetries = request.maxRetries ?? 2;

    const payload: Record<string, unknown> = {
      model: modelId,
      max_tokens: 1800,
      messages: [{ role: 'user', content: request.prompt }],
    };
    if (request.systemInstruction) {
      payload.system = request.systemInstruction;
    }

    const { json, requestId, latencyMs } = await this.postMessages({
      payload,
      timeoutMs,
      maxRetries,
    });

    const contentBlocks = Array.isArray(json.content)
      ? (json.content as Array<Record<string, unknown>>)
      : [];
    const text = contentBlocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => String(b.text))
      .join('\n')
      .trim();

    if (!text) {
      throw new AiProviderError({
        message: 'Anthropic returned an empty message response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'anthropic',
      });
    }

    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.input_tokens ?? 0);
    const completionTokens = Number(usage.output_tokens ?? 0);
    const totalTokens = promptTokens + completionTokens;

    return {
      provider: 'anthropic',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text,
      groundingUsed: false,
      groundedSources: [],
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct Anthropic Messages API response (distinct from consumer Claude web UI)',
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

    const payload: Record<string, unknown> = {
      model: modelId,
      max_tokens: 2400,
      system: [
        request.systemInstruction || '',
        'Return ONLY a single valid JSON object matching the schema. Do not wrap in markdown or explanatory text.',
      ]
        .filter(Boolean)
        .join(' '),
      messages: [{ role: 'user', content: request.prompt }],
    };

    const { json, requestId, latencyMs } = await this.postMessages({
      payload,
      timeoutMs,
      maxRetries,
    });

    const contentBlocks = Array.isArray(json.content)
      ? (json.content as Array<Record<string, unknown>>)
      : [];
    const rawText = stripJsonCodeFences(
      contentBlocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => String(b.text))
        .join('\n')
    );

    if (!rawText) {
      throw new AiProviderError({
        message: 'Anthropic structured generation returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'anthropic',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new AiProviderError({
        message: 'Anthropic returned malformed JSON that failed parsing.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'anthropic',
      });
    }

    const validated = request.zodSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AiProviderError({
        message: `Anthropic structured output failed schema validation: ${validated.error.issues[0]?.message ?? 'Invalid schema'}`,
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'anthropic',
      });
    }

    const usage = (json.usage ?? {}) as Record<string, unknown>;
    const promptTokens = Number(usage.input_tokens ?? 0);
    const completionTokens = Number(usage.output_tokens ?? 0);
    const totalTokens = promptTokens + completionTokens;

    return {
      provider: 'anthropic',
      modelId: typeof json.model === 'string' ? json.model : modelId,
      text: rawText,
      data: validated.data,
      groundingUsed: false,
      groundedSources: [],
      requestId,
      timestamp: new Date().toISOString(),
      provenanceLabel: 'Direct Anthropic Messages API structured response',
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
