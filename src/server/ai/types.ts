import type { Schema } from '@google/genai';
import type { z } from 'zod';

export type SupportedAiProviderId = 'gemini' | 'openai' | 'anthropic' | 'perplexity';

export type AiFeatureCategory =
  | 'visibility_sampling'
  | 'geo_analysis'
  | 'aeo_analysis'
  | 'aio_synthesis'
  | 'content_generation'
  | 'knowledge_extraction'
  | 'seo_strategy_analysis'
  | 'landing_audit'
  | 'landing_optimization'
  | 'keyword_intent_classification'
  | 'keyword_opportunity_synthesis'
  | 'prompt_suggestion'
  | 'citation_opportunity_generation'
  | 'content_strategy'
  | 'content_brief'
  | 'content_rewrite'
  | 'content_optimization';

export interface GroundedCitationSource {
  url: string;
  title: string;
}

export interface AiUsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
}

export interface AiTextGenerationRequest {
  systemInstruction?: string;
  prompt: string;
  modelId?: string;
  enableGrounding?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface AiStructuredGenerationRequest<T> extends AiTextGenerationRequest {
  responseSchema: Schema;
  zodSchema: z.ZodType<T>;
}

export interface AiTextGenerationResult {
  provider: SupportedAiProviderId;
  modelId: string;
  text: string;
  groundingUsed: boolean;
  groundedSources: GroundedCitationSource[];
  usage: AiUsageMetrics;
  requestId?: string | null;
  timestamp?: string;
  provenanceLabel?: string;
}

export interface AiStructuredGenerationResult<T> extends AiTextGenerationResult {
  data: T;
}

export type AiErrorCode =
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE'
  | 'BAD_REQUEST'
  | 'UPSTREAM_ERROR';

export class AiProviderError extends Error {
  public readonly code: AiErrorCode;
  public readonly statusCode: number;
  public readonly provider: SupportedAiProviderId;
  public readonly retryable: boolean;

  constructor(params: {
    message: string;
    code: AiErrorCode;
    statusCode: number;
    provider: SupportedAiProviderId;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = 'AiProviderError';
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.provider = params.provider;
    this.retryable = Boolean(params.retryable);
  }
}

export interface AiProviderAdapter {
  readonly id: SupportedAiProviderId;
  readonly displayName: string;
  isConfigured(): boolean;
  getDefaultModel(): string;
  generateText(request: AiTextGenerationRequest): Promise<AiTextGenerationResult>;
  generateStructured<T>(
    request: AiStructuredGenerationRequest<T>
  ): Promise<AiStructuredGenerationResult<T>>;
}
