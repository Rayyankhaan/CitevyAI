import { useEffect, useMemo, useState } from "react";

type View = "marketing" | "signup" | "onboarding" | "app";
type IconName =
  | "arrow"
  | "bell"
  | "bolt"
  | "chart"
  | "check"
  | "chevron"
  | "close"
  | "command"
  | "content"
  | "globe"
  | "grid"
  | "link"
  | "menu"
  | "moon"
  | "search"
  | "settings"
  | "shield"
  | "spark"
  | "sun"
  | "target"
  | "users";

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    bolt: <path d="m13 2-9 12h7l-1 8 9-12h-7z" />,
    chart: <><path d="M4 19V9" /><path d="M10 19V5" /><path d="M16 19v-7" /><path d="M22 19H2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    close: <><path d="m6 6 12 12" /><path d="M18 6 6 18" /></>,
    command: <path d="M9 6V5a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />,
    content: <><path d="M4 4h16v16H4z" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    link: <><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
    moon: <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5z" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z" /></>,
    shield: <><path d="M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6z" /><path d="m9 12 2 2 4-4" /></>,
    spark: <><path d="m12 3 1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4z" /><path d="m18 15 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
    users: <><path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></>,
  };
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <div className="logo"><span className="logo-mark"><span /></span>{!compact && <strong>RankPilot <i>AI</i></strong>}</div>;
}

function Button({ children, variant = "primary", onClick, className = "" }: { children: React.ReactNode; variant?: "primary" | "secondary" | "ghost"; onClick?: () => void; className?: string }) {
  return <button className={`btn btn-${variant} ${className}`} onClick={onClick}>{children}</button>;
}

const engineData: Record<string, { title: string; kicker: string; description: string; icon: IconName; stats: [string, string, string][]; chartTitle: string; tasks: string[] }> = {
  "SEO Engine": { title: "SEO Engine", kicker: "Organic search intelligence", description: "Technical health, indexing, metadata, Core Web Vitals, and crawl diagnostics in one autonomous workspace.", icon: "chart", stats: [["Technical health", "92", "+4.8%"], ["Indexed pages", "1,284", "+36"], ["Critical issues", "7", "−12"]], chartTitle: "Organic visibility", tasks: ["Repair 4 broken canonical references", "Improve LCP on 8 high-intent pages", "Consolidate 12 duplicate title tags"] },
  "AEO Engine": { title: "AEO Engine", kicker: "Answer engine optimization", description: "Discover question intent, featured snippet paths, and structured answer opportunities.", icon: "target", stats: [["Answer coverage", "68%", "+8.2%"], ["Snippet wins", "34", "+6"], ["FAQ opportunities", "127", "+18"]], chartTitle: "Answer visibility", tasks: ["Add concise answer block to /pricing", "Create FAQ schema for integration pages", "Target 9 emerging comparison queries"] },
  "GEO Engine": { title: "GEO Engine", kicker: "Generative engine optimization", description: "Track where your brand is mentioned, cited, and recommended across AI discovery platforms.", icon: "globe", stats: [["AI visibility", "71%", "+11.6%"], ["Brand mentions", "486", "+64"], ["Citation share", "38%", "+5.1%"]], chartTitle: "AI recommendation share", tasks: ["Earn citations from 6 trusted industry sources", "Clarify entity signals on About page", "Expand evidence for 4 product claims"] },
  "AIO Engine": { title: "AIO Engine", kicker: "Unified search intelligence", description: "Coordinate optimization signals across search, answer, and generative engines.", icon: "spark", stats: [["Unified score", "82", "+7.4%"], ["Active signals", "2,416", "+128"], ["Recommendations", "23", "8 high impact"]], chartTitle: "Cross-engine visibility", tasks: ["Align brand definition across key pages", "Refresh 3 declining topic clusters", "Publish cross-engine product glossary"] },
  "Local SEO": { title: "Local SEO", kicker: "Multi-location command", description: "Manage profiles, rankings, reviews, NAP consistency, and location performance.", icon: "target", stats: [["Local score", "88", "+3.2%"], ["Profile views", "24.8K", "+18%"], ["NAP accuracy", "96%", "+2%"]], chartTitle: "Local discovery", tasks: ["Reply to 8 recent customer reviews", "Correct hours in 3 directories", "Add services to Austin profile"] },
  "Competitor Intelligence": { title: "Competitor Intelligence", kicker: "Market signal analysis", description: "Expose keyword, content, citation, and visibility gaps before competitors capitalize.", icon: "users", stats: [["Share of search", "24%", "+2.8%"], ["Content gaps", "41", "−9"], ["Tracked rivals", "8", "Active"]], chartTitle: "Competitive visibility", tasks: ["Close the “AI SEO tools” content gap", "Review citation velocity for Northstar", "Defend 6 high-value category queries"] },
  "Content Studio": { title: "Content Studio", kicker: "Intelligent publishing system", description: "Create evidence-led briefs, articles, FAQs, and schema optimized for human and AI discovery.", icon: "content", stats: [["Content score", "86", "+5.4%"], ["Drafts in review", "12", "4 ready"], ["Topic coverage", "73%", "+9%"]], chartTitle: "Content impact", tasks: ["Review enterprise SEO platform brief", "Approve 6 generated FAQ answers", "Refresh autonomous search guide"] },
  "AutoPilot": { title: "AutoPilot", kicker: "Supervised autonomous growth", description: "Review, approve, publish, verify, and roll back optimization changes with complete control.", icon: "bolt", stats: [["Changes deployed", "184", "+22"], ["Success rate", "97.8%", "+1.2%"], ["Awaiting approval", "6", "3 priority"]], chartTitle: "Automation impact", tasks: ["Approve structured data improvements", "Review metadata changes for 14 pages", "Verify internal linking deployment"] },
  "Citation Intelligence": { title: "Citation Intelligence", kicker: "Authority and consistency", description: "Map citations, directory coverage, source quality, and missing authority opportunities.", icon: "link", stats: [["Citation health", "84", "+6.1%"], ["Verified sources", "218", "+12"], ["Missing listings", "19", "−7"]], chartTitle: "Citation growth", tasks: ["Verify 4 high-authority listings", "Resolve 7 address inconsistencies", "Submit to 5 relevant directories"] },
  "AI Crawler Auditor": { title: "AI Crawler Auditor", kicker: "AI access diagnostics", description: "Inspect crawler access, robots policies, bot behavior, and content availability for AI systems.", icon: "shield", stats: [["Crawler access", "94%", "+3%"], ["Pages available", "1,176", "+42"], ["Policy conflicts", "3", "−5"]], chartTitle: "Crawler availability", tasks: ["Resolve GPTBot conflict in robots.txt", "Open 12 documentation pages to ClaudeBot", "Validate Google-Extended policy"] },
};

