import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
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

const DEPRECATED_MODEL_PREFIXES = ['gemini-1.5', 'gemini-2.0', 'gemini-pro'];

export function sanitizeGeminiModelId(rawModel?: string): string {
  const candidate = (rawModel || getServerEnv().GEMINI_MODEL || 'gemini-4-hydrogen').trim();
  const lower = candidate.toLowerCase();
  if (DEPRECATED_MODEL_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}-`))) {
    return 'gemini-4-hydrogen';
  }
  return candidate;
}

function mapThinkingLevel(level?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH'): ThinkingLevel | undefined {
  switch (level) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    default:
      return undefined;
  }
}

export function extractGroundedSources(response: GenerateContentResponse): GroundedCitationSource[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];

  const seen = new Set<string>();
  const sources: GroundedCitationSource[] = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (typeof uri === 'string' && uri.startsWith('http')) {
      const normalized = uri.trim();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        sources.push({
          url: normalized,
          title: typeof title === 'string' && title.trim() ? title.trim() : normalized,
        });
      }
    }
  }

  return sources;
}

function classifyProviderException(err: unknown, timeoutMs: number): AiProviderError {
  if (err instanceof AiProviderError) return err;

  const message = err instanceof Error ? err.message : 'Unknown Gemini provider error';
  const lower = message.toLowerCase();
  const statusMaybe =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new AiProviderError({
      message: `AI request timed out after ${timeoutMs}ms.`,
      code: 'TIMEOUT',
      statusCode: 504,
      provider: 'gemini',
      retryable: true,
    });
  }

  if (statusMaybe === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return new AiProviderError({
      message: 'AI provider rate limit reached. Please retry shortly.',
      code: 'RATE_LIMITED',
      statusCode: 429,
      provider: 'gemini',
      retryable: true,
    });
  }

  if (statusMaybe === 503 || statusMaybe === 504 || statusMaybe === 502 || lower.includes('unavailable') || lower.includes('econnreset')) {
    return new AiProviderError({
      message: 'AI provider temporarily unavailable.',
      code: 'PROVIDER_UNAVAILABLE',
      statusCode: 503,
      provider: 'gemini',
      retryable: true,
    });
  }

  if (statusMaybe === 400 || lower.includes('invalid argument')) {
    return new AiProviderError({
      message: 'AI request rejected due to invalid input parameters.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: 'gemini',
      retryable: false,
    });
  }

  if (statusMaybe === 401 || statusMaybe === 403 || lower.includes('api key')) {
    return new AiProviderError({
      message: 'Server AI credentials are missing or unauthorized.',
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
      provider: 'gemini',
      retryable: false,
    });
  }

  return new AiProviderError({
    message: 'AI provider request failed.',
    code: 'UPSTREAM_ERROR',
    statusCode: 502,
    provider: 'gemini',
    retryable: false,
  });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiAiProvider implements AiProviderAdapter {
  public readonly id = 'gemini' as const;
  public readonly displayName = 'Google Gemini';
  private readonly clientFactory?: (apiKey: string) => Pick<GoogleGenAI, 'models'>;

  constructor(options?: { clientFactory?: (apiKey: string) => Pick<GoogleGenAI, 'models'> }) {
    this.clientFactory = options?.clientFactory;
  }

  public isConfigured(): boolean {
    return Boolean(getServerEnv().GEMINI_API_KEY);
  }

  public getDefaultModel(): string {
    return sanitizeGeminiModelId(getServerEnv().GEMINI_MODEL);
  }

  private getClient(): Pick<GoogleGenAI, 'models'> {
    const apiKey = getServerEnv().GEMINI_API_KEY;
    if (!apiKey) {
      throw new AiProviderError({
        message: 'Gemini API is not configured on this server (GEMINI_API_KEY missing).',
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider: 'gemini',
        retryable: false,
      });
    }

    if (this.clientFactory) {
      return this.clientFactory(apiKey);
    }

    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private async executeWithRetryAndTimeout(params: {
    modelId: string;
    contents: string;
    config: Record<string, unknown>;
    timeoutMs: number;
    maxRetries: number;
  }): Promise<{ response: GenerateContentResponse; latencyMs: number }> {
    const client = this.getClient();
    const maxRetries = Math.min(3, Math.max(0, params.maxRetries));
    const startedAt = Date.now();
    let lastError: AiProviderError | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new AiProviderError({
                message: `Gemini call timed out after ${params.timeoutMs}ms.`,
                code: 'TIMEOUT',
                statusCode: 504,
                provider: 'gemini',
                retryable: true,
              })
            );
          }, params.timeoutMs);
        });

        const response = await Promise.race([
          client.models.generateContent({
            model: params.modelId,
            contents: params.contents,
            config: params.config,
          }),
          timeoutPromise,
        ]);

        if (timer) clearTimeout(timer);
        return { response, latencyMs: Date.now() - startedAt };
      } catch (err) {
        if (timer) clearTimeout(timer);
        const mapped = classifyProviderException(err, params.timeoutMs);
        lastError = mapped;

        serverLog('warn', 'ai.gemini.attempt_failed', {
          modelId: params.modelId,
          attempt: attempt + 1,
          code: mapped.code,
          statusCode: mapped.statusCode,
          retryable: mapped.retryable,
        });

        if (!mapped.retryable || attempt >= maxRetries) {
          throw mapped;
        }

        const backoffMs = Math.min(4000, 350 * Math.pow(2, attempt)) + Math.floor(Math.random() * 150);
        await sleep(backoffMs);
      }
    }

    throw (
      lastError ??
      new AiProviderError({
        message: 'Gemini request failed after retries.',
        code: 'UPSTREAM_ERROR',
        statusCode: 502,
        provider: 'gemini',
      })
    );
  }

  public async generateText(request: AiTextGenerationRequest): Promise<AiTextGenerationResult> {
    const env = getServerEnv();
    const modelId = sanitizeGeminiModelId(request.modelId);
    const timeoutMs = request.timeoutMs ?? 25_000;
    const maxRetries = request.maxRetries ?? 2;
    const enableGrounding = Boolean(request.enableGrounding && env.GEMINI_GROUNDING_ENABLED === 'true');
    const thinkingLevel = mapThinkingLevel(request.thinkingLevel);

    const config: Record<string, unknown> = {};
    if (request.systemInstruction) {
      config.systemInstruction = request.systemInstruction;
    }
    if (thinkingLevel) {
      config.thinkingConfig = { thinkingLevel };
    }
    if (enableGrounding) {
      config.tools = [{ googleSearch: {} }];
    }

    const { response, latencyMs } = await this.executeWithRetryAndTimeout({
      modelId,
      contents: request.prompt,
      config,
      timeoutMs,
      maxRetries,
    });

    const text = typeof response.text === 'string' ? response.text.trim() : '';
    if (!text) {
      throw new AiProviderError({
        message: 'Gemini returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'gemini',
      });
    }

    const promptTokens = Number(response.usageMetadata?.promptTokenCount ?? 0);
    const completionTokens = Number(response.usageMetadata?.candidatesTokenCount ?? 0);
    const totalTokens = Number(response.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens);
    const groundedSources = enableGrounding ? extractGroundedSources(response) : [];
    const responseId =
      typeof (response as { responseId?: unknown }).responseId === 'string'
        ? (response as { responseId: string }).responseId
        : null;

    return {
      provider: 'gemini',
      modelId,
      text,
      groundingUsed: enableGrounding && groundedSources.length > 0,
      groundedSources,
      requestId: responseId,
      timestamp: new Date().toISOString(),
      provenanceLabel:
        enableGrounding && groundedSources.length > 0
          ? 'Google Gemini API with Google Search grounding'
          : 'Direct Google Gemini API response (distinct from consumer Gemini web UI)',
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
    const modelId = sanitizeGeminiModelId(request.modelId);
    const timeoutMs = request.timeoutMs ?? 30_000;
    const maxRetries = request.maxRetries ?? 2;
    const thinkingLevel = mapThinkingLevel(request.thinkingLevel);

    // Note: Structured JSON output does not enable googleSearch in the same call to ensure deterministic JSON conformance.
    const config: Record<string, unknown> = {
      responseMimeType: 'application/json',
      responseSchema: request.responseSchema,
    };
    if (request.systemInstruction) {
      config.systemInstruction = request.systemInstruction;
    }
    if (thinkingLevel) {
      config.thinkingConfig = { thinkingLevel };
    }

    const { response, latencyMs } = await this.executeWithRetryAndTimeout({
      modelId,
      contents: request.prompt,
      config,
      timeoutMs,
      maxRetries,
    });

    const rawText = typeof response.text === 'string' ? response.text.trim() : '';
    if (!rawText) {
      throw new AiProviderError({
        message: 'Gemini structured generation returned an empty response.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'gemini',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new AiProviderError({
        message: 'Gemini returned malformed JSON that failed parsing.',
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'gemini',
      });
    }

    const validated = request.zodSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AiProviderError({
        message: `Gemini structured output failed schema validation: ${validated.error.issues[0]?.message ?? 'Invalid schema'}`,
        code: 'INVALID_RESPONSE',
        statusCode: 502,
        provider: 'gemini',
      });
    }

    const promptTokens = Number(response.usageMetadata?.promptTokenCount ?? 0);
    const completionTokens = Number(response.usageMetadata?.candidatesTokenCount ?? 0);
    const totalTokens = Number(response.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens);

    return {
      provider: 'gemini',
      modelId,
      text: rawText,
      data: validated.data,
      groundingUsed: false,
      groundedSources: [],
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
