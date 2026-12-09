import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentOptimizationCheck } from '@/src/types/rankpilot';

export interface ContentOptimizationInput {
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  targetUrl?: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  searchIntent?: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  bodyMarkdown: string;
  existingPages?: Array<{ url: string; title: string | null }>;
  existingDrafts?: Array<{ id?: string; target_url: string; title: string; target_keyword?: string | null }>;
  currentDraftId?: string;
}

export interface ContentOptimizationEvaluation {
  overallScore: number;
  subScores: Record<string, number>;
  checks: ContentOptimizationCheck[];
  keywordDensityPct: number;
  stuffingWarning: boolean;
  readabilityGrade: string;
  wordCount: number;
  recommendations: Array<{ priority: 'High' | 'Medium' | 'Low'; title: string; action: string }>;
  duplicateRisk: {
    hasOverlap: boolean;
    overlappingUrls: Array<{ url: string; overlapScore: number; reason: string }>;
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeWords(text: string): string[] {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>\[\]()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function countKeywordOccurrences(haystack: string, keyword: string): number {
  const clean = keyword.trim().toLowerCase();
  if (!clean) return 0;
  const re = new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'gi');
  return (haystack.match(re) ?? []).length;
}

function estimateAvgSentenceLength(text: string): number {
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>]/g, ' ').trim();
  const sentences = cleaned.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length > 2);
  const words = tokenizeWords(cleaned);
  if (sentences.length === 0) return words.length;
  return Number((words.length / sentences.length).toFixed(1));
}