const primaryNav = ["Overview", ...Object.keys(engineData)];
const utilityNav = ["Reports", "Integrations", "Billing", "Settings"];

function MiniChart({ variant = "line" }: { variant?: "line" | "bars" }) {
  if (variant === "bars") return <div className="mini-bars">{[46, 72, 58, 88, 66, 94, 82, 100].map((height, i) => <i key={i} style={{ height: `${height}%`, animationDelay: `${i * 70}ms` }} />)}</div>;
  return <svg className="line-chart" viewBox="0 0 500 170" preserveAspectRatio="none" aria-label="Visibility trend chart"><defs><linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5278ff" stopOpacity=".3"/><stop offset="1" stopColor="#5278ff" stopOpacity="0"/></linearGradient></defs><path className="chart-area" d="M0 145 C42 138 55 112 93 118 S150 94 182 101 S233 61 272 71 S327 46 360 52 S416 22 500 31 L500 170 L0 170Z"/><path className="chart-line" d="M0 145 C42 138 55 112 93 118 S150 94 182 101 S233 61 272 71 S327 46 360 52 S416 22 500 31"/><circle cx="360" cy="52" r="4" fill="#8b5cf6" /></svg>;
}

function ScoreRing({ value = 86, size = "large" }: { value?: number; size?: "small" | "large" }) {
  return <div className={`score-ring ${size}`} style={{ "--score": `${value * 3.6}deg` } as React.CSSProperties}><div><strong>{value}</strong>{size === "large" && <span>Excellent</span>}</div></div>;
}

