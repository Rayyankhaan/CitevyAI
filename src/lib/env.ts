import { z } from 'zod';

const APPROVED_DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const urlStringSchema = z.string().trim().url();
const supabaseUrlSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\/+$/, ''))
  .pipe(z.string().url());
const min20SecretSchema = z.string().trim().min(20);
const min10SecretSchema = z.string().trim().min(10);
const min32SecretSchema = z.string().trim().min(32);
const min16SecretSchema = z.string().trim().min(16);

const aiProviderSchema = z.enum(['gemini', 'openai', 'anthropic', 'perplexity']);
const booleanStringSchema = z.enum(['true', 'false']);
const emailProviderSchema = z.enum(['none', 'resend', 'postmark', 'webhook']);

function parseField<T>(raw: string | undefined, schema: z.ZodType<T>, fallback: T): T {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const parsed = schema.safeParse(trimmed);
  return parsed.success ? parsed.data : fallback;
}

function isNonEmptyInvalid(raw: string | undefined, schema: z.ZodType<unknown>): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return false;
  return !schema.safeParse(trimmed).success;
}

export function getPublicEnv() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const rawAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL ?? '';

  return {
    NEXT_PUBLIC_SUPABASE_URL: parseField(rawUrl, supabaseUrlSchema, ''),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: parseField(rawAnon, min20SecretSchema, ''),
    NEXT_PUBLIC_APP_URL: parseField(rawAppUrl, urlStringSchema, ''),
  };
}

