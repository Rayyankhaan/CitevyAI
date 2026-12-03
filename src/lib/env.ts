import { z } from 'zod';

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal('')),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional().or(z.literal('')),
  NEXT_PUBLIC_APP_URL: z.string().url().optional().or(z.literal('')),
});

const APPROVED_DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const serverEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional().or(z.literal('')),
  GEMINI_API_KEY: z.string().min(10).optional().or(z.literal('')),
  AI_PROVIDER: z.enum(['gemini', 'openai', 'anthropic']).optional().default('gemini'),
  GEMINI_MODEL: z.string().trim().min(3).optional().default(APPROVED_DEFAULT_GEMINI_MODEL),
  GEMINI_GROUNDING_ENABLED: z.enum(['true', 'false']).optional().default('true'),
  INTEGRATION_ENCRYPTION_KEY: z.string().min(32).optional().or(z.literal('')),
  CRON_SECRET: z.string().min(16).optional().or(z.literal('')),
  APP_URL: z.string().url().optional().or(z.literal('')),
});

export function getPublicEnv() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? '',
  });

  if (!parsed.success) {
    return {
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      NEXT_PUBLIC_APP_URL: '',
    };
  }
  return parsed.data;
}

export function isSupabasePublicConfigured(): boolean {
  const env = getPublicEnv();
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getServerEnv() {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv() must only be called on the server.');
  }
  const parsed = serverEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? '',
    AI_PROVIDER: process.env.AI_PROVIDER || 'gemini',
    GEMINI_MODEL: process.env.GEMINI_MODEL || APPROVED_DEFAULT_GEMINI_MODEL,
    GEMINI_GROUNDING_ENABLED: process.env.GEMINI_GROUNDING_ENABLED || 'true',
    INTEGRATION_ENCRYPTION_KEY: process.env.INTEGRATION_ENCRYPTION_KEY ?? '',
    CRON_SECRET: process.env.CRON_SECRET ?? '',
    APP_URL: process.env.APP_URL ?? '',
  });

  if (!parsed.success) {
    return {
      SUPABASE_SERVICE_ROLE_KEY: '',
      GEMINI_API_KEY: '',
      AI_PROVIDER: 'gemini' as const,
      GEMINI_MODEL: APPROVED_DEFAULT_GEMINI_MODEL,
      GEMINI_GROUNDING_ENABLED: 'true' as const,
      INTEGRATION_ENCRYPTION_KEY: '',
      CRON_SECRET: '',
      APP_URL: '',
    };
  }
  return parsed.data;
}

export function getEnvDiagnostics() {
  const pub = getPublicEnv();
  const srv = typeof window === 'undefined' ? getServerEnv() : null;
  return {
    supabaseConfigured: Boolean(pub.NEXT_PUBLIC_SUPABASE_URL && pub.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    serviceRoleConfigured: Boolean(srv?.SUPABASE_SERVICE_ROLE_KEY),
    geminiConfigured: Boolean(srv?.GEMINI_API_KEY),
    aiProvider: srv?.AI_PROVIDER ?? 'gemini',
    geminiGroundingEnabled: srv ? srv.GEMINI_GROUNDING_ENABLED === 'true' : false,
    encryptionKeyConfigured: Boolean(srv?.INTEGRATION_ENCRYPTION_KEY),
  };
}