function Marketing({ go }: { go: (view: View) => void }) {
  const [faq, setFaq] = useState(0);
  return <div className="marketing">
    <nav className="marketing-nav shell">
      <Logo />
      <div className="nav-links"><a href="#platform">Platform</a><a href="#solutions">Solutions</a><a href="#how">How it works</a><a href="#pricing">Pricing</a></div>
      <div className="nav-actions"><button className="text-btn" onClick={() => go("signup")}>Sign in</button><Button onClick={() => go("signup")}>Get started <Icon name="arrow" size={15}/></Button></div>
    </nav>
    <main>
      <section className="hero shell">
        <div className="ambient ambient-one"/><div className="ambient ambient-two"/>
        <div className="hero-copy">
          <div className="eyebrow"><span className="pulse-dot"/> Autonomous search growth</div>
          <h1>Be Found. Be Recommended. <span>Grow Everywhere.</span></h1>
          <p>One intelligent platform to improve your visibility across search engines and AI-powered discovery.</p>
          <div className="hero-actions"><Button onClick={() => go("signup")}>Get started <Icon name="arrow" size={16}/></Button><Button variant="secondary" onClick={() => go("app")}>Explore platform</Button></div>
          <div className="hero-proof"><div className="avatar-stack"><i>R</i><i>A</i><i>N</i></div><span>Monitor your entire search ecosystem<br/><b>No credit card required</b></span></div>
        </div>
        <ProductPreview />
      </section>
      <section className="platform-strip shell"><span>Visibility intelligence across</span><div>{["Google", "Bing", "ChatGPT", "Claude", "Perplexity", "Gemini", "Copilot", "You.com"].map((x, i) => <b key={x}><i className={`platform-dot p${i}`}/>{x}</b>)}</div></section>
      <section className="intro shell" id="platform">
        <div className="section-tag">ONE INTELLIGENCE LAYER</div>
        <h2>The operating system for modern search growth</h2>
        <p>Unify traditional SEO and AI discovery signals. RankPilot turns fragmented data into a precise, prioritized growth plan.</p>
        <div className="feature-grid">
          <article className="feature-card feature-large"><div className="card-top"><span className="feature-icon"><Icon name="globe"/></span><span className="status-pill">Live signals</span></div><h3>Search Intelligence</h3><p>See where your brand appears, how it is described, and what changes will improve discoverability.</p><GlobeVisual /></article>
          <article className="feature-card"><span className="feature-icon violet"><Icon name="spark"/></span><h3>AI Recommendations</h3><p>Prioritized actions backed by impact, confidence, and effort scoring.</p><div className="recommendation"><i>01</i><span><b>Strengthen entity signals</b><small>High impact · 8 pages</small></span><em>94%</em></div><div className="recommendation"><i>02</i><span><b>Expand answer coverage</b><small>Medium effort · 14 queries</small></span><em>87%</em></div></article>
          <article className="feature-card"><span className="feature-icon cyan"><Icon name="bolt"/></span><h3>Controlled AutoPilot</h3><p>Move from insight to verified deployment with approvals and rollback built in.</p><div className="pipeline"><span className="done"><Icon name="check" size={14}/> Analyze</span><i/><span className="active"><Icon name="spark" size={14}/> Optimize</span><i/><span>Verify</span></div><div className="deploy-card"><span className="success-check"><Icon name="check"/></span><div><b>12 changes ready</b><small>All validation checks passed</small></div><Icon name="chevron" size={16}/></div></article>
        </div>
      </section>
      <section className="engines-section shell" id="solutions">
        <div className="section-heading"><div><div className="section-tag">SPECIALIZED ENGINES</div><h2>Every surface. One strategy.</h2></div><p>Purpose-built intelligence for every way customers discover, evaluate, and choose your brand.</p></div>
        <div className="engine-cards">{Object.values(engineData).slice(0, 8).map((engine, i) => <article key={engine.title}><span><Icon name={engine.icon}/></span><small>0{i + 1}</small><h3>{engine.title}</h3><p>{engine.description.split(".")[0]}.</p><a onClick={() => go("app")}>Explore engine <Icon name="arrow" size={14}/></a></article>)}</div>
      </section>
      <section className="how-section shell" id="how">
        <div className="section-tag">HOW IT WORKS</div><h2>From signal to growth loop</h2>
        <div className="steps">{[["01","Connect","Add your website and data sources in minutes."],["02","Understand","Build a unified view of search and AI visibility."],["03","Prioritize","Focus your team on evidence-backed opportunities."],["04","Improve","Deploy, verify, and measure every optimization."]].map(([n,t,d]) => <article key={n}><b>{n}</b><span className="step-line"/><h3>{t}</h3><p>{d}</p></article>)}</div>
      </section>
      <section className="pricing shell" id="pricing">
        <div className="section-tag">SIMPLE, SCALABLE PRICING</div><h2>Start growing your visibility</h2><p>Every plan includes a 14-day trial. Upgrade or cancel anytime.</p>
        <div className="pricing-grid">{[["Starter","$49","For growing teams building their search foundation.",["1 website","5,000 tracked queries","Core growth engines"]],["Growth","$149","For teams scaling across search and AI discovery.",["5 websites","25,000 tracked queries","All engines + AutoPilot"]],["Scale","Custom","For organizations requiring control and flexibility.",["Unlimited projects","Advanced RBAC & API","White-label reporting"]]].map(([name,price,desc,features],i) => <article className={i===1?"featured":""} key={name as string}>{i===1&&<span className="popular">MOST POPULAR</span>}<h3>{name}</h3><div className="price">{price}{price!=="Custom"&&<small>/ month</small>}</div><p>{desc}</p><Button variant={i===1?"primary":"secondary"} onClick={() => go("signup")}>{price==="Custom"?"Contact sales":"Start free trial"}</Button><ul>{(features as string[]).map(x=><li key={x}><Icon name="check" size={15}/>{x}</li>)}</ul></article>)}</div>
      </section>
      <section className="faq shell"><div><div className="section-tag">FAQ</div><h2>Questions, answered.</h2><p>Everything you need to know about building durable search visibility.</p></div><div className="faq-list">{["How does RankPilot measure AI visibility?","Can I control what AutoPilot publishes?","Does RankPilot replace my existing SEO tools?","Which integrations are supported?"].map((q,i)=><article className={faq===i?"open":""} key={q} onClick={()=>setFaq(faq===i?-1:i)}><button>{q}<span>{faq===i?"−":"+"}</span></button>{faq===i&&<p>RankPilot combines verified first-party data with observed search and AI discovery signals, then presents confidence and source context for each insight.</p>}</article>)}</div></section>
      <section className="cta shell"><div className="ambient ambient-three"/><Logo compact/><h2>Make your brand impossible to overlook.</h2><p>Build a durable presence across every search and AI discovery surface.</p><Button onClick={() => go("signup")}>Start your free trial <Icon name="arrow" size={16}/></Button></section>
    </main>
    <footer className="shell"><Logo/><p>Autonomous search growth for the AI discovery era.</p><div><a>Product</a><a>Company</a><a>Resources</a><a>Legal</a></div><small>© 2025 RankPilot AI. All rights reserved.</small></footer>
  </div>;
}

