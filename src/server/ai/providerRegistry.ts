import { getServerEnv } from '@/src/lib/env';
import { AnthropicProvider } from './anthropicProvider';
import { GeminiAiProvider } from './geminiProvider';
import { OpenAiProvider } from './openaiProvider';
import { PerplexityProvider } from './perplexityProvider';
import type { AiProviderAdapter, SupportedAiProviderId } from './types';

export interface ProviderDescriptor {
  id: SupportedAiProviderId;
  dbProvider: 'gemini' | 'chatgpt' | 'claude' | 'perplexity';
  displayName: string;
  available: boolean;
  configured: boolean;
  statusLabel: 'Connected' | 'Not connected';
  defaultModel: string;
  requiredEnvVars: string[];
  capabilities: {
    textGeneration: boolean;
    structuredJson: boolean;
    groundedCitations: boolean;
  };
  note: string;
}

export function mapAdapterProviderToDbProvider(
  providerId: SupportedAiProviderId
): 'gemini' | 'chatgpt' | 'claude' | 'perplexity' {
  switch (providerId) {
    case 'openai':
      return 'chatgpt';
    case 'anthropic':
      return 'claude';
    case 'perplexity':
      return 'perplexity';
    case 'gemini':
    default:
      return 'gemini';
  }
}

export function mapDbProviderToAdapterProvider(raw: string): SupportedAiProviderId {
  switch (raw.toLowerCase()) {
    case 'chatgpt':
    case 'openai':
      return 'openai';
    case 'claude':
    case 'anthropic':
      return 'anthropic';
    case 'perplexity':
      return 'perplexity';
    case 'gemini':
    default:
      return 'gemini';
  }
}

export function getAiProvider(providerId?: SupportedAiProviderId): AiProviderAdapter {
  const target = providerId ?? getServerEnv().AI_PROVIDER ?? 'gemini';
  switch (target) {
    case 'openai':
      return new OpenAiProvider();
    case 'anthropic':
      return new AnthropicProvider();
    case 'perplexity':
      return new PerplexityProvider();
    case 'gemini':
    default:
      return new GeminiAiProvider();
  }
}

export function listAiProviders(): ProviderDescriptor[] {
  const gemini = new GeminiAiProvider();
  const openai = new OpenAiProvider();
  const anthropic = new AnthropicProvider();
  const perplexity = new PerplexityProvider();

  return [
    {
      id: 'gemini',
      dbProvider: 'gemini',
      displayName: 'Google Gemini',
      available: true,
      configured: gemini.isConfigured(),
      statusLabel: gemini.isConfigured() ? 'Connected' : 'Not connected',
      defaultModel: gemini.getDefaultModel(),
      requiredEnvVars: ['GEMINI_API_KEY'],
      capabilities: {
        textGeneration: true,
        structuredJson: true,
        groundedCitations: true,
      },
      note: gemini.isConfigured()
        ? 'Connected via server GEMINI_API_KEY with optional Google Search grounding.'
        : 'Add GEMINI_API_KEY to Vercel / server environment variables to connect Google Gemini.',
    },
    {
      id: 'openai',
      dbProvider: 'chatgpt',
      displayName: 'OpenAI (ChatGPT)',
      available: true,
      configured: openai.isConfigured(),
      statusLabel: openai.isConfigured() ? 'Connected' : 'Not connected',
      defaultModel: openai.getDefaultModel(),
      requiredEnvVars: ['OPENAI_API_KEY'],
      capabilities: {
        textGeneration: true,
        structuredJson: true,
        groundedCitations: false,
      },
      note: openai.isConfigured()
        ? 'Connected via server OPENAI_API_KEY.'
        : 'Add OPENAI_API_KEY to Vercel / server environment variables to connect OpenAI.',
    },
    {
      id: 'anthropic',
      dbProvider: 'claude',
      displayName: 'Anthropic (Claude)',
      available: true,
      configured: anthropic.isConfigured(),
      statusLabel: anthropic.isConfigured() ? 'Connected' : 'Not connected',
      defaultModel: anthropic.getDefaultModel(),
      requiredEnvVars: ['ANTHROPIC_API_KEY'],
      capabilities: {
        textGeneration: true,
        structuredJson: true,
        groundedCitations: false,
      },
      note: anthropic.isConfigured()
        ? 'Connected via server ANTHROPIC_API_KEY.'
        : 'Add ANTHROPIC_API_KEY to Vercel / server environment variables to connect Anthropic Claude.',
    },
    {
      id: 'perplexity',
      dbProvider: 'perplexity',
      displayName: 'Perplexity (Sonar)',
      available: true,
      configured: perplexity.isConfigured(),
      statusLabel: perplexity.isConfigured() ? 'Connected' : 'Not connected',
      defaultModel: perplexity.getDefaultModel(),
      requiredEnvVars: ['PERPLEXITY_API_KEY'],
      capabilities: {
        textGeneration: true,
        structuredJson: true,
        groundedCitations: true,
      },
      note: perplexity.isConfigured()
        ? 'Connected via server PERPLEXITY_API_KEY with native citation extraction.'
        : 'Add PERPLEXITY_API_KEY to Vercel / server environment variables to connect Perplexity.',
    },
  ];
}
