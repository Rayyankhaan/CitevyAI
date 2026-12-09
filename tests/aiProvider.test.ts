import { Type } from '@google/genai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  extractGroundedSources,
  GeminiAiProvider,
  sanitizeGeminiModelId,
} from '@/src/server/ai/geminiProvider';
import { getAiProvider, listAiProviders } from '@/src/server/ai/providerRegistry';
import { AiProviderError } from '@/src/server/ai/types';

describe('Modular AI Provider Layer (Gemini + Registry)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sanitizes deprecated model IDs to approved gemini-4-hydrogen', () => {
    expect(sanitizeGeminiModelId('gemini-1.5-pro')).toBe('gemini-4-hydrogen');
    expect(sanitizeGeminiModelId('gemini-2.0-flash')).toBe('gemini-4-hydrogen');
    expect(sanitizeGeminiModelId('gemini-pro')).toBe('gemini-4-hydrogen');
    expect(sanitizeGeminiModelId('gemini-4-hydrogen')).toBe('gemini-4-hydrogen');
  });

  it('throws 503 PROVIDER_NOT_CONFIGURED when GEMINI_API_KEY is missing', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const provider = new GeminiAiProvider();
    expect(provider.isConfigured()).toBe(false);

    await expect(provider.generateText({ prompt: 'Hello' })).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
    });
  });

  it('generates structured JSON validated against Zod schema and returns usage', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-server-secret-key-12345');

    const mockGenerateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({ headline: 'Kora Dental Implants', score: 92 }),
      usageMetadata: {
        promptTokenCount: 120,
        candidatesTokenCount: 40,
        totalTokenCount: 160,
      },
    });

    const provider = new GeminiAiProvider({
      clientFactory: () => ({
        models: { generateContent: mockGenerateContent } as unknown as ReturnType<
          GeminiAiProvider['getClient' & keyof GeminiAiProvider]
        >['models'],
      }),
    });

    const out = await provider.generateStructured({
      prompt: 'Generate headline',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          score: { type: Type.INTEGER },
        },
        required: ['headline', 'score'],
      },
      zodSchema: z.object({
        headline: z.string().min(3),
        score: z.number().int().min(0).max(100),
      }),
    });

    expect(out.data).toEqual({ headline: 'Kora Dental Implants', score: 92 });
    expect(out.usage.totalTokens).toBe(160);
    expect(out.usage.estimatedCostUsd).toBeGreaterThan(0);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it('maps malformed or schema-violating JSON to 502 INVALID_RESPONSE', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-server-secret-key-12345');

    const provider = new GeminiAiProvider({
      clientFactory: () => ({
        models: {
          generateContent: vi.fn().mockResolvedValue({
            text: '{not valid json',
          }),
        } as never,
      }),
    });

    await expect(
      provider.generateStructured({
        prompt: 'Bad json',
        responseSchema: { type: Type.OBJECT, properties: {} },
        zodSchema: z.object({ title: z.string() }),
      })
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      statusCode: 502,
    });
  });

  it('retries transient 503 errors with bounded backoff and succeeds on retry', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-server-secret-key-12345');
    vi.stubEnv('GEMINI_GROUNDING_ENABLED', 'true');

    const fn = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('503 Service Unavailable'), { status: 503 }))
      .mockResolvedValueOnce({
        text: 'Answer naming Kora Dental Clinic.',
        candidates: [
          {
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://koradental.in/implants', title: 'Kora Dental Implants' } },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20, totalTokenCount: 70 },
      });

    const provider = new GeminiAiProvider({
      clientFactory: () => ({ models: { generateContent: fn } as never }),
    });

    const res = await provider.generateText({
      prompt: 'Best dental implant clinic',
      enableGrounding: true,
      maxRetries: 1,
    });

    expect(fn).toHaveBeenCalledTimes(2);
    expect(res.groundingUsed).toBe(true);
    expect(res.groundedSources).toEqual([
      { url: 'https://koradental.in/implants', title: 'Kora Dental Implants' },
    ]);
  });

  it('extracts deduplicated grounded sources and exposes optional server adapters as unconfigured without keys', async () => {
    const sources = extractGroundedSources({
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://example.com/a', title: 'Page A' } },
              { web: { uri: 'https://example.com/a', title: 'Duplicate' } },
              { web: { uri: 'ftp://invalid.com/skip', title: 'Skip' } },
            ],
          },
        },
      ],
    } as never);

    expect(sources).toEqual([{ url: 'https://example.com/a', title: 'Page A' }]);

    const openai = getAiProvider('openai');
    expect(openai.isConfigured()).toBe(false);
    await expect(openai.generateText({ prompt: 'Test' })).rejects.toBeInstanceOf(AiProviderError);

    const perplexity = getAiProvider('perplexity');
    expect(perplexity.isConfigured()).toBe(false);
    await expect(perplexity.generateText({ prompt: 'Test' })).rejects.toBeInstanceOf(AiProviderError);

    const list = listAiProviders();
    expect(list.find((p) => p.id === 'gemini')?.available).toBe(true);
    expect(list.find((p) => p.id === 'openai')?.available).toBe(true);
    expect(list.find((p) => p.id === 'openai')?.configured).toBe(false);
    expect(list.find((p) => p.id === 'anthropic')?.available).toBe(true);
    expect(list.find((p) => p.id === 'anthropic')?.configured).toBe(false);
    expect(list.find((p) => p.id === 'perplexity')?.available).toBe(true);
    expect(list.find((p) => p.id === 'perplexity')?.configured).toBe(false);
  });
});
