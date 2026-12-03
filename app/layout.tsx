import type { Metadata } from 'next';
import '@/src/index.css';
import { BRAND, BRAND_ASSETS, buildBrandJsonLd } from '@/src/config/brand';

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.appUrl),
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  applicationName: BRAND.name,
  description: BRAND.longDescription,
  keywords: [
    'Citevy AI',
    'AI Visibility',
    'Search Autopilot',
    'GEO',
    'AEO',
    'AIO',
    'Technical SEO',
    'Local SEO',
    'AI Search Optimization',
    'Autonomous Search Growth Platform',
  ],
  icons: {
    icon: [
      { url: BRAND_ASSETS.favicon, sizes: 'any' },
      { url: BRAND_ASSETS.appIcon, type: 'image/png', sizes: '192x192' },
    ],
    apple: [{ url: BRAND_ASSETS.appleIcon, sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: `${BRAND.promise} ${BRAND.shortDescription}`,
    siteName: BRAND.name,
    type: 'website',
    images: [
      {
        url: BRAND_ASSETS.ogImage,
        width: 1200,
        height: 630,
        alt: `${BRAND.name} — ${BRAND.tagline}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: `${BRAND.promise} ${BRAND.shortDescription}`,
    images: [BRAND_ASSETS.ogImage],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = JSON.stringify(buildBrandJsonLd()).replace(/</g, '\\u003c');

  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Spline+Sans+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
      </head>
      <body className="min-h-screen bg-[#080b16] text-[#f5f7ff] font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