function ProductPreview() {
  return <div className="product-preview">
    <div className="preview-glow"/>
    <div className="preview-window">
      <div className="preview-sidebar"><Logo compact/>{["grid","chart","target","globe","spark","content"].map((x,i)=><span className={i===0?"active":""} key={i}><Icon name={x as IconName} size={15}/></span>)}</div>
      <div className="preview-body">
        <div className="preview-top"><div><small>OVERVIEW</small><b>Good morning, Alex</b></div><div className="preview-controls"><i/><i/><span>A</span></div></div>
        <div className="preview-stats">
          <div className="preview-score"><ScoreRing value={86} size="small"/><span><small>SEARCH GROWTH SCORE</small><b>Excellent momentum</b><em>+8.4% this month</em></span></div>
          {[["Google visibility","78%","+6.2%"],["AI visibility","71%","+11.6%"],["Citation coverage","84%","+4.8%"]].map(x=><div key={x[0]}><small>{x[0]}</small><b>{x[1]}</b><em>{x[2]}</em></div>)}
        </div>
        <div className="preview-grid"><div className="preview-chart"><div><span><small>SEARCH PERFORMANCE</small><b>Visibility trend</b></span><em>Last 90 days</em></div><MiniChart/></div><div className="preview-opportunities"><small>PRIORITY OPPORTUNITIES</small>{["Expand answer coverage","Resolve crawler policy","Strengthen entity signals"].map((x,i)=><div key={x}><i className={`priority p${i}`}>{i+1}</i><span><b>{x}</b><small>{[12,8,6][i]} affected pages</small></span></div>)}</div></div>
      </div>
    </div>
    <div className="float-chip chip-one"><i className="platform-dot p2"/> ChatGPT <b>+14%</b></div>
    <div className="float-chip chip-two"><i className="platform-dot p4"/> Perplexity <b>+9%</b></div>
  </div>;
}

function GlobeVisual() {
  return <div className="globe-visual"><div className="globe-sphere"><i className="orbit o1"/><i className="orbit o2"/><i className="map-line m1"/><i className="map-line m2"/>{[0,1,2,3,4].map(i=><span className={`globe-node n${i}`} key={i}/>)}</div><div className="globe-metric"><span><i/> AI visibility</span><b>71.4%</b><em>+11.6%</em></div></div>;
}

function Auth({ go }: { go: (v: View) => void }) {
  const [loading, setLoading] = useState(false);
  const submit = () => { setLoading(true); setTimeout(() => go("onboarding"), 650); };
  return <div className="auth-page"><div className="auth-brand"><Logo/><button onClick={()=>go("marketing")}><Icon name="arrow" size={15}/> Back to home</button></div><div className="auth-panel"><div className="auth-card"><div className="auth-icon"><Icon name="spark"/></div><h1>Start growing everywhere</h1><p>Create your workspace and discover how customers find your brand.</p><Button variant="secondary" className="google-btn" onClick={submit}><b>G</b> Continue with Google</Button><div className="divider"><span>or continue with email</span></div><label>Work email<input placeholder="you@company.com" type="email"/></label><label>Password<input placeholder="At least 8 characters" type="password"/></label><Button className="full" onClick={submit}>{loading?<span className="loader"/>:"Create account"}</Button><small>By continuing, you agree to our Terms and Privacy Policy.</small><p className="signin">Already have an account? <button onClick={submit}>Sign in</button></p></div></div><div className="auth-visual"><div className="auth-orbit"><Logo compact/><i/><i/><i/></div><h2>One platform.<br/>Every discovery surface.</h2><p>Join modern growth teams turning search signals into measurable action.</p></div></div>;
}

