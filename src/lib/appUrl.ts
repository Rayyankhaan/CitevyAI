import { getPublicEnv, getServerEnv } from './env';

export const PRODUCTION_APP_URL = 'https://citevyai.vercel.app';
export const SUPABASE_PROJECT_REF = 'epiobgacfncksxaaszjh';
export const SUPABASE_OAUTH_CALLBACK_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co/auth/v1/callback`;

export const LEGACY_PRODUCTION_HOSTS = new Set(['rankpilotai-mu.vercel.app']);

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    lower === '::1' ||
    lower === '0.0.0.0'
  );
}

export function isLegacyProductionHostname(hostname: string): boolean {
  return LEGACY_PRODUCTION_HOSTS.has(hostname.trim().toLowerCase());
}

/**
 * Normalizes a candidate origin URL and rewrites legacy deployment hosts to PRODUCTION_APP_URL.
 * Returns null if invalid or non-http(s).
 */
export function normalizeAppOrigin(rawUrl: string | undefined | null): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isLegacyProductionHostname(parsed.hostname)) {
      return PRODUCTION_APP_URL;
    }
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Strictly validates an internal navigation path to prevent open redirects and /auth loops.
 */
export function sanitizeNextPath(
  rawNext: string | null | undefined,
  fallback = '/dashboard'
): string {
  const safeFallback =
    fallback.startsWith('/') && !fallback.startsWith('//') ? fallback : '/dashboard';
  if (!rawNext) return safeFallback;

  const trimmed = rawNext.trim();
  if (!trimmed) return safeFallback;

  // Reject scheme-relative, protocol-prefixed, backslash, whitespace/control, or encoded bypass attempts
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    trimmed.includes('://') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return safeFallback;
  }

  try {
    const parsed = new URL(trimmed, PRODUCTION_APP_URL);
    if (parsed.origin !== PRODUCTION_APP_URL) {
      return safeFallback;
    }
    // Prevent redirect loops back into auth endpoints or internal API routes
    if (
      parsed.pathname === '/auth' ||
      parsed.pathname.startsWith('/auth/') ||
      parsed.pathname.startsWith('/api/')
    ) {
      return safeFallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return safeFallback;
  }
}

/**
 * Resolves the canonical post-authentication destination based on onboarding completion.
 */
export function resolvePostAuthDestination(params: {
  rawNext?: string | null;
  onboardingComplete: boolean;
  allowExplicitAddMode?: boolean;
}): string {
  const safeNext = sanitizeNextPath(params.rawNext, '/dashboard');
  let parsed: URL;
  try {
    parsed = new URL(safeNext, PRODUCTION_APP_URL);
  } catch {
    return params.onboardingComplete ? '/dashboard' : '/onboarding';
  }

  if (!params.onboardingComplete) {
    if (parsed.pathname === '/onboarding') {
      return `${parsed.pathname}${parsed.search}`;
    }
    return '/onboarding';
  }

  if (parsed.pathname === '/onboarding') {
    const hasAddFlag =
      parsed.searchParams.get('add') === '1' || parsed.searchParams.has('domain');
    if (params.allowExplicitAddMode && hasAddFlag) {
      return `${parsed.pathname}${parsed.search}`;
    }
    return '/dashboard';
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Resolves the browser origin used for client-initiated OAuth signInWithOAuth redirectTo.
 * Preserves localhost/127.0.0.1 for local development while enforcing citevyai.vercel.app
 * in production and replacing any legacy deployment host.
 */
export function resolveClientAppOrigin(): string {
  const pub = getPublicEnv();
  const configuredOrigin = normalizeAppOrigin(pub.NEXT_PUBLIC_APP_URL);

  if (typeof window !== 'undefined' && window.location) {
    const { hostname, origin } = window.location;
    if (isLocalHostname(hostname)) {
      return normalizeAppOrigin(origin) ?? 'http://localhost:3000';
    }
    if (configuredOrigin) {
      try {
        const cfgHost = new URL(configuredOrigin).hostname;
        if (!isLocalHostname(cfgHost)) {
          return configuredOrigin;
        }
      } catch {
        // fallback below
      }
    }
    if (isLegacyProductionHostname(hostname)) {
      return PRODUCTION_APP_URL;
    }
    return normalizeAppOrigin(origin) ?? PRODUCTION_APP_URL;
  }

  if (configuredOrigin) {
    return configuredOrigin;
  }
  return PRODUCTION_APP_URL;
}

export function buildClientOAuthCallbackUrl(nextPath = '/dashboard'): string {
  const origin = resolveClientAppOrigin();
  const safeNext = sanitizeNextPath(nextPath, '/dashboard');
  const callbackUrl = new URL('/auth/callback', origin);
  callbackUrl.searchParams.set('next', safeNext);
  return callbackUrl.toString();
}

export interface RequestLikeForOrigin {
  headers?: Headers;
  nextUrl?: URL;
  url?: string;
}

/**
 * Resolves the canonical server-side origin for OAuth callbacks, redirects, billing return URLs,
 * and invitation links. Preserves localhost during local development, honors non-legacy
 * APP_URL / NEXT_PUBLIC_APP_URL, and rewrites legacy rankpilotai-mu.vercel.app hosts.
 */
export function resolveServerAppOrigin(request?: RequestLikeForOrigin): string {
  const pub = getPublicEnv();
  const srv = getServerEnv();

  const forwardedHostRaw = request?.headers?.get('x-forwarded-host') ?? '';
  const forwardedHost = forwardedHostRaw.split(',')[0]?.trim() ?? '';
  const forwardedProtoRaw = request?.headers?.get('x-forwarded-proto') ?? '';
  const forwardedProto = forwardedProtoRaw.split(',')[0]?.trim() || 'https';

  const requestUrl = request?.nextUrl ?? (request?.url ? new URL(request.url) : null);
  const effectiveHost = forwardedHost || requestUrl?.host || '';
  const effectiveHostname = effectiveHost.split(':')[0]?.toLowerCase() ?? '';

  if (effectiveHostname && isLocalHostname(effectiveHostname)) {
    const localProto =
      forwardedProto === 'http' || requestUrl?.protocol === 'http:' ? 'http' : 'https';
    return `${localProto}://${effectiveHost}`;
  }

  const configuredCandidates = [srv.APP_URL, pub.NEXT_PUBLIC_APP_URL];
  for (const candidate of configuredCandidates) {
    const normalized = normalizeAppOrigin(candidate);
    if (!normalized) continue;
    try {
      const host = new URL(normalized).hostname;
      if (!isLocalHostname(host)) {
        return normalized;
      }
    } catch {
      // ignore invalid
    }
  }

  if (effectiveHost) {
    if (isLegacyProductionHostname(effectiveHostname)) {
      return PRODUCTION_APP_URL;
    }
    const normalized = normalizeAppOrigin(`${forwardedProto}://${effectiveHost}`);
    if (normalized) return normalized;
  }

  if (requestUrl) {
    const normalized = normalizeAppOrigin(requestUrl.origin);
    if (normalized) return normalized;
  }

  return PRODUCTION_APP_URL;
}
