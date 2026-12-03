# RankPilot AI

**Be Found. Be Recommended. Grow Everywhere.**

RankPilot AI is a search-growth platform for businesses seeking to improve visibility across traditional search engines and AI-powered discovery experiences. The repository contains a Next.js application with API modules for crawling, SEO/AEO/GEO analysis, AI visibility, content workflows, agency operations, and controlled optimization automation.

## Capabilities

- Website crawl jobs, page inventories, technical findings, and crawler audits.
- SEO, answer-engine optimization (AEO), generative-engine optimization (GEO), and AI visibility workflows.
- AI prompt management, citation data, recommendations, and content generation.
- Agency client management and bulk audits.
- Autopilot planning, safety checks, approvals, execution, verification, and rollback endpoints.
- Billing, payment webhooks, developer keys, Google integration, and integration health routes.

Availability of external integrations depends on valid credentials, database setup, and deployment configuration.

## Technology

Next.js App Router, React, TypeScript, Supabase, Google GenAI SDK, Zod, Vitest, and Tailwind CSS.

## Getting started

1. Install a compatible Node.js version.
2. Run npm install.
3. Copy .env.example to .env.local and configure required services.
4. Run npm run dev and open http://localhost:3000.

## Commands

- npm run dev — development server
- npm run build — production build
- npm start — production server
- npm run lint — TypeScript checks
- npm test — Vitest suite

## Repository layout

- app/api/crawl — crawl jobs, pages, and findings
- app/api/ai, app/api/aeo, app/api/geo, app/api/aio — AI and search visibility
- app/api/autopilot — guarded optimization workflows
- app/api/agency — agency client operations
- app/api/billing — billing and webhook handlers
- .env.example — environment variable template

## Security

Treat crawl targets as untrusted input and preserve SSRF protections. Keep credentials server-side, enforce authorization for tenant and billing operations, and retain approval and rollback safeguards for automated changes. Never commit production secrets or customer data.

## Development checks

Run npm run lint, npm test, and npm run build before submitting changes.