function Onboarding({ go }: { go: (v: View) => void }) {
  const [step, setStep] = useState(1);
  const [industry, setIndustry] = useState("SaaS & Technology");
  const next = () => step < 4 ? setStep(step + 1) : go("app");
  const data = [
    { title: "Let’s start with your website", desc: "We’ll analyze your search footprint and build your first visibility baseline." },
    { title: "Tell us about your business", desc: "This helps RankPilot benchmark you against the right market." },
    { title: "Connect your data", desc: "Bring in trusted first-party signals for more precise recommendations." },
    { title: "Building your growth baseline", desc: "We’re mapping your presence across search and AI discovery." },
  ][step - 1];
  return <div className="onboarding"><header><Logo/><span>Setup guide</span><button onClick={()=>go("app")}>Exit setup</button></header><main><div className="progress-head"><span>STEP {step} OF 4</span><b>{step * 25}% complete</b></div><div className="progress-track"><i style={{width:`${step*25}%`}}/></div><div className="onboard-card" key={step}><span className="onboard-icon"><Icon name={["globe","content","link","spark"][step-1] as IconName}/></span><h1>{data.title}</h1><p>{data.desc}</p>
    {step===1&&<div className="form-stack"><label>Website URL<div className="input-with-icon"><Icon name="globe" size={17}/><input defaultValue="https://acme.com"/></div></label><div className="verify-row"><Icon name="shield"/><span><b>Automatic verification</b><small>We’ll verify ownership through your connected data source.</small></span></div></div>}
    {step===2&&<div className="choice-grid">{["SaaS & Technology","E-commerce","Professional Services","Healthcare","Financial Services","Other"].map(x=><button className={industry===x?"selected":""} onClick={()=>setIndustry(x)} key={x}><span>{x.slice(0,2).toUpperCase()}</span>{x}<i><Icon name="check" size={12}/></i></button>)}</div>}
    {step===3&&<div className="integration-list">{[["G","Google Search Console","Recommended"],["A","Google Analytics 4",""],["B","Bing Webmaster Tools",""]].map((x,i)=><div key={x[1]}><i>{x[0]}</i><span><b>{x[1]}</b><small>{i===0?"Import rankings, clicks, and indexing data":"Enrich your visibility intelligence"}</small></span><button>{i===0?"Connected":"Connect"}</button></div>)}</div>}
    {step===4&&<div className="audit-progress"><div className="audit-ring"><span>78%</span></div><div>{["Website verified","Search data connected","1,284 pages discovered","Analyzing AI visibility"].map((x,i)=><p className={i<3?"done":""} key={x}><i>{i<3?<Icon name="check" size={13}/>:<span className="loader"/>}</i>{x}</p>)}</div></div>}
    <div className="onboard-actions">{step>1&&<Button variant="ghost" onClick={()=>setStep(step-1)}>Back</Button>}<Button onClick={next}>{step===4?"Open dashboard":"Continue"} <Icon name="arrow" size={15}/></Button></div></div></main></div>;
}

function Sidebar({ active, setActive, open, close }: { active:string; setActive:(x:string)=>void; open:boolean; close:()=>void }) {
  const iconFor = (item:string):IconName => item==="Overview"?"grid":engineData[item]?.icon || (item==="Integrations"?"link":item==="Reports"?"chart":item==="Billing"?"bolt":"settings");
  return <aside className={`sidebar ${open?"mobile-open":""}`}><div className="sidebar-head"><Logo/><button className="sidebar-close" onClick={close}><Icon name="close"/></button></div><div className="workspace"><span>AC</span><div><b>Acme, Inc.</b><small>Growth workspace</small></div><Icon name="chevron" size={14}/></div><nav><small>WORKSPACE</small>{primaryNav.map(item=><button className={active===item?"active":""} onClick={()=>{setActive(item);close()}} key={item}><Icon name={iconFor(item)} size={17}/><span>{item}</span>{item==="AutoPilot"&&<em>6</em>}</button>)}<small className="nav-group">MANAGE</small>{utilityNav.map(item=><button className={active===item?"active":""} onClick={()=>{setActive(item);close()}} key={item}><Icon name={iconFor(item)} size={17}/><span>{item}</span></button>)}</nav><div className="usage"><div><span>Monthly usage</span><b>68%</b></div><i><i/></i><small>17,024 of 25,000 queries</small><button>Manage plan <Icon name="arrow" size={13}/></button></div><div className="sidebar-user"><span>AK</span><div><b>Alex Kim</b><small>alex@acme.com</small></div><Icon name="settings" size={16}/></div></aside>;
}

