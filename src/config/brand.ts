import { PRODUCTION_APP_URL, normalizeAppOrigin } from '../lib/appUrl';

export const BRAND = {
  name: 'Citevy AI',
  wordmark: 'Citevy',
  badgeText: 'AI',
  tagline: 'The AI Visibility & Search Autopilot',
  promise: 'Be Found. Be Recommended. Grow Everywhere.',
  category: 'Autonomous Search Growth Platform',
  shortDescription:
    'Autonomous Search Growth Platform across Google Search, AI Answer Engines, and Local SEO.',
  longDescription:
    'Citevy AI is The AI Visibility & Search Autopilot. Unify technical SEO, AEO, GEO, AIO, Local SEO, competitor intelligence, content studio, and governed AutoPilot execution in one workspace.',
  domain: 'citevyai.vercel.app',
  appUrl: normalizeAppOrigin(process.env.NEXT_PUBLIC_APP_URL) || PRODUCTION_APP_URL,
  supportEmail: 'support@citevy.ai',
  previewUserEmail: 'preview@citevy.ai',
  crawlerUserAgent: 'CitevyBot/1.0 (+https://citevyai.vercel.app/crawler)',
  autopilotUserAgent: 'Citevy-AutoPilot/1.0',
  integrationCheckUserAgent: 'Citevy-IntegrationCheck/1.0',
  legalNotice: '© 2026 Citevy AI. All rights reserved.',
} as const;

export const BRAND_ASSETS = {
  symbol: '/brand/citevy-symbol.png',
  symbolDark: '/brand/citevy-symbol-dark.png',
  fullLogoDark: '/brand/citevy-logo-dark.png',
  ogImage: '/brand/citevy-og.png',
  favicon: '/favicon.ico',
  appIcon: '/icon.png',
  appleIcon: '/apple-icon.png',
} as const;

export const BRAND_COLORS = {
  midnightNavy: '#080B16',
  darkPanel: '#101629',
  electricBlue: '#5278FF',
  neonViolet: '#8B5CF6',
  cyan: '#22D3EE',
  primaryText: '#F5F7FF',
  secondaryText: '#929CB3',
} as const;

export function buildBrandJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: BRAND.name,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description: BRAND.longDescription,
    url: BRAND.appUrl,
    slogan: BRAND.promise,
    image: `${BRAND.appUrl}${BRAND_ASSETS.ogImage}`,
    publisher: {
      '@type': 'Organization',
      name: BRAND.name,
      url: BRAND.appUrl,
      logo: `${BRAND.appUrl}${BRAND_ASSETS.symbolDark}`,
    },
  };
}
