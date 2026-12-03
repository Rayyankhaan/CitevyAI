import { getServerEnv } from '@/src/lib/env';
import { GeminiAiProvider } from './geminiProvider';
import {
  AiProviderError,
  type AiProviderAdapter,
  type SupportedAiProviderId,
} from './types';

class UnavailableFutureProvider implements AiProviderAdapter {
  public readonly id: SupportedAiProviderId;
  public readonly displayName: string;

  constructor(id: 'openai' | 'anthropic', displayName: string) {
    this.id = id;
    this.displayName = displayName;
  }

  public isConfigured(): boolean {
    return false;
  }

  public getDefaultModel(): string {
    return 'unavailable';
  }

  public async generateText(): Promise<never> {
    throw new AiProviderError({
      message: `${this.displayName} provider adapter is not active yet. Select Gemini to run live AI analysis.`,
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 501,
      provider: this.id,
      retryable: false,
    });
  }

  public async generateStructured<T>(): Promise<never> {
    throw new AiProviderError({
      message: `${this.displayName} provider adapter is not active yet. Select Gemini to run live AI analysis.`,
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 501,
      provider: this.id,
      retryable: false,
    });
  }
}

export interface ProviderDescriptor {
  id: SupportedAiProviderId;
  displayName: string;
  available: boolean;
  configured: boolean;
  defaultModel: string;
  note: string;
}

export function getAiProvider(providerId?: SupportedAiProviderId): AiProviderAdapter {
  const target = providerId ?? getServerEnv().AI_PROVIDER ?? 'gemini';
  switch (target) {
    case 'gemini':
      return new GeminiAiProvider();
    case 'openai':
      return new UnavailableFutureProvider('openai', 'OpenAI');
    case 'anthropic':
      return new UnavailableFutureProvider('anthropic', 'Anthropic Claude');
    default:
      return new GeminiAiProvider();
  }
}

export function listAiProviders(): ProviderDescriptor[] {
  const gemini = new GeminiAiProvider();
  return [
    {
      id: 'gemini',
      displayName: 'Google Gemini',
      available: true,
      configured: gemini.isConfigured(),
      defaultModel: gemini.getDefaultModel(),
      note: gemini.isConfigured()
        ? 'Active server-side AI provider with optional Google Search grounding.'
        : 'Requires GEMINI_API_KEY configured in server environment.',
    },
    {
      id: 'openai',
      displayName: 'OpenAI (ChatGPT)',
      available: false,
      configured: false,
      defaultModel: 'unavailable',
      note: 'Adapter planned; not connected in this deployment.',
    },
    {
      id: 'anthropic',
      displayName: 'Anthropic (Claude)',
      available: false,
      configured: false,
      defaultModel: 'unavailable',
      note: 'Adapter planned; not connected in this deployment.',
    },
  ];
}