function Dashboard({ theme, setTheme }: { theme:string; setTheme:(x:string)=>void }) {
  const [active, setActive] = useState("Overview");
  const [menu, setMenu] = useState<"org"|"site"|"notifications"|null>(null);
  const [command, setCommand] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key==="k"){e.preventDefault();setCommand(true)}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[]);
  const navigate=(x:string)=>{setActive(x);setCommand(false)};
  return <div className={`app-shell ${theme}`}>
    <Sidebar active={active} setActive={setActive} open={mobileNav} close={()=>setMobileNav(false)}/>
    {mobileNav&&<div className="scrim" onClick={()=>setMobileNav(false)}/>}
    <div className="app-main">
      <header className="topbar">
        <button className="mobile-menu" onClick={()=>setMobileNav(true)}><Icon name="menu"/></button>
        <div className="top-selectors"><div className="selector-wrap"><button onClick={()=>setMenu(menu==="org"?null:"org")}><span className="tiny-logo">AC</span><span><small>ORGANIZATION</small><b>Acme, Inc.</b></span><Icon name="chevron" size={13}/></button>{menu==="org"&&<Dropdown items={["Acme, Inc.","Northstar Labs","Create organization"]} onPick={()=>setMenu(null)}/>}</div><span className="slash">/</span><div className="selector-wrap"><button onClick={()=>setMenu(menu==="site"?null:"site")}><Icon name="globe" size={16}/><span><small>WEBSITE</small><b>acme.com</b></span><Icon name="chevron" size={13}/></button>{menu==="site"&&<Dropdown items={["acme.com","docs.acme.com","Add website"]} onPick={()=>setMenu(null)}/>}</div></div>
        <button className="global-search" onClick={()=>setCommand(true)}><Icon name="search" size={16}/><span>Search or jump to...</span><kbd>⌘ K</kbd></button>
        <div className="top-actions"><span className="live-badge"><i/> SAMPLE DATA</span><button className="icon-button" onClick={()=>setTheme(theme==="dark"?"light":"dark")} aria-label="Toggle theme"><Icon name={theme==="dark"?"sun":"moon"} size={17}/></button><div className="selector-wrap"><button className="icon-button" onClick={()=>setMenu(menu==="notifications"?null:"notifications")} aria-label="Notifications"><Icon name="bell" size={17}/><i className="notification-dot"/></button>{menu==="notifications"&&<Notifications close={()=>setMenu(null)}/>}</div><span className="top-avatar">AK</span></div>
      </header>
      <main className="dashboard-content">{active==="Overview"?<Overview onNavigate={navigate}/>:engineData[active]?<EngineScreen engine={engineData[active]} onToast={setToast}/>:<ManagementScreen title={active} onToast={setToast}/>}</main>
      <nav className="bottom-nav">{["Overview","SEO Engine","GEO Engine","AutoPilot"].map(item=><button className={active===item?"active":""} onClick={()=>setActive(item)} key={item}><Icon name={item==="Overview"?"grid":engineData[item].icon}/><span>{item.replace(" Engine","")}</span></button>)}<button onClick={()=>setMobileNav(true)}><Icon name="menu"/><span>More</span></button></nav>
    </div>
    {command&&<CommandPalette close={()=>setCommand(false)} navigate={navigate}/>}
    {toast&&<div className="toast"><span><Icon name="check" size={15}/></span><div><b>Action completed</b><small>{toast}</small></div><button onClick={()=>setToast("")}><Icon name="close" size={15}/></button></div>}
  </div>;
}

function Dropdown({items,onPick}:{items:string[];onPick:()=>void}){return <div className="dropdown">{items.map((x,i)=><button key={x} onClick={onPick}><span>{x}</span>{i===0&&<Icon name="check" size={14}/>}</button>)}</div>}
function Notifications({close}:{close:()=>void}){return <div className="notification-panel"><header><b>Notifications</b><button onClick={close}><Icon name="close" size={15}/></button></header>{[["spark","New visibility opportunity","12 answer queries are gaining momentum.","6 min"],["shield","Crawler policy changed","Google-Extended access was updated.","2 hr"],["chart","Weekly report is ready","Search visibility increased 6.4%.","1 day"]].map(([i,t,d,time])=><article key={t}><span><Icon name={i as IconName} size={15}/></span><div><b>{t}</b><p>{d}</p><small>{time} ago</small></div></article>)}<button className="view-all">View all notifications</button></div>}