export function evaluateSeoContentOptimization(
  input: ContentOptimizationInput
): ContentOptimizationEvaluation {
  const body = input.bodyMarkdown || '';
  const words = tokenizeWords(body);
  const wordCount = words.length;
  const primaryKw = (input.primaryKeyword ?? '').trim();
  const secondaryKws = (input.secondaryKeywords ?? []).map((k) => k.trim()).filter(Boolean);
  const effectiveMetaTitle = (input.metaTitle?.trim() || input.title.trim());
  const metaDesc = (input.metaDescription ?? '').trim();
  const targetUrl = (input.targetUrl ?? '/').trim();

  const checks: ContentOptimizationCheck[] = [];
  const recommendations: Array<{ priority: 'High' | 'Medium' | 'Low'; title: string; action: string }> = [];

  // 1. Metadata Optimization (max 15)
  let metaScore = 0;
  if (effectiveMetaTitle.length >= 30 && effectiveMetaTitle.length <= 65) {
    metaScore += 8;
  } else if (effectiveMetaTitle.length >= 12) {
    metaScore += 4;
    recommendations.push({
      priority: 'Medium',
      title: 'Refine SEO Title Length',
      action: `Current title is ${effectiveMetaTitle.length} chars. Aim for 35-62 characters for search snippets.`,
    });
  } else {
    recommendations.push({
      priority: 'High',
      title: 'Add Descriptive SEO Title',
      action: 'Provide a clear 35-62 character SEO title containing the core topic.',
    });
  }

  if (metaDesc.length >= 110 && metaDesc.length <= 165) {
    metaScore += 7;
  } else if (metaDesc.length >= 40) {
    metaScore += 4;
    recommendations.push({
      priority: 'Medium',
      title: 'Optimize Meta Description',
      action: `Meta description is ${metaDesc.length} chars; expand to 120-160 chars with clear value and CTA.`,
    });
  } else {
    recommendations.push({
      priority: 'High',
      title: 'Missing Meta Description',
      action: 'Write a 120-160 character meta description summarizing the page value proposition.',
    });
  }

  checks.push({
    id: 'metadata',
    category: 'metadata',
    label: 'Title & Meta Description',
    score: metaScore,
    maxScore: 15,
    status: metaScore >= 13 ? 'pass' : metaScore >= 8 ? 'warning' : 'fail',
    evidence: `Title: ${effectiveMetaTitle.length} chars · Meta description: ${metaDesc.length} chars`,
    recommendation:
      metaScore >= 13
        ? 'SEO title and meta description lengths are well-calibrated.'
        : 'Adjust title (35-62 chars) and meta description (120-160 chars).',
  });

  // 2. Headings Structure (H1/H2/H3) (max 15)
  const h1Matches = body.match(/^#\s+.+$/gm) ?? [];
  const h2Matches = body.match(/^##\s+.+$/gm) ?? [];
  const h3Matches = body.match(/^###\s+.+$/gm) ?? [];
  let headingScore = 0;
  if (h1Matches.length === 1 || input.title.trim().length >= 6) headingScore += 5;
  if (h2Matches.length >= 3) headingScore += 7;
  else if (h2Matches.length >= 1) headingScore += 4;
  if (h3Matches.length >= 1) headingScore += 3;

  if (h2Matches.length < 3) {
    recommendations.push({
      priority: 'High',
      title: 'Strengthen H2/H3 Hierarchy',
      action: `Detected ${h2Matches.length} H2 headings. Structure long-form copy with at least 3 descriptive H2 sections.`,
    });
  }
  checks.push({
    id: 'headings',
    category: 'headings',
    label: 'Heading Hierarchy (H1/H2/H3)',
    score: headingScore,
    maxScore: 15,
    status: headingScore >= 12 ? 'pass' : headingScore >= 7 ? 'warning' : 'fail',
    evidence: `${h1Matches.length} H1 in markdown (page title set), ${h2Matches.length} H2, ${h3Matches.length} H3`,
    recommendation:
      headingScore >= 12
        ? 'Heading structure clearly breaks content into scannable sections.'
        : 'Add descriptive H2 and H3 subheadings to clarify topic hierarchy.',
  });

  // 3. Primary Keyword & Related Topic Coverage — NEVER reward stuffing! (max 15)
  const kwCount = primaryKw ? countKeywordOccurrences(body, primaryKw) : 0;
  const kwWords = primaryKw ? primaryKw.split(/\s+/).filter(Boolean).length : 1;
  const densityPct =
    wordCount > 0 && primaryKw ? Number((((kwCount * kwWords) / wordCount) * 100).toFixed(2)) : 0;
  const stuffingWarning = densityPct > 2.8 || (wordCount > 60 && kwCount > Math.max(12, Math.floor(wordCount / 35)));

  let coverageScore = 0;
  if (!primaryKw) {
    coverageScore = 8;
    recommendations.push({
      priority: 'Medium',
      title: 'Specify Target Keyword',
      action: 'Set a primary keyword so topical coverage and title alignment can be scored accurately.',
    });
  } else {
    const inTitle = effectiveMetaTitle.toLowerCase().includes(primaryKw.toLowerCase());
    const inIntro = body.slice(0, 500).toLowerCase().includes(primaryKw.toLowerCase());
    const secondaryCovered = secondaryKws.filter((sk) =>
      body.toLowerCase().includes(sk.toLowerCase())
    ).length;

    if (inTitle) coverageScore += 4;
    if (inIntro) coverageScore += 3;
    if (stuffingWarning) {
      coverageScore = Math.max(2, coverageScore - 3);
      recommendations.push({
        priority: 'High',
        title: 'Keyword Stuffing Penalty Detected',
        action: `Primary keyword "${primaryKw}" appears ${kwCount} times (${densityPct}% density). Replace repetitive mentions with natural phrasing and supporting subtopics.`,
      });
    } else if (kwCount >= 1) {
      coverageScore += 4;
    }

    if (secondaryKws.length === 0 || secondaryCovered >= Math.ceil(secondaryKws.length * 0.5)) {
      coverageScore += 4;
    } else {
      coverageScore += 2;
      recommendations.push({
        priority: 'Medium',
        title: 'Expand Supporting Topic Coverage',
        action: `Covered ${secondaryCovered}/${secondaryKws.length} supporting terms. Weave missing related concepts naturally into subheadings.`,
      });
    }
  }

  checks.push({
    id: 'keyword_coverage',
    category: 'keyword_coverage',
    label: 'Natural Keyword & Topic Coverage',
    score: Math.min(15, Math.max(0, coverageScore)),
    maxScore: 15,
    status: stuffingWarning ? 'fail' : coverageScore >= 12 ? 'pass' : 'warning',
    evidence: primaryKw
      ? `"${primaryKw}" appears ${kwCount}x (${densityPct}% density)${stuffingWarning ? ' — STUFFING PENALTY' : ''}`
      : 'No primary keyword specified',
    recommendation: stuffingWarning
      ? 'Reduce repetitive keyword usage below 2.5% density.'
      : 'Maintain natural placement in title, opening paragraph, and relevant subheadings.',
  });

  // 4. Search Intent Alignment (max 10)
  const lowerBody = body.toLowerCase();
  const intent = input.searchIntent ?? 'Informational';
  let intentScore = 6;
  if (intent === 'Informational' && (/\b(how to|step|guide|what is|checklist)\b/i.test(body) || h2Matches.length >= 2)) {
    intentScore = 10;
  } else if (intent === 'Commercial' && /\b(compar|vs|criteria|evaluat|pros|cons|alternative)\b/i.test(body)) {
    intentScore = 10;
  } else if (intent === 'Transactional' && /\b(get started|book|demo|pricing|trial|contact|request)\b/i.test(body)) {
    intentScore = 10;
  } else if (intent === 'Local' && /\b(address|hours|near|city|location|service area)\b/i.test(body)) {
    intentScore = 10;
  } else if (intent === 'Navigational') {
    intentScore = 9;
  } else {
    recommendations.push({
      priority: 'Medium',
      title: `Strengthen ${intent} Intent Signals`,
      action: `Include clearer ${intent.toLowerCase()}-intent sections (e.g., ${
        intent === 'Transactional'
          ? 'clear CTA & deliverable overview'
          : intent === 'Commercial'
          ? 'comparison criteria & trade-offs'
          : 'direct answer definitions & numbered steps'
      }).`,
    });
  }

  checks.push({
    id: 'intent',
    category: 'intent',
    label: `Search Intent Alignment (${intent})`,
    score: intentScore,
    maxScore: 10,
    status: intentScore >= 9 ? 'pass' : 'warning',
    evidence: `Evaluated against ${intent} intent patterns`,
    recommendation: intentScore >= 9 ? 'Content matches target search intent.' : `Add stronger ${intent} cues.`,
  });

  // 5. Internal Link Coverage (max 10)
  const mdLinks = [...body.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
  const internalLinks = mdLinks.filter((m) => m[2].startsWith('/') || m[2].includes(targetUrl));
  let linkScore = internalLinks.length >= 2 ? 10 : internalLinks.length === 1 ? 6 : 2;
  if (internalLinks.length < 2) {
    recommendations.push({
      priority: 'Medium',
      title: 'Add Internal Links to Existing Pages',
      action: `Found ${internalLinks.length} internal Markdown link(s). Add 2+ contextual internal links to related crawled pages.`,
    });
  }
  checks.push({
    id: 'links',
    category: 'links',
    label: 'Internal Linking Coverage',
    score: linkScore,
    maxScore: 10,
    status: linkScore >= 9 ? 'pass' : linkScore >= 5 ? 'warning' : 'fail',
    evidence: `${internalLinks.length} internal Markdown links detected`,
    recommendation: 'Link to 2-4 relevant internal pages using descriptive anchor text.',
  });

  // 6. Image Alt Text & Media Check (max 5)
  const mdImages = [...body.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)];
  const missingAlt = mdImages.filter((m) => !m[1].trim()).length;
  const imgScore = mdImages.length === 0 ? 4 : missingAlt === 0 ? 5 : 1;
  if (missingAlt > 0) {
    recommendations.push({
      priority: 'High',
      title: 'Fix Missing Image Alt Attributes',
      action: `${missingAlt} embedded image(s) lack descriptive alt text.`,
    });
  }
  checks.push({
    id: 'images',
    category: 'images',
    label: 'Image Alt Text Hygiene',
    score: imgScore,
    maxScore: 5,
    status: missingAlt === 0 ? 'pass' : 'fail',
    evidence: mdImages.length === 0 ? 'No inline images (text draft)' : `${mdImages.length} images, ${missingAlt} missing alt`,
    recommendation: 'Ensure every embedded visual includes concise, descriptive alt text.',
  });

  // 7. Readability & Clarity (max 10)
  const avgSentLen = estimateAvgSentenceLength(body);
  let readabilityScore = 10;
  let readabilityGrade = 'Clear (Optimal)';
  if (avgSentLen > 28) {
    readabilityScore = 4;
    readabilityGrade = 'Dense / Complex';
    recommendations.push({
      priority: 'Medium',
      title: 'Shorten Long Sentences',
      action: `Average sentence length is ${avgSentLen} words. Break complex sentences under 22 words for better scanning.`,
    });
  } else if (avgSentLen > 22) {
    readabilityScore = 7;
    readabilityGrade = 'Moderate';
  }
  if (wordCount < 150) {
    readabilityScore = Math.min(readabilityScore, 6);
    readabilityGrade = 'Too Brief';
  }

  checks.push({
    id: 'readability',
    category: 'readability',
    label: 'Readability & Sentence Clarity',
    score: readabilityScore,
    maxScore: 10,
    status: readabilityScore >= 8 ? 'pass' : readabilityScore >= 6 ? 'warning' : 'fail',
    evidence: `${wordCount} words · avg ${avgSentLen} words/sentence (${readabilityGrade})`,
    recommendation: 'Keep average sentence length between 12 and 20 words.',
  });

  // 8. Scannability, Lists & Structure (max 10)
  const bulletCount = (body.match(/^(\s*[-*]|\s*\d+\.)\s+/gm) ?? []).length;
  const hasTable = /\|.+\|/.test(body);
  let structureScore = 3;
  if (bulletCount >= 3) structureScore += 4;
  if (wordCount >= 300) structureScore += 2;
  if (hasTable || bulletCount >= 6) structureScore += 1;
  if (bulletCount < 3) {
    recommendations.push({
      priority: 'Low',
      title: 'Improve Scannability with Lists',
      action: 'Add bulleted takeaways, numbered steps, or a comparison table.',
    });
  }
  checks.push({
    id: 'structure',
    category: 'structure',
    label: 'Formatting & Scannable Structure',
    score: Math.min(10, structureScore),
    maxScore: 10,
    status: structureScore >= 8 ? 'pass' : 'warning',
    evidence: `${bulletCount} list items · comparison table: ${hasTable ? 'yes' : 'no'}`,
    recommendation: 'Use concise paragraphs, bulleted checklists, and structured tables.',
  });

  // 9. Schema & AEO Opportunity Detection (max 10)
  const hasFaqBlock = /\?/.test(body) && (/faq|frequently asked/i.test(lowerBody) || (body.match(/\?/g) ?? []).length >= 2);
  const hasJsonLd = /schema\.org|application\/ld\+json/i.test(body);
  const schemaScore = hasFaqBlock && hasJsonLd ? 10 : hasFaqBlock || hasJsonLd ? 7 : 3;
  if (!hasFaqBlock) {
    recommendations.push({
      priority: 'Medium',
      title: 'Add Structured FAQ Section',
      action: 'Add 3-5 direct Q&A pairs to qualify for FAQPage schema and improve AI answer extraction.',
    });
  }
  checks.push({
    id: 'schema',
    category: 'schema',
    label: 'FAQ & Structured Schema Readiness',
    score: schemaScore,
    maxScore: 10,
    status: schemaScore >= 8 ? 'pass' : 'warning',
    evidence: `FAQ Q&A pattern: ${hasFaqBlock ? 'detected' : 'missing'} · JSON-LD snippet: ${hasJsonLd ? 'included' : 'pending'}`,
    recommendation: 'Include direct question-and-answer blocks and pair with FAQPage or Article JSON-LD.',
  });

  // 10. Duplicate / Cannibalization Overlap Check (max 10)
  const overlappingUrls: Array<{ url: string; overlapScore: number; reason: string }> = [];
  const normKw = primaryKw.toLowerCase();
  const normTitle = input.title.toLowerCase().trim();

  for (const page of input.existingPages ?? []) {
    const pTitle = (page.title ?? '').toLowerCase();
    if (normKw && pTitle.includes(normKw) && !page.url.endsWith(targetUrl)) {
      overlappingUrls.push({
        url: page.url,
        overlapScore: 78,
        reason: `Existing crawled page title ("${page.title}") already targets "${primaryKw}".`,
      });
    } else if (normTitle.length > 8 && pTitle === normTitle && !page.url.endsWith(targetUrl)) {
      overlappingUrls.push({
        url: page.url,
        overlapScore: 95,
        reason: `Identical page title exists at ${page.url}.`,
      });
    }
  }

  for (const draft of input.existingDrafts ?? []) {
    if (input.currentDraftId && draft.id === input.currentDraftId) continue;
    const dKw = (draft.target_keyword ?? '').toLowerCase();
    if (normKw && dKw === normKw) {
      overlappingUrls.push({
        url: draft.target_url,
        overlapScore: 85,
        reason: `Another studio draft ("${draft.title}") already targets keyword "${primaryKw}".`,
      });
    }
  }

  const dupScore = overlappingUrls.length === 0 ? 10 : overlappingUrls.length === 1 ? 5 : 2;
  if (overlappingUrls.length > 0) {
    recommendations.push({
      priority: 'High',
      title: 'Potential Keyword Cannibalization / Overlap',
      action: `Detected overlap with ${overlappingUrls[0].url}. Differentiate search intent or consolidate into one canonical page.`,
    });
  }
  checks.push({
    id: 'duplication',
    category: 'duplication',
    label: 'Cannibalization & Duplicate Signal Check',
    score: dupScore,
    maxScore: 10,
    status: dupScore >= 9 ? 'pass' : dupScore >= 5 ? 'warning' : 'fail',
    evidence:
      overlappingUrls.length === 0
        ? 'No overlapping titles or duplicate target keywords found across crawled pages/drafts.'
        : `${overlappingUrls.length} overlapping URL(s) detected (${overlappingUrls[0].url}).`,
    recommendation: 'Ensure one primary intent per URL to avoid internal ranking cannibalization.',
  });

  const overallScore = Math.max(
    0,
    Math.min(100, checks.reduce((acc, c) => acc + c.score, 0))
  );

  const subScores: Record<string, number> = {};
  for (const c of checks) {
    subScores[c.category] = Math.round((c.score / c.maxScore) * 100);
  }

  return {
    overallScore,
    subScores,
    checks,
    keywordDensityPct: densityPct,
    stuffingWarning,
    readabilityGrade,
    wordCount,
    recommendations,
    duplicateRisk: {
      hasOverlap: overlappingUrls.length > 0,
      overlappingUrls,
    },
  };
}

export async function runAndPersistContentOptimization(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  draftId?: string;
  briefId?: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  targetUrl?: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  searchIntent?: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  bodyMarkdown: string;
}) {
  const [pagesRes, draftsRes] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('url, title')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .limit(40),
    params.supabase
      .from('content_drafts')
      .select('id, title, target_url, target_keyword')
      .eq('website_id', params.websiteId)
      .limit(40),
  ]);

  const evalResult = evaluateSeoContentOptimization({
    title: params.title,
    metaTitle: params.metaTitle,
    metaDescription: params.metaDescription,
    targetUrl: params.targetUrl,
    primaryKeyword: params.primaryKeyword,
    secondaryKeywords: params.secondaryKeywords,
    searchIntent: params.searchIntent,
    bodyMarkdown: params.bodyMarkdown,
    existingPages: pagesRes.data ?? [],
    existingDrafts: draftsRes.data ?? [],
    currentDraftId: params.draftId,
  });

  const { data: savedRun, error: insErr } = await params.supabase
    .from('content_optimization_runs')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      draft_id: params.draftId ?? null,
      brief_id: params.briefId ?? null,
      target_url: params.targetUrl ?? '/',
      primary_keyword: params.primaryKeyword ?? '',
      overall_score: evalResult.overallScore,
      sub_scores_json: evalResult.subScores,
      checks_json: evalResult.checks,
      keyword_density_pct: evalResult.keywordDensityPct,
      stuffing_warning: evalResult.stuffingWarning,
      readability_grade: evalResult.readabilityGrade,
      word_count: evalResult.wordCount,
      recommendations_json: evalResult.recommendations,
      duplicate_risk_json: evalResult.duplicateRisk,
      created_by: params.userId,
    })
    .select('*')
    .single();

  if (insErr || !savedRun) {
    throw new Error(insErr?.message ?? 'Failed saving optimization run.');
  }

  if (params.draftId) {
    await params.supabase
      .from('content_drafts')
      .update({ optimization_score: evalResult.overallScore })
      .eq('id', params.draftId);
  }

  return savedRun;
}

export async function listOptimizationRuns(supabase: SupabaseClient, websiteId: string, draftId?: string) {
  let q = supabase
    .from('content_optimization_runs')
    .select('*')
    .eq('website_id', websiteId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (draftId) q = q.eq('draft_id', draftId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}