export function isSupabasePublicConfigured(): boolean {
  const env = getPublicEnv();
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getServerEnv() {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv() must only be called on the server.');
  }

  return {
    SUPABASE_SERVICE_ROLE_KEY: parseField(process.env.SUPABASE_SERVICE_ROLE_KEY, min20SecretSchema, ''),
    GEMINI_API_KEY: parseField(process.env.GEMINI_API_KEY, min10SecretSchema, ''),
    OPENAI_API_KEY: parseField(process.env.OPENAI_API_KEY, min10SecretSchema, ''),
    OPENAI_MODEL: parseField(process.env.OPENAI_MODEL, z.string().trim().min(2), 'gpt-4o-mini'),
    ANTHROPIC_API_KEY: parseField(process.env.ANTHROPIC_API_KEY, min10SecretSchema, ''),
    ANTHROPIC_MODEL: parseField(
      process.env.ANTHROPIC_MODEL,
      z.string().trim().min(2),
      'claude-3-5-sonnet-latest'
    ),
    PERPLEXITY_API_KEY: parseField(process.env.PERPLEXITY_API_KEY, min10SecretSchema, ''),
    PERPLEXITY_MODEL: parseField(process.env.PERPLEXITY_MODEL, z.string().trim().min(2), 'sonar'),
    AI_PROVIDER: parseField(process.env.AI_PROVIDER?.toLowerCase(), aiProviderSchema, 'gemini'),
    GEMINI_MODEL: parseField(
      process.env.GEMINI_MODEL,
      z.string().trim().min(3),
      APPROVED_DEFAULT_GEMINI_MODEL
    ),
    GEMINI_GROUNDING_ENABLED: parseField(
      process.env.GEMINI_GROUNDING_ENABLED?.toLowerCase(),
      booleanStringSchema,
      'true'
    ),
    INTEGRATION_ENCRYPTION_KEY: parseField(
      process.env.INTEGRATION_ENCRYPTION_KEY,
      min32SecretSchema,
      ''
    ),
    CRON_SECRET: parseField(process.env.CRON_SECRET, min16SecretSchema, ''),
    APP_URL: parseField(process.env.APP_URL, urlStringSchema, ''),
    GOOGLE_CLIENT_ID: (process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    GOOGLE_CLIENT_SECRET: (process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
    RAZORPAY_KEY_ID: (process.env.RAZORPAY_KEY_ID ?? '').trim(),
    RAZORPAY_KEY_SECRET: (process.env.RAZORPAY_KEY_SECRET ?? '').trim(),
    RAZORPAY_WEBHOOK_SECRET: (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim(),
    STRIPE_SECRET_KEY: (process.env.STRIPE_SECRET_KEY ?? '').trim(),
    STRIPE_WEBHOOK_SECRET: (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim(),
    EMAIL_PROVIDER: parseField(
      process.env.EMAIL_PROVIDER?.toLowerCase(),
      emailProviderSchema,
      'none'
    ),
    EMAIL_PROVIDER_API_KEY: (process.env.EMAIL_PROVIDER_API_KEY ?? '').trim(),
    EMAIL_FROM_ADDRESS: (process.env.EMAIL_FROM_ADDRESS ?? '').trim() || 'notifications@citevy.ai',
    PLATFORM_ADMIN_EMAILS: (process.env.PLATFORM_ADMIN_EMAILS ?? '').trim(),
    DATAFORSEO_LOGIN: (process.env.DATAFORSEO_LOGIN ?? '').trim(),
    DATAFORSEO_PASSWORD: (process.env.DATAFORSEO_PASSWORD ?? '').trim(),
    SERPER_API_KEY: (process.env.SERPER_API_KEY ?? '').trim(),
    SERPAPI_API_KEY: (process.env.SERPAPI_API_KEY ?? '').trim(),
  };
}

function getInvalidPublicEnvNames(): string[] {
  const invalid: string[] = [];
  if (isNonEmptyInvalid(process.env.NEXT_PUBLIC_SUPABASE_URL, supabaseUrlSchema)) {
    invalid.push('NEXT_PUBLIC_SUPABASE_URL');
  }
  if (isNonEmptyInvalid(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, min20SecretSchema)) {
    invalid.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }
  if (isNonEmptyInvalid(process.env.NEXT_PUBLIC_APP_URL, urlStringSchema)) {
    invalid.push('NEXT_PUBLIC_APP_URL');
  }
  return invalid;
}

function getInvalidServerEnvNames(): string[] {
  if (typeof window !== 'undefined') return [];
  const invalid: string[] = [];
  if (isNonEmptyInvalid(process.env.SUPABASE_SERVICE_ROLE_KEY, min20SecretSchema)) {
    invalid.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  if (isNonEmptyInvalid(process.env.GEMINI_API_KEY, min10SecretSchema)) {
    invalid.push('GEMINI_API_KEY');
  }
  if (isNonEmptyInvalid(process.env.OPENAI_API_KEY, min10SecretSchema)) {
    invalid.push('OPENAI_API_KEY');
  }
  if (isNonEmptyInvalid(process.env.ANTHROPIC_API_KEY, min10SecretSchema)) {
    invalid.push('ANTHROPIC_API_KEY');
  }
  if (isNonEmptyInvalid(process.env.PERPLEXITY_API_KEY, min10SecretSchema)) {
    invalid.push('PERPLEXITY_API_KEY');
  }
  if (isNonEmptyInvalid(process.env.INTEGRATION_ENCRYPTION_KEY, min32SecretSchema)) {
    invalid.push('INTEGRATION_ENCRYPTION_KEY');
  }
  if (isNonEmptyInvalid(process.env.CRON_SECRET, min16SecretSchema)) {
    invalid.push('CRON_SECRET');
  }
  if (isNonEmptyInvalid(process.env.APP_URL, urlStringSchema)) {
    invalid.push('APP_URL');
  }
  return invalid;
}

export function getEnvDiagnostics() {
  const pub = getPublicEnv();
  const srv = typeof window === 'undefined' ? getServerEnv() : null;
  const supabaseUrlConfigured = Boolean(pub.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKeyConfigured = Boolean(pub.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const supabaseConfigured = supabaseUrlConfigured && supabaseAnonKeyConfigured;
  const invalidVariableNames = [
    ...getInvalidPublicEnvNames(),
    ...getInvalidServerEnvNames(),
  ];

  return {
    supabaseConfigured,
    onboardingReady: supabaseConfigured,
    serviceRoleConfigured: Boolean(srv?.SUPABASE_SERVICE_ROLE_KEY),
    geminiConfigured: Boolean(srv?.GEMINI_API_KEY),
    openaiConfigured: Boolean(srv?.OPENAI_API_KEY),
    anthropicConfigured: Boolean(srv?.ANTHROPIC_API_KEY),
    perplexityConfigured: Boolean(srv?.PERPLEXITY_API_KEY),
    aiProvider: srv?.AI_PROVIDER ?? 'gemini',
    geminiGroundingEnabled: srv ? srv.GEMINI_GROUNDING_ENABLED === 'true' : false,
    encryptionKeyConfigured: Boolean(srv?.INTEGRATION_ENCRYPTION_KEY),
    cronSecretConfigured: Boolean(srv?.CRON_SECRET),
    googleOAuthConfigured: Boolean(srv?.GOOGLE_CLIENT_ID && srv?.GOOGLE_CLIENT_SECRET),
    razorpayConfigured: Boolean(srv?.RAZORPAY_KEY_ID && srv?.RAZORPAY_KEY_SECRET),
    stripeConfigured: Boolean(srv?.STRIPE_SECRET_KEY),
    emailProviderConfigured: Boolean(srv && srv.EMAIL_PROVIDER !== 'none' && srv.EMAIL_PROVIDER_API_KEY),
    dataforseoConfigured: Boolean(srv?.DATAFORSEO_LOGIN && srv?.DATAFORSEO_PASSWORD),
    serperConfigured: Boolean(srv?.SERPER_API_KEY),
    serpapiConfigured: Boolean(srv?.SERPAPI_API_KEY),
    requiredForOnboarding: {
      NEXT_PUBLIC_SUPABASE_URL: supabaseUrlConfigured,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseAnonKeyConfigured,
    },
    serverSideConfiguration: {
      SUPABASE_SERVICE_ROLE_KEY: Boolean(srv?.SUPABASE_SERVICE_ROLE_KEY),
      GEMINI_API_KEY: Boolean(srv?.GEMINI_API_KEY),
      OPENAI_API_KEY: Boolean(srv?.OPENAI_API_KEY),
      ANTHROPIC_API_KEY: Boolean(srv?.ANTHROPIC_API_KEY),
      PERPLEXITY_API_KEY: Boolean(srv?.PERPLEXITY_API_KEY),
      INTEGRATION_ENCRYPTION_KEY: Boolean(srv?.INTEGRATION_ENCRYPTION_KEY),
      CRON_SECRET: Boolean(srv?.CRON_SECRET),
    },
    optionalIntegrations: {
      googleOAuthConfigured: Boolean(srv?.GOOGLE_CLIENT_ID && srv?.GOOGLE_CLIENT_SECRET),
      razorpayConfigured: Boolean(srv?.RAZORPAY_KEY_ID && srv?.RAZORPAY_KEY_SECRET),
      stripeConfigured: Boolean(srv?.STRIPE_SECRET_KEY),
      emailProviderConfigured: Boolean(srv && srv.EMAIL_PROVIDER !== 'none' && srv.EMAIL_PROVIDER_API_KEY),
      dataforseoConfigured: Boolean(srv?.DATAFORSEO_LOGIN && srv?.DATAFORSEO_PASSWORD),
      serperConfigured: Boolean(srv?.SERPER_API_KEY),
      serpapiConfigured: Boolean(srv?.SERPAPI_API_KEY),
    },
    invalidVariableNames,
  };
}