function Overview({onNavigate}:{onNavigate:(x:string)=>void}) {
  return <div className="page-enter"><div className="page-header"><div><div className="breadcrumb">WORKSPACE <Icon name="chevron" size={11}/> OVERVIEW</div><h1>Search Growth Command Center</h1><p>Good morning, Alex. Your visibility is trending in the right direction.</p></div><div className="header-actions"><Button variant="secondary"><Icon name="chart" size={15}/> Export report</Button><Button onClick={()=>onNavigate("AutoPilot")}><Icon name="spark" size={15}/> Review opportunities</Button></div></div>
    <section className="score-hero glass-card"><div className="score-copy"><span className="metric-label">SEARCH GROWTH SCORE <i className="info">i</i></span><div className="score-row"><ScoreRing value={86}/><div><span className="trend-up">↗ 8.4%</span><p>Strong momentum across search and AI discovery. You’re outperforming 78% of similar brands.</p><button>View score breakdown <Icon name="arrow" size={13}/></button></div></div></div><div className="score-chart"><div className="chart-header"><div><span>VISIBILITY MOMENTUM</span><b>+24.6 points</b></div><select defaultValue="90"><option value="90">Last 90 days</option><option value="30">Last 30 days</option></select></div><MiniChart/></div></section>
    <section className="metric-grid">{[["Google Visibility","78%","+6.2%","chart"],["AI Visibility","71%","+11.6%","spark"],["Brand Mention Rate","64%","+9.3%","globe"],["Citation Coverage","84%","+4.8%","link"],["Technical SEO Health","92"," +3.1%","shield"]].map((m,i)=><article className="metric-card" style={{animationDelay:`${i*70}ms`}} key={m[0]}><div><span className={`metric-icon mi${i}`}><Icon name={m[3] as IconName} size={16}/></span><span className="trend-up">{m[2]}</span></div><small>{m[0]}</small><b>{m[1]}</b><div className="micro-line"><i style={{width:`${[78,71,64,84,92][i]}%`}}/></div><p>vs. previous period</p></article>)}</section>
    <section className="dashboard-grid"><article className="glass-card performance-card"><div className="card-heading"><div><span className="metric-label">SEARCH PERFORMANCE</span><h2>Visibility across discovery</h2></div><button className="more-button">•••</button></div><div className="legend"><span><i className="blue"/>Organic search</span><span><i className="violet-dot"/>AI discovery</span><span><i className="cyan-dot"/>Local search</span></div><MiniChart/><div className="chart-axis"><span>JAN 6</span><span>JAN 20</span><span>FEB 3</span><span>FEB 17</span><span>MAR 3</span><span>MAR 17</span></div></article><article className="glass-card ai-card"><div className="card-heading"><div><span className="metric-label">AI VISIBILITY</span><h2>Platform presence</h2></div><span className="trend-up">+11.6%</span></div>{[["ChatGPT",76,14],["Perplexity",68,9],["Gemini",61,12],["Claude",48,6]].map((x,i)=><div className="platform-row" key={x[0]}><span><i className={`platform-dot p${i+2}`}/>{x[0]}</span><div><i style={{width:`${x[1]}%`}}/></div><b>{x[1]}%</b><em>+{x[2]}</em></div>)}<button className="card-link" onClick={()=>onNavigate("GEO Engine")}>Open GEO Engine <Icon name="arrow" size={13}/></button></article></section>
    <section className="dashboard-grid lower"><article className="glass-card opportunity-card"><div className="card-heading"><div><span className="metric-label">PRIORITY OPPORTUNITIES</span><h2>Recommended next actions</h2></div><span className="count-badge">8 OPEN</span></div>{[["Strengthen brand entity signals","Improve how AI systems understand your company.","High","94"],["Expand answer coverage","12 high-intent questions lack a concise answer.","High","89"],["Resolve AI crawler policy","3 important content areas have conflicting rules.","Medium","82"]].map((x,i)=><div className="opportunity-row" style={{animationDelay:`${i*100}ms`}} key={x[0]}><span className={`opp-index i${i}`}>0{i+1}</span><div><b>{x[0]}</b><p>{x[1]}</p><small><i className={x[2]==="High"?"high":"medium"}/>{x[2]} impact</small></div><strong>{x[3]}<small>score</small></strong><Icon name="chevron" size={15}/></div>)}<button className="card-link" onClick={()=>onNavigate("AIO Engine")}>View all opportunities <Icon name="arrow" size={13}/></button></article><article className="glass-card activity-card"><div className="card-heading"><div><span className="metric-label">RECENT ACTIVITY</span><h2>System updates</h2></div></div>{[["check","Technical audit completed","7 issues resolved automatically","12 min"],["spark","New AI mentions detected","18 new citations across 4 platforms","1 hr"],["content","Content brief generated","“Enterprise AI Search Guide”","3 hr"],["link","Citation verified","G2 company profile confirmed","Yesterday"]].map((x)=><div className="activity-row" key={x[1]}><span><Icon name={x[0] as IconName} size={14}/></span><div><b>{x[1]}</b><p>{x[2]}</p></div><small>{x[3]}</small></div>)}</article></section>
  </div>;
}

function EngineScreen({engine,onToast}:{engine:(typeof engineData)[string];onToast:(x:string)=>void}) {
  const [approved,setApproved]=useState(false);
  return <div className="page-enter"><div className="page-header"><div><div className="breadcrumb">GROWTH ENGINES <Icon name="chevron" size={11}/> {engine.title.toUpperCase()}</div><h1>{engine.title}</h1><p>{engine.description}</p></div><div className="header-actions"><Button variant="secondary">View report</Button><Button onClick={()=>onToast(`${engine.title} analysis started.`)}><Icon name="spark" size={15}/> Run analysis</Button></div></div><div className="engine-banner glass-card"><div><span className="feature-icon"><Icon name={engine.icon}/></span><div><small>{engine.kicker.toUpperCase()}</small><h2>Live intelligence for acme.com</h2><p>Last analyzed 12 minutes ago · 1,284 pages monitored</p></div></div><span className="live-status"><i/> MONITORING</span></div><section className="engine-stat-grid">{engine.stats.map((x,i)=><article className="glass-card" key={x[0]}><span>{x[0]}</span><b>{x[1]}</b><em className={i===2&&x[2].includes("priority")?"warning":"trend-up"}>{x[2]}</em><MiniChart variant="bars"/></article>)}</section><section className="engine-layout"><article className="glass-card engine-chart"><div className="card-heading"><div><span className="metric-label">90 DAY TREND</span><h2>{engine.chartTitle}</h2></div><select><option>All platforms</option></select></div><MiniChart/><div className="chart-axis"><span>JAN</span><span>FEB</span><span>MAR</span><span>APR</span></div></article><article className="glass-card task-panel"><div className="card-heading"><div><span className="metric-label">PRIORITY QUEUE</span><h2>Recommended actions</h2></div></div>{engine.tasks.map((x,i)=><div className="task-row" key={x}><span>{i+1}</span><div><b>{x}</b><small>{i===0?"High impact":"Recommended"} · Confidence {94-i*5}%</small></div><button onClick={()=>{setApproved(true);onToast(`“${x}” approved for AutoPilot.`)}}>{approved&&i===0?<Icon name="check" size={14}/>:<Icon name="chevron" size={14}/>}</button></div>)}<Button variant="secondary" className="full" onClick={()=>onToast("All recommendations opened.")}>Review all recommendations</Button></article></section><section className="glass-card data-table"><div className="card-heading"><div><span className="metric-label">DETAILED SIGNALS</span><h2>Latest findings</h2></div><div className="table-actions"><button><Icon name="search" size={15}/></button><button>Filter</button></div></div><div className="table-scroll"><table><thead><tr><th>Finding</th><th>Surface</th><th>Impact</th><th>Status</th><th>Updated</th></tr></thead><tbody>{engine.tasks.concat(["Track emerging visibility signal"]).map((x,i)=><tr key={x}><td><b>{x}</b><small>{i+3} affected pages</small></td><td>{["Google","All AI","Technical","Local"][i]}</td><td><span className={i<2?"impact-high":"impact-med"}>{i<2?"High":"Medium"}</span></td><td><span className="status-pill">{i===3?"Monitoring":"Ready"}</span></td><td>{i+1}h ago</td></tr>)}</tbody></table></div></section></div>;
}

