
# 🚀 Citevy AI

### Be Found. Be Recommended. Grow Everywhere.

**Citevy AI** is an AI-powered search growth and visibility platform designed to help businesses improve their presence across Google Search and AI-powered discovery platforms.

It combines Technical SEO, Answer Engine Optimization (AEO), Generative Engine Optimization (GEO), AI Visibility Intelligence, Content Optimization, Competitor Research, and Autonomous Optimization Workflows into one unified platform.

---

## ✨ Features

- **Website Crawling & Technical SEO** — Crawl websites, discover pages, analyze technical issues, and identify optimization opportunities.
- **SEO Intelligence** — Analyze technical SEO signals and search optimization opportunities.
- **Answer Engine Optimization (AEO)** — Improve content visibility across answer-driven search experiences.
- **Generative Engine Optimization (GEO)** — Optimize content for AI-powered search and generative discovery.
- **AI Visibility Intelligence** — Research AI prompts, citations, and brand visibility.
- **Competitor Intelligence** — Analyze competitors and discover growth opportunities.
- **Content Studio** — Generate and manage AI-assisted SEO content.
- **Local SEO** — Improve local business search visibility.
- **AI Crawler Auditor** — Inspect website accessibility for AI crawlers and search bots.
- **Landing Page Intelligence** — Analyze landing pages and optimization opportunities.
- **Citation Intelligence** — Research citation opportunities for AI visibility.
- **Agency Workspace** — Manage organizations, clients, and websites.
- **Autopilot Automation** — Controlled optimization with approvals, execution, verification, and rollback.
- **Billing & Subscriptions** — SaaS billing and payment infrastructure.
- **Developer API** — Infrastructure for programmatic platform access.
- **Integrations** — Connect supported external services.

> Feature availability depends on database configuration, API credentials, permissions, and enabled integrations.

---

## 🧠 Platform Engines

| Engine | Purpose |
|---|---|
| SEO Strategy | Technical and organic search optimization |
| Website Crawler | Website discovery and technical analysis |
| AEO Engine | Answer engine optimization |
| GEO Engine | Generative search optimization |
| AI Visibility | AI discovery and brand monitoring |
| Competitor Intelligence | Competitive research |
| Content Studio | AI-assisted content workflows |
| Local SEO | Local search optimization |
| Landing Intelligence | Landing page analysis |
| Citation Intelligence | Citation opportunities |
| AI Crawler Auditor | AI bot accessibility |
| Autopilot | Controlled SEO automation |
| Agency Workspace | Multi-client management |
| Analytics | Visibility and performance insights |
| Integrations | External connectivity |

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| Next.js 16 | Full-stack framework |
| React 19 | User interface |
| TypeScript | Type-safe development |
| Tailwind CSS 4 | Styling |
| Supabase | Database and authentication |
| PostgreSQL | Relational database |
| Google GenAI SDK | AI integration |
| Gemini | Generative AI |
| Zod | Schema validation |
| Vitest | Testing |
| Motion | Animations |
| Lucide React | Icons |
| Vercel | Deployment |

---

## 📁 Project Structure

```text
RankPilot-AI/
│
├── app/
│   ├── api/
│   │   ├── crawl/              # Website crawling
│   │   ├── ai/                 # AI workflows
│   │   ├── aeo/                # Answer optimization
│   │   ├── geo/                # Generative optimization
│   │   ├── aio/                # AI visibility
│   │   ├── autopilot/          # Automation workflows
│   │   ├── agency/             # Agency operations
│   │   ├── billing/            # Billing and payments
│   │   └── integrations/       # External integrations
│   │
│   └── ...                     # App Router pages
│
├── components/                 # Reusable UI components
├── lib/                        # Shared utilities
├── public/                     # Static assets
├── supabase/                   # Database migrations
├── tests/                      # Automated tests
│
├── .env.example                # Environment template
├── next.config.ts
├── package.json
└── README.md
```

---

## ⚙️ Installation & Setup

