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
  GOOGLE_CLIENT_ID: z.string().trim().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().trim().optional().default(''),
  RAZORPAY_KEY_ID: z.string().trim().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().trim().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional().default(''),
  STRIPE_SECRET_KEY: z.string().trim().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().trim().optional().default(''),
  EMAIL_PROVIDER: z.enum(['none', 'resend', 'postmark', 'webhook']).optional().default('none'),
  EMAIL_PROVIDER_API_KEY: z.string().trim().optional().default(''),
  EMAIL_FROM_ADDRESS: z.string().trim().optional().default('notifications@citevy.ai'),
  PLATFORM_ADMIN_EMAILS: z.string().trim().optional().default(''),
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
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? '',
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET ?? '',
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID ?? '',
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET ?? '',
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? '',
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? '',
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || 'none',
    EMAIL_PROVIDER_API_KEY: process.env.EMAIL_PROVIDER_API_KEY ?? '',
    EMAIL_FROM_ADDRESS: process.env.EMAIL_FROM_ADDRESS || 'notifications@citevy.ai',
    PLATFORM_ADMIN_EMAILS: process.env.PLATFORM_ADMIN_EMAILS ?? '',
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
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      RAZORPAY_WEBHOOK_SECRET: '',
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      EMAIL_PROVIDER: 'none' as const,
      EMAIL_PROVIDER_API_KEY: '',
      EMAIL_FROM_ADDRESS: 'notifications@citevy.ai',
      PLATFORM_ADMIN_EMAILS: '',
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
    googleOAuthConfigured: Boolean(srv?.GOOGLE_CLIENT_ID && srv?.GOOGLE_CLIENT_SECRET),
    razorpayConfigured: Boolean(srv?.RAZORPAY_KEY_ID && srv?.RAZORPAY_KEY_SECRET),
    stripeConfigured: Boolean(srv?.STRIPE_SECRET_KEY),
    emailProviderConfigured: Boolean(srv && srv.EMAIL_PROVIDER !== 'none' && srv.EMAIL_PROVIDER_API_KEY),
  };
}
