import type { Metadata } from 'next';
import '@/src/index.css';

export const metadata: Metadata = {
  title: 'RankPilot AI — Autonomous Search Growth Platform',
  description:
    'Helps businesses grow visibility across search engines and AI discovery with SEO audits, brand tracking, competitor insights, content tools, and automated optimization.',
  icons: {
    icon: '/assets/aistudio/favicon_e83dfb12.png',
  },
  openGraph: {
    title: 'RankPilot AI — Autonomous Search Growth Platform',
    description:
      'One intelligent platform to improve your visibility across Google Search, AI Answer Engines, and Local SEO.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RankPilot AI — Autonomous Search Growth Platform',
    description:
      'One intelligent platform to improve your visibility across Google Search, AI Answer Engines, and Local SEO.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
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
      </head>
      <body className="min-h-screen bg-[#080b16] text-[#f8fafc] font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
