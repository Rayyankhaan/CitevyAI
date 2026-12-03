import * as cheerio from 'cheerio';

export const BANNED_LANDING_FILLER = [
  'revolutionize',
  'supercharge',
  'cutting edge',
  'cutting-edge',
  'effortless',
  'transform your workflow',
  'take it to the next level',
  'harness the power',
  'world class',
  'world-class',
];

const GENERIC_CTA_REGEX = /^(learn more|submit|click here|read more|get started)$/i;
const DISALLOWED_FONT_REGEX = /\b(inter|roboto|arial|open sans|helvetica)\b/i;

export interface LandingAuditDimension {
  key: string;
  label: string;
  status: 'strong' | 'needs_work' | 'missing' | 'not_measured';
  score: number | null;
  finding: string;
  recommendation: string;
}

export interface DeterministicLandingInspection {
  overallScore: number;
  recommendedLayout: 'A' | 'B' | 'C' | 'D';
  layoutRationale: string;
  extractedSignals: {
    currentTitle: string | null;
    currentMetaDescription: string | null;
    currentH1: string | null;
    currentSubheadline: string | null;
    ctaTexts: string[];
    competingHeroCtas: boolean;
    hasHeroVisual: boolean;
    hasFaqSchema: boolean;
    hasViewport: boolean;
    wordCount: number;
    responseTimeMs: number | null;
    detectedFonts: string[];
    hyphensInHeadings: number;
    bannedFillerMatches: string[];
    rawVisibleExcerpt: string;
  };
  dimensions: LandingAuditDimension[];
  sectionScores: Record<string, number>;
  missingProofItems: string[];
}

