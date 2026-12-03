import * as cheerio from 'cheerio';
import { isSameCrawlTargetHost, normalizeUrl } from './urlNormalizer';

export interface HeadingNode {
  level: number;
  text: string;
}

export interface ExtractedLink {
  rawHref: string;
  normalizedUrl: string;
  isInternal: boolean;
  anchorText: string;
  rel: string;
}

export interface ExtractedImage {
  src: string;
  alt: string | null;
  hasWidth: boolean;
  hasHeight: boolean;
}

export interface ExtractedHtmlData {
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  htmlLang: string | null;
  hasViewport: boolean;
  headings: HeadingNode[];
  h1Texts: string[];
  links: ExtractedLink[];
  internalLinksCount: number;
  externalLinksCount: number;
  images: ExtractedImage[];
  imagesTotal: number;
  imagesMissingAlt: number;
  imagesEmptyAlt: number;
  imagesMissingDimensions: number;
  hasMixedContent: boolean;
  mixedContentUrls: string[];
  schemaTypes: string[];
  jsonLdValid: boolean | null;
  jsonLdErrors: string[];
  scriptCount: number;
  stylesheetCount: number;
  wordCount: number;
}

function collectSchemaTypes(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectSchemaTypes(item, out);
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj['@type'] === 'string') {
    out.add(obj['@type']);
  } else if (Array.isArray(obj['@type'])) {
    for (const t of obj['@type']) {
      if (typeof t === 'string') out.add(t);
    }
  }
  if (obj['@graph']) {
    collectSchemaTypes(obj['@graph'], out);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectSchemaTypes(val, out);
    }
  }
}

export function extractHtmlSignals(params: {
  html: string;
  pageUrl: string;
  targetDomain: string;
}): ExtractedHtmlData {
  const { html, pageUrl, targetDomain } = params;
  const $ = cheerio.load(html);

  const titleRaw = $('head title').first().text().trim();
  const title = titleRaw.length > 0 ? titleRaw : null;

  let metaDescription: string | null = null;
  let robotsMeta: string | null = null;
  let hasViewport = false;

  $('head meta').each((_idx, el) => {
    const name = ($(el).attr('name') ?? '').trim().toLowerCase();
    const content = ($(el).attr('content') ?? '').trim();
    if (name === 'description' && metaDescription === null) {
      metaDescription = content;
    } else if (name === 'robots') {
      robotsMeta = robotsMeta ? `${robotsMeta}, ${content}` : content;
    } else if (name === 'viewport' && content.length > 0) {
      hasViewport = true;
    }
  });

  const canonicalRaw = $('head link[rel~="canonical"]').first().attr('href')?.trim() ?? null;
  const htmlLangRaw = $('html').attr('lang')?.trim() ?? null;
  const htmlLang = htmlLangRaw && htmlLangRaw.length > 0 ? htmlLangRaw : null;

  const headings: HeadingNode[] = [];
  const h1Texts: string[] = [];
  $('h1, h2, h3, h4, h5, h6').each((_idx, el) => {
    const tagName = (el.tagName || '').toLowerCase();
    const level = Number(tagName.slice(1));
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (level >= 1 && level <= 6) {
      headings.push({ level, text });
      if (level === 1 && text.length > 0) {
        h1Texts.push(text);
      }
    }
  });

  const links: ExtractedLink[] = [];
  const seenInternal = new Set<string>();
  const seenExternal = new Set<string>();

  $('a[href]').each((_idx, el) => {
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:')
    ) {
      return;
    }
    const normalized = normalizeUrl(rawHref, pageUrl);
    if (!normalized) return;

    const isInternal = isSameCrawlTargetHost(normalized, targetDomain);
    if (isInternal) {
      seenInternal.add(normalized);
    } else {
      seenExternal.add(normalized);
    }

    links.push({
      rawHref,
      normalizedUrl: normalized,
      isInternal,
      anchorText: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120),
      rel: ($(el).attr('rel') ?? '').trim().toLowerCase(),
    });
  });

  const isPageHttps = pageUrl.startsWith('https://');
  const mixedContentSet = new Set<string>();

  const checkMixed = (urlVal?: string) => {
    if (!isPageHttps || !urlVal) return;
    const trimmed = urlVal.trim();
    if (trimmed.toLowerCase().startsWith('http://')) {
      mixedContentSet.add(trimmed);
    }
  };

  const images: ExtractedImage[] = [];
  let imagesMissingAlt = 0;
  let imagesEmptyAlt = 0;
  let imagesMissingDimensions = 0;

  $('img').each((_idx, el) => {
    const src = ($(el).attr('src') ?? $(el).attr('data-src') ?? '').trim();
    checkMixed(src);

    const altAttr = $(el).attr('alt');
    const alt = altAttr === undefined ? null : altAttr.trim();
    if (alt === null) {
      imagesMissingAlt += 1;
    } else if (alt === '') {
      imagesEmptyAlt += 1;
    }

    const width = ($(el).attr('width') ?? '').trim();
    const height = ($(el).attr('height') ?? '').trim();
    const hasWidth = width.length > 0;
    const hasHeight = height.length > 0;
    if (!hasWidth || !hasHeight) {
      imagesMissingDimensions += 1;
    }

    images.push({ src, alt, hasWidth, hasHeight });
  });

  let scriptCount = 0;
  let stylesheetCount = 0;

  $('script').each((_idx, el) => {
    const type = ($(el).attr('type') ?? '').trim().toLowerCase();
    const src = $(el).attr('src');
    if (type !== 'application/ld+json') {
      scriptCount += 1;
    }
    checkMixed(src);
  });

  $('link[rel~="stylesheet"]').each((_idx, el) => {
    stylesheetCount += 1;
    checkMixed($(el).attr('href'));
  });

  $('iframe[src], video[src], audio[src], source[src]').each((_idx, el) => {
    checkMixed($(el).attr('src'));
  });

  const schemaTypesSet = new Set<string>();
  const jsonLdErrors: string[] = [];
  let jsonLdCount = 0;

  $('script[type="application/ld+json"]').each((idx, el) => {
    jsonLdCount += 1;
    const raw = $(el).html()?.trim() ?? '';
    if (!raw) {
      jsonLdErrors.push(`JSON-LD block #${idx + 1} is empty.`);
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      collectSchemaTypes(parsed, schemaTypesSet);
    } catch (err) {
      jsonLdErrors.push(
        `JSON-LD block #${idx + 1} invalid syntax: ${err instanceof Error ? err.message : 'parse error'}`
      );
    }
  });

  const jsonLdValid = jsonLdCount === 0 ? null : jsonLdErrors.length === 0;

  // Estimate visible body word count
  $('script, style, noscript').remove();
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText.length > 0 ? bodyText.split(' ').length : 0;

  return {
    title,
    metaDescription,
    canonicalUrl: canonicalRaw,
    robotsMeta,
    htmlLang,
    hasViewport,
    headings,
    h1Texts,
    links,
    internalLinksCount: seenInternal.size,
    externalLinksCount: seenExternal.size,
    images,
    imagesTotal: images.length,
    imagesMissingAlt,
    imagesEmptyAlt,
    imagesMissingDimensions,
    hasMixedContent: mixedContentSet.size > 0,
    mixedContentUrls: Array.from(mixedContentSet).slice(0, 20),
    schemaTypes: Array.from(schemaTypesSet),
    jsonLdValid,
    jsonLdErrors,
    scriptCount,
    stylesheetCount,
    wordCount,
  };
}
