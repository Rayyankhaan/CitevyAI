import type { MetadataRoute } from 'next';
import { BRAND, BRAND_ASSETS, BRAND_COLORS } from '@/src/config/brand';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name} — ${BRAND.tagline}`,
    short_name: BRAND.name,
    description: BRAND.shortDescription,
    start_url: '/',
    display: 'standalone',
    background_color: BRAND_COLORS.midnightNavy,
    theme_color: BRAND_COLORS.midnightNavy,
    icons: [
      {
        src: BRAND_ASSETS.appIcon,
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: BRAND_ASSETS.symbolDark,
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