export function inspectLandingHtml(params: {
  html: string;
  pageUrl: string;
  trafficSource?: string;
  conversionGoal?: string;
  responseTimeMs?: number | null;
}): DeterministicLandingInspection {
  const $ = cheerio.load(params.html || '<html><body></body></html>');

  const currentTitle = $('title').first().text().trim() || null;
  const currentMetaDescription =
    $('meta[name="description"]').attr('content')?.trim() || null;
  const hasViewport = $('meta[name="viewport"]').length > 0;
  const h1Els = $('h1');
  const currentH1 = h1Els.first().text().replace(/\s+/g, ' ').trim() || null;
  const firstParagraph = $('main p, section p, p').first().text().replace(/\s+/g, ' ').trim() || null;

  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const bodyLower = bodyText.toLowerCase();
  const wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;

  // Inspect CTA buttons/links in first 40% or header/hero
  const ctaCandidates: string[] = [];
  $('a, button').each((_idx, el) => {
    const txt = $(el).text().replace(/\s+/g, ' ').trim();
    if (!txt || txt.length > 48) return;
    const cls = ($(el).attr('class') || '').toLowerCase();
    const role = $(el).attr('role') || '';
    if (
      el.tagName.toLowerCase() === 'button' ||
      cls.includes('btn') ||
      cls.includes('cta') ||
      role === 'button'
    ) {
      ctaCandidates.push(txt);
    }
  });
  const uniqueCtas = Array.from(new Set(ctaCandidates)).slice(0, 12);
  const aboveFoldCtas = uniqueCtas.slice(0, 4);
  const hasGenericCta = aboveFoldCtas.some((c) => GENERIC_CTA_REGEX.test(c));
  const competingHeroCtas = aboveFoldCtas.length >= 3;

  // Check hero visual (img / video / picture near top)
  const hasHeroVisual = $('img, video, picture').length > 0;

  // Check FAQs & FAQPage JSON-LD
  const headingTexts: string[] = [];
  $('h1, h2, h3').each((_i, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t) headingTexts.push(t);
  });
  const questionHeadings = headingTexts.filter((t) => t.endsWith('?') || /^(how|what|why|when|who|can|does|is)\b/i.test(t));

  let hasFaqSchema = false;
  $('script[type="application/ld+json"]').each((_i, el) => {
    const raw = $(el).html() || '';
    if (raw.includes('FAQPage')) {
      hasFaqSchema = true;
    }
  });

  // Check hyphens inside headings & filler phrases
  const hyphensInHeadings = headingTexts.filter((h) => /\w-\w| - /.test(h)).length;
  const bannedFillerMatches = BANNED_LANDING_FILLER.filter((phrase) =>
    bodyLower.includes(phrase)
  );

  // Check typography hints in inline styles / stylesheets
  const styleBlob = `${$('style').text()} ${$('link[rel="stylesheet"]').map((_i, e) => $(e).attr('href') || '').get().join(' ')}`;
  const detectedFonts: string[] = [];
  for (const font of ['Geist', 'Manrope', 'Poppins', 'Inter', 'Roboto', 'Open Sans', 'Arial', 'Helvetica']) {
    if (new RegExp(`\\b${font}\\b`, 'i').test(styleBlob)) {
      detectedFonts.push(font);
    }
  }
  const hasDisallowedFont = detectedFonts.some((f) => DISALLOWED_FONT_REGEX.test(f));

  // Heuristic section detection
  const hasBenefits = /\b(benefit|why |outcome|save |reduce |increase |faster)\b/i.test(bodyLower);
  const hasHowItWorks = /\b(how it works|step 1|3 steps|three steps|getting started)\b/i.test(bodyLower);
  const hasSocialProof = /\b(testimonial|trusted by|case study|review|customer|client)\b/i.test(bodyLower);
  const hasRiskReversal = /\b(free trial|no credit card|cancel anytime|money back|guarantee|free audit|free plan)\b/i.test(bodyLower);
  const hasFinalCta = uniqueCtas.length >= 2;
  const scriptCount = $('script').length;

  const missingProofItems: string[] = [];
  if (!hasSocialProof) {
    missingProofItems.push('{{testimonial}} — Verified customer testimonial or case study result near primary claim.');
    missingProofItems.push('{{logo_strip}} — Real client logos or verified review count.');
  }
  if (!hasRiskReversal) {
    missingProofItems.push('{{risk_reversal}} — Verified trial, cancellation, or guarantee terms.');
  }

  const dimensions: LandingAuditDimension[] = [
    {
      key: 'audience_clarity',
      label: 'Audience Clarity',
      status: currentH1 && currentH1.length >= 16 ? 'needs_work' : 'missing',
      score: currentH1 ? 68 : 20,
      finding: currentH1 ? `Current H1: "${currentH1}"` : 'No H1 found to anchor target audience.',
      recommendation: 'Name the specific ICP in the hero headline or subheadline ("for [audience]").',
    },
    {
      key: 'offer_clarity',
      label: 'Offer Clarity',
      status: firstParagraph && firstParagraph.length >= 30 ? 'needs_work' : 'missing',
      score: firstParagraph ? 65 : 25,
      finding: firstParagraph ? `Lead copy detected (${firstParagraph.slice(0, 110)}...)` : 'No clear offer summary above the fold.',
      recommendation: 'Follow "one offer -> one audience -> one primary action" with specific deliverables.',
    },
    {
      key: 'headline_subheadline',
      label: 'Headline & Subheadline',
      status: currentH1 && hyphensInHeadings === 0 && bannedFillerMatches.length === 0 ? 'strong' : 'needs_work',
      score: currentH1 ? (bannedFillerMatches.length > 0 ? 55 : 80) : 20,
      finding:
        bannedFillerMatches.length > 0
          ? `Detected vague filler words: ${bannedFillerMatches.join(', ')}.`
          : currentH1
          ? `H1 present (${currentH1.length} chars).`
          : 'Missing H1.',
      recommendation: 'Use concrete outcome formulas without hyphens inside copy or banned buzzwords.',
    },
    {
      key: 'primary_cta',
      label: 'Primary CTA',
      status: uniqueCtas.length > 0 && !hasGenericCta && !competingHeroCtas ? 'strong' : 'needs_work',
      score: uniqueCtas.length === 0 ? 20 : hasGenericCta || competingHeroCtas ? 50 : 85,
      finding:
        uniqueCtas.length === 0
          ? 'No clear CTA button detected.'
          : competingHeroCtas
          ? `Multiple competing CTAs detected (${aboveFoldCtas.join(', ')}).`
          : hasGenericCta
          ? `Generic CTA text found (${aboveFoldCtas.join(', ')}).`
          : `Primary CTA detected: "${aboveFoldCtas[0]}".`,
      recommendation: 'Keep ONE primary CTA above the fold with verb + outcome ("Start free trial", "Book a demo").',
    },
    {
      key: 'above_the_fold',
      label: 'Above the Fold Content',
      status: currentH1 && uniqueCtas.length > 0 && hasHeroVisual ? 'strong' : 'needs_work',
      score: (currentH1 ? 30 : 0) + (firstParagraph ? 25 : 0) + (uniqueCtas.length > 0 ? 25 : 0) + (hasHeroVisual ? 20 : 0),
      finding: `H1: ${Boolean(currentH1)}, CTA: ${uniqueCtas.length > 0}, Hero Visual: ${hasHeroVisual}.`,
      recommendation: 'Include headline, subheadline, primary CTA, one proof signal, and hero visual above the fold.',
    },
    {
      key: 'hero_visual',
      label: 'Hero Visual',
      status: hasHeroVisual ? 'strong' : 'missing',
      score: hasHeroVisual ? 85 : 25,
      finding: hasHeroVisual ? 'Visual media element present.' : 'No product screenshot, video, or illustration detected.',
      recommendation: 'Show a crisp product screenshot or outcome visual next to the hero value proposition.',
    },
    {
      key: 'benefits',
      label: 'Benefits',
      status: hasBenefits ? 'strong' : 'needs_work',
      score: hasBenefits ? 80 : 45,
      finding: hasBenefits ? 'Outcome/benefit language detected.' : 'Page reads mostly feature-focused or sparse.',
      recommendation: 'Use 3 to 5 bold outcome-first benefit bullets paired with concrete proof.',
    },
    {
      key: 'how_it_works',
      label: 'How It Works',
      status: hasHowItWorks ? 'strong' : 'missing',
      score: hasHowItWorks ? 85 : 35,
      finding: hasHowItWorks ? 'Step-by-step workflow section detected.' : 'No 3-step "How it works" explanation found.',
      recommendation: 'Add a concise 3-step breakdown showing how the user reaches the promised outcome.',
    },
    {
      key: 'social_proof',
      label: 'Social Proof',
      status: hasSocialProof ? 'strong' : 'missing',
      score: hasSocialProof ? 82 : 20,
      finding: hasSocialProof ? 'Social proof markers detected.' : 'No verified testimonials, logos, or case study proof detected.',
      recommendation: 'Place verified proof directly beside the claim it supports (never invent fake quotes/stats).',
    },
    {
      key: 'faqs',
      label: 'FAQs',
      status: questionHeadings.length >= 6 ? 'strong' : questionHeadings.length > 0 ? 'needs_work' : 'missing',
      score: questionHeadings.length >= 6 ? 90 : questionHeadings.length > 0 ? 60 : 25,
      finding: `Detected ${questionHeadings.length} question-style headings.`,
      recommendation: 'Include 6 to 12 objection-handling FAQs in plain question/answer format.',
    },
    {
      key: 'risk_reversal',
      label: 'Risk Reversal',
      status: hasRiskReversal ? 'strong' : 'missing',
      score: hasRiskReversal ? 85 : 30,
      finding: hasRiskReversal ? 'Risk-reduction cue detected.' : 'No trial, cancellation, or guarantee clarity detected.',
      recommendation: 'State real trial, free audit, or cancellation terms near both hero CTA and final CTA.',
    },
    {
      key: 'final_cta',
      label: 'Final CTA',
      status: hasFinalCta ? 'strong' : 'needs_work',
      score: hasFinalCta ? 82 : 45,
      finding: hasFinalCta ? 'Multiple CTA touchpoints detected across page.' : 'Only one CTA detected; bottom closing CTA may be missing.',
      recommendation: 'Repeat the exact same primary CTA at the bottom of the page after FAQ & risk reversal.',
    },
    {
      key: 'mobile_responsiveness',
      label: 'Mobile Responsiveness (390px)',
      status: hasViewport ? 'needs_work' : 'missing',
      score: hasViewport ? 75 : 20,
      finding: hasViewport ? 'Viewport meta tag present; check horizontal overflow at 390px.' : 'Missing <meta name="viewport"> tag.',
      recommendation: 'Ensure no horizontal overflow at 390px and keep primary CTA visible in the first screen.',
    },
    {
      key: 'typography',
      label: 'Typography & Copy Hygiene',
      status: !hasDisallowedFont && hyphensInHeadings === 0 ? 'strong' : 'needs_work',
      score: (hasDisallowedFont ? 50 : 85) - Math.min(20, hyphensInHeadings * 5),
      finding: `Detected fonts: ${detectedFonts.join(', ') || 'not specified inline'}; hyphens in headings: ${hyphensInHeadings}.`,
      recommendation: 'Use Geist, Manrope, or Poppins with sentence case, zero italics, no hyphens in copy, and balanced wrapping.',
    },
    {
      key: 'spacing',
      label: 'Spacing',
      status: wordCount > 80 ? 'needs_work' : 'missing',
      score: 72,
      finding: 'Structural rhythm inferred from section density; inspect spacing token consistency.',
      recommendation: 'Standardize padding/margins to structured spacing steps and avoid cramped multi-column hero clutter.',
    },
    {
      key: 'visual_hierarchy',
      label: 'Visual Hierarchy',
      status: h1Els.length === 1 && headingTexts.length >= 3 ? 'strong' : 'needs_work',
      score: h1Els.length === 1 ? 80 : 45,
      finding: `Detected ${h1Els.length} H1 and ${headingTexts.length} total headings.`,
      recommendation: 'Maintain one H1 above the fold with clean H2 section markers and a distinct Tagline Reveal moment mid-page.',
    },
    {
      key: 'page_speed_signals',
      label: 'Page Speed Signals (Measured)',
      status: typeof params.responseTimeMs === 'number' ? (params.responseTimeMs <= 1200 ? 'strong' : 'needs_work') : 'not_measured',
      score: typeof params.responseTimeMs === 'number' ? (params.responseTimeMs <= 800 ? 90 : params.responseTimeMs <= 1800 ? 70 : 45) : null,
      finding:
        typeof params.responseTimeMs === 'number'
          ? `Server TTFB/HTML response: ${params.responseTimeMs}ms · ${scriptCount} <script> tags.`
          : 'Live response timing not measured for this snapshot.',
      recommendation: 'Minimize blocking hero scripts and keep server response under 800ms.',
    },
    {
      key: 'seo_metadata',
      label: 'SEO Metadata',
      status: currentTitle && currentMetaDescription ? 'strong' : 'needs_work',
      score: (currentTitle ? 45 : 0) + (currentMetaDescription ? 45 : 0),
      finding: `Title: ${currentTitle ? `${currentTitle.length} chars` : 'missing'} · Meta desc: ${currentMetaDescription ? `${currentMetaDescription.length} chars` : 'missing'}.`,
      recommendation:
        params.trafficSource === 'ads'
          ? 'Ad-only campaign pages should use noindex; evergreen search landing pages need custom title + answer-first meta description.'
          : 'Set indexable custom title & meta description aligned with the single primary query.',
    },
    {
      key: 'aeo_coverage',
      label: 'AEO Question & Answer Coverage',
      status: questionHeadings.length >= 4 && hasFaqSchema ? 'strong' : questionHeadings.length > 0 ? 'needs_work' : 'missing',
      score: (questionHeadings.length >= 4 ? 60 : questionHeadings.length * 15) + (hasFaqSchema ? 40 : 0),
      finding: `${questionHeadings.length} question headings · FAQPage schema: ${hasFaqSchema ? 'present' : 'absent'}.`,
      recommendation: 'Write concise direct answers under plain H2/H3 questions and add matching FAQPage JSON-LD.',
    },
  ];

  const numericScores = dimensions
    .map((d) => d.score)
    .filter((s): s is number => typeof s === 'number');
  const overallScore =
    numericScores.length > 0
      ? Math.round(numericScores.reduce((sum, s) => sum + s, 0) / numericScores.length)
      : 50;

  const sectionScores: Record<string, number> = {};
  for (const d of dimensions) {
    if (typeof d.score === 'number') sectionScores[d.key] = d.score;
  }

  let recommendedLayout: 'A' | 'B' | 'C' | 'D' = 'A';
  let layoutRationale = 'Classic hero + structured argument sections fits evergreen product/service evaluation.';
  if (params.pageUrl.toLowerCase().includes('-vs-') || params.pageUrl.toLowerCase().includes('compare')) {
    recommendedLayout = 'D';
    layoutRationale = 'Comparison layout with attribute table and honest "when to choose the alternative" section.';
  } else if (params.conversionGoal === 'waitlist' || params.conversionGoal === 'download' || params.trafficSource === 'email') {
    recommendedLayout = 'C';
    layoutRationale = 'Minimal high-intent conversion layout minimizes friction for targeted traffic.';
  } else if (wordCount > 1200) {
    recommendedLayout = 'B';
    layoutRationale = 'Long-form story layout fits skepticism-heavy or higher-ticket offers needing deep proof.';
  }

  return {
    overallScore,
    recommendedLayout,
    layoutRationale,
    extractedSignals: {
      currentTitle,
      currentMetaDescription,
      currentH1,
      currentSubheadline: firstParagraph,
      ctaTexts: uniqueCtas,
      competingHeroCtas,
      hasHeroVisual,
      hasFaqSchema,
      hasViewport,
      wordCount,
      responseTimeMs: params.responseTimeMs ?? null,
      detectedFonts,
      hyphensInHeadings,
      bannedFillerMatches,
      rawVisibleExcerpt: bodyText.slice(0, 3000),
    },
    dimensions,
    sectionScores,
    missingProofItems,
  };
}