### Prerequisites

- Node.js compatible with Next.js 16
- npm
- Git
- Supabase project
- Google Gemini API credentials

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

Create your environment file:

```bash
cp .env.example .env.local
```

Configure the required credentials:

- Supabase URL
- Supabase public/anonymous key
- Supabase service-role key (server-side only)
- Google Gemini API key
- Encryption configuration
- External integration credentials
- Payment provider credentials (when enabled)

Never commit `.env.local` or expose private API keys.

### 4. Start development server

```bash
npm run dev
```

Open your browser:

```text
http://localhost:3000
```

### 5. Build for production

```bash
npm run build
```

---

## 📦 Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start development server |
| `npm run build` | Build production application |
| `npm start` | Start production server |
| `npm run lint` | Run configured code checks |
| `npm test` | Execute Vitest tests |
| `npm run clean` | Clean generated build artifacts |

---

## 🏗️ Platform Architecture

```text
                  CITEVY AI
                      |
          ┌───────────┴───────────┐
          |                       |
       FRONTEND                BACKEND
          |                       |
    Next.js / React          API Routes
          |                       |
          └───────────┬───────────┘
                      |
               SERVICE LAYER
                      |
        ┌─────────────┼─────────────┐
        |             |             |
     Supabase       Gemini      Integrations
        |             |             |
        └─────────────┼─────────────┘
                      |
               AI SEO ENGINES
                      |
       SEO / AEO / GEO / AIO / LOCAL
                      |
                  AUTOPILOT
                      |
          Approval / Execution /
           Verification / Rollback
```

---

## 🤖 Autopilot Workflow

Citevy AI uses a controlled automation architecture.

1. Identify optimization opportunities.
2. Generate recommended changes.
3. Validate proposed changes.
4. Request approval where required.
5. Execute authorized optimizations.
6. Verify the results.
7. Support rollback where applicable.

---

## 🔐 Security

- Supabase authentication and database access controls.
- Organization-level data isolation.
- Role-based access control (RBAC).
- Server-side handling of sensitive credentials.
- Encrypted integration credentials.
- SSRF protection for website crawling.
- Input validation using Zod.
- Payment webhook signature verification.
- Controlled Autopilot execution.
- Approval and rollback safeguards.

---

## 🌐 Deployment

Citevy AI is designed for deployment on Vercel.

### Deploy using GitHub

1. Push your project to GitHub.
2. Open Vercel.
3. Import the `RankPilot-AI` repository.
4. Configure production environment variables.
5. Verify Supabase connectivity.
6. Configure Gemini and required integrations.
7. Deploy the application.
8. Run production smoke tests.

**Live Project:** https://rankpilotai-mu.vercel.app

---

## 🗺️ Development Roadmap

- [x] Next.js application architecture
- [x] Supabase database integration
- [x] Website crawling infrastructure
- [x] SEO and AI optimization modules
- [x] Gemini AI integration
- [x] Autopilot workflow infrastructure
- [x] Agency and organization foundations
- [x] SaaS commercial architecture
- [ ] Expanded analytics and reporting
- [ ] More external integrations
- [ ] Advanced AI citation tracking
- [ ] Expanded automation capabilities
- [ ] Production-ready subscription lifecycle

---

## 🎯 Our Vision

Search is evolving.

Businesses are no longer competing only for traditional search rankings. They also need to become discoverable, understandable, and recommendable across AI-powered search experiences.

Citevy AI aims to bring these capabilities together into one intelligent search-growth platform.

**One platform. Multiple search engines. Smarter growth.**

---

## 🤝 Contributing

Contributions, suggestions, and feedback are welcome.

- Report bugs through GitHub Issues.
- Suggest new features.
- Submit pull requests.
- Help improve documentation.

---

## 📄 License

License information will be added when the project license is finalized.

---

**Built with ❤️ by Rayyan Khan**

*Citevy AI — Be Found. Be Recommended. Grow Everywhere.*