function ManagementScreen({title,onToast}:{title:string;onToast:(x:string)=>void}) {
  const content:Record<string,[string,string,IconName]>={
    Reports:["Reports & Intelligence","Build executive-ready and white-label reports from live search data.","chart"],
    Integrations:["Connected ecosystem","Bring your trusted data sources into one intelligence layer.","link"],
    Billing:["Plan & usage","Manage subscription, usage limits, invoices, and payment details.","bolt"],
    Settings:["Organization settings","Manage members, roles, API keys, webhooks, notifications, and security.","settings"],
  };
  const c=content[title]||content.Settings;
  const cards=title==="Integrations"?["Google Search Console","Google Analytics 4","Bing Webmaster Tools","Google Business Profile","Slack","Webflow"]:title==="Settings"?["Team members & RBAC","API keys","Webhooks","Notifications","Security & SSO","Organization profile"]:title==="Billing"?["Growth plan","Query usage","Team seats","Payment method","Invoice history","Usage alerts"]:["Executive overview","AI visibility report","Technical health","Competitor benchmark","Local performance","White-label template"];
  return <div className="page-enter"><div className="page-header"><div><div className="breadcrumb">MANAGE <Icon name="chevron" size={11}/> {title.toUpperCase()}</div><h1>{c[0]}</h1><p>{c[1]}</p></div><Button onClick={()=>onToast(`${title} settings updated.`)}><Icon name={c[2]} size={15}/>{title==="Reports"?"Create report":title==="Integrations"?"Add integration":"Save changes"}</Button></div><div className="management-grid">{cards.map((x,i)=><article className="glass-card" key={x}><div><span className={`management-icon m${i}`}><Icon name={[c[2],"users","link","bell","shield","settings"][i] as IconName}/></span><span className={i<2?"connected":"neutral"}>{i<2?"ACTIVE":"AVAILABLE"}</span></div><h2>{x}</h2><p>{title==="Integrations"?"Connect and synchronize data securely.":title==="Settings"?"Configure access and behavior for your workspace.":"Monitor, configure, and export your workspace data."}</p><button onClick={()=>onToast(`${x} opened.`)}>{i<2?"Manage":"Configure"} <Icon name="arrow" size={13}/></button></article>)}</div></div>;
}

function CommandPalette({close,navigate}:{close:()=>void;navigate:(x:string)=>void}) {
  const [query,setQuery]=useState("");
  const items=useMemo(()=>[...primaryNav,...utilityNav].filter(x=>x.toLowerCase().includes(query.toLowerCase())),[query]);
  return <div className="modal-layer" onMouseDown={close}><div className="command-palette" onMouseDown={e=>e.stopPropagation()}><div className="command-input"><Icon name="search"/><input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search pages, actions, and reports…"/><kbd>ESC</kbd></div><small>QUICK NAVIGATION</small><div className="command-results">{items.slice(0,7).map((x,i)=><button onClick={()=>navigate(x)} key={x}><span><Icon name={x==="Overview"?"grid":engineData[x]?.icon||"settings"} size={16}/>{x}</span>{i===0?<kbd>↵</kbd>:<Icon name="chevron" size={13}/>}</button>)}</div><footer><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>esc</kbd> Close</span></footer></div></div>;
}

export default function App() {
  const [view,setView]=useState<View>("marketing");
  const [theme,setTheme]=useState("dark");
  useEffect(()=>{window.scrollTo({top:0,behavior:"smooth"})},[view]);
  if(view==="marketing") return <Marketing go={setView}/>;
  if(view==="signup") return <Auth go={setView}/>;
  if(view==="onboarding") return <Onboarding go={setView}/>;
  return <Dashboard theme={theme} setTheme={setTheme}/>;
}
