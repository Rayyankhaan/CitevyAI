# 🚀 RankPilot AI

**Be Found. Be Recommended. Grow Everywhere.**

RankPilot AI is an autonomous search-growth platform designed to help businesses improve their visibility across Google Search and AI-powered discovery experiences. It brings technical SEO, Answer Engine Optimization (AEO), Generative Engine Optimization (GEO), AI visibility analysis, content workflows, and guarded optimization automation into one platform.

---

## ✨ Features

- **Website Crawling & Audits** — Run crawl jobs, build page inventories, and inspect technical findings.
- **SEO Analysis** — Organize technical search findings and optimization opportunities.
- **AEO & GEO Workflows** — Support answer-engine and generative-engine visibility analysis.
- **AI Visibility** — Work with AI prompts, citation data, recommendations, and content workflows.
- **Content Assistance** — Generate and manage search-focused content recommendations.
- **Agency Operations** — Manage client workflows and bulk audit operations.
- **Autopilot Workflows** — Plan optimizations with safety checks, approvals, execution, verification, and rollback endpoints.
- **Billing & Developer Access** — Includes billing, payment webhook, and developer-key API modules.
- **External Integrations** — Google integration and integration-health routes are included; availability depends on configuration and credentials.

> External services and production workflows require the appropriate database, credentials, permissions, and deployment configuration.

---

## 🧰 Tech Stack

- **Framework:** Next.js 16 (App Router)
- **UI:** React 19
- **Language:** TypeScript
- **Database & Authentication:** Supabase
- **AI Integration:** Google GenAI SDK
- **Validation:** Zod
- **Testing:** Vitest
- **Styling:** Tailwind CSS 4
- **Motion & Icons:** Motion and Lucide React

---

## 📁 Project Structure

```
RankPilot-AI/
├── app/
│   └── api/
│       ├── crawl/           # Crawl jobs, pages, and findings
│       ├── ai/              # AI workflows
│       ├── aeo/             # Answer Engine Optimization
│       ├── geo/             # Generative Engine Optimization
│       ├── aio/             # AI visibility workflows
│       ├── autopilot/       # Guarded optimization workflows
│       ├── agency/          # Agency client operations
│       └── billing/         # Billing and webhook handlers
├── .env.example             # Environment variable template
├── package.json
└── ...
```

---

## ⚙️ Installation & Setup

### Prerequisites

- Node.js compatible with the installed Next.js version
- npm
- Supabase project and credentials
- Google GenAI credentials for AI-powered features
- Any additional credentials required by enabled integrations

### 1. Clone the repository

```bash
git clone https://github.com/Rayyankhaan/RankPilot-AI.git
cd RankPilot-AI
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example environment file:

```bash
cp .env.example .env.local
```

Fill in the required values for Supabase, Google AI, and any external integrations you enable. Never commit populated environment files or production secrets.

### 4. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## 🛠️ Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm start` | Start the production server |
| `npm run lint` | Run TypeScript checks |
| `npm test` | Run the Vitest test suite |
| `npm run clean` | Remove generated build artifacts |

---

## 🧭 Core Platform Areas

| Area | Purpose |
|---|---|
| Crawl | Website crawl jobs, page inventories, and technical findings |
| SEO / AEO / GEO / AIO | Search and AI discovery visibility workflows |
| Autopilot | Controlled optimization planning and execution endpoints |
| Agency | Client management and bulk audit operations |
| Billing | Billing and payment webhook handling |
| Integrations | Google integration and integration health |

---

## 🌐 Deployment

RankPilot AI is built with Next.js and can be deployed to a compatible hosting platform such as Vercel.

1. Push the repository to GitHub.
2. Import it into your hosting provider.
3. Add the required environment variables in the deployment dashboard.
4. Confirm Supabase policies, database configuration, and external integration credentials.
5. Deploy and run production smoke tests for the enabled modules.

Do not assume an integration is live until its credentials, permissions, callbacks, and production configuration have been verified.

---

## 🔐 Security

- Keep API keys and service-role credentials server-side.
- Enforce authentication and authorization for tenant, agency, and billing operations.
- Treat all crawl targets and fetched website content as untrusted input.
- Preserve SSRF protections in the crawler.
- Keep approval, verification, and rollback safeguards for automated changes.
- Verify payment webhook signatures and never commit customer data or secrets.

---

## 🧪 Development Checks

Before submitting changes, run:

```bash
npm run lint
npm test
npm run build
```

---

## 🤝 Contributing

Contributions and feedback are welcome. Open an issue to discuss substantial changes, report bugs, or suggest new search-growth workflows.

---

Built for businesses that want to be discovered in search and recommended by AI.
