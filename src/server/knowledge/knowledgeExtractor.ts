import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';

export type KnowledgeEntityType =
  | 'business'
  | 'product_service'
  | 'location'
  | 'contact'
  | 'terminology'
  | 'service_area'
  | 'faq'
  | 'other_entity';

export type KnowledgeVerificationStatus = 'verified' | 'pending_review' | 'corrected' | 'rejected';

export interface KnowledgeDraftItem {
  entityType: KnowledgeEntityType;
  name: string;
  canonicalValue: string;
  description: string;
  sourceUrl: string | null;
  sourceOrigin: 'crawled_page' | 'website_profile' | 'business_location' | 'user_provided';
  verificationStatus: KnowledgeVerificationStatus;
  confidence: number;
  facts: Array<{
    factKey: string;
    factValue: string;
    sourceUrl: string | null;
    confidence: number;
  }>;
}

const aiExtractedEntitySchema = z.object({
  entityType: z.enum(['product_service', 'terminology', 'service_area', 'faq', 'contact', 'other_entity']),
  name: z.string().min(2).max(120),
  canonicalValue: z.string().min(2).max(300),
  description: z.string().min(4).max(400),
  sourceUrl: z.string().max(400).nullable(),
  confidence: z.number().int().min(40).max(95),
  facts: z
    .array(
      z.object({
        factKey: z.string().min(2).max(80),
        factValue: z.string().min(2).max(300),
      })
    )
    .min(1)
    .max(6),
});

const aiKnowledgeExtractionSchema = z.object({
  entities: z.array(aiExtractedEntitySchema).max(10),
});

const aiKnowledgeGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    entities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          entityType: {
            type: Type.STRING,
            enum: ['product_service', 'terminology', 'service_area', 'faq', 'contact', 'other_entity'],
          },
          name: { type: Type.STRING },
          canonicalValue: { type: Type.STRING },
          description: { type: Type.STRING },
          sourceUrl: { type: Type.STRING, nullable: true },
          confidence: { type: Type.INTEGER },
          facts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                factKey: { type: Type.STRING },
                factValue: { type: Type.STRING },
              },
              required: ['factKey', 'factValue'],
            },
          },
        },
        required: ['entityType', 'name', 'canonicalValue', 'description', 'sourceUrl', 'confidence', 'facts'],
      },
    },
  },
  required: ['entities'],
};

export function extractDeterministicKnowledgeFromProfile(params: {
  website: {
    domain: string;
    business_name: string;
    industry: string;
    region_label: string;
  };
  locations: Array<{
    name: string;
    address: string;
    city: string;
    phone: string;
  }>;
  crawledPages: Array<{
    url: string;
    title: string | null;
    meta_description: string | null;
    h1_texts: string[];
    schema_types: string[];
  }>;
}): KnowledgeDraftItem[] {
  const items: KnowledgeDraftItem[] = [];
  const homepageUrl = `https://${params.website.domain}`;

  // 1. Verified business entity from profile
  items.push({
    entityType: 'business',
    name: params.website.business_name,
    canonicalValue: params.website.domain,
    description: `${params.website.industry} organization operating in ${params.website.region_label}.`,
    sourceUrl: homepageUrl,
    sourceOrigin: 'website_profile',
    verificationStatus: 'verified',
    confidence: 100,
    facts: [
      { factKey: 'official_domain', factValue: params.website.domain, sourceUrl: homepageUrl, confidence: 100 },
      { factKey: 'business_name', factValue: params.website.business_name, sourceUrl: homepageUrl, confidence: 100 },
      { factKey: 'industry', factValue: params.website.industry, sourceUrl: homepageUrl, confidence: 100 },
      { factKey: 'primary_market', factValue: params.website.region_label, sourceUrl: homepageUrl, confidence: 100 },
    ],
  });

  // 2. Verified business locations (if present)
  for (const loc of params.locations) {
    items.push({
      entityType: 'location',
      name: loc.name,
      canonicalValue: `${loc.address}, ${loc.city}`,
      description: `Verified business location in ${loc.city}.`,
      sourceUrl: homepageUrl,
      sourceOrigin: 'business_location',
      verificationStatus: 'verified',
      confidence: 100,
      facts: [
        { factKey: 'address', factValue: `${loc.address}, ${loc.city}`, sourceUrl: homepageUrl, confidence: 100 },
        { factKey: 'phone', factValue: loc.phone, sourceUrl: homepageUrl, confidence: 100 },
      ],
    });
  }

  // 3. Deterministic crawled page topic/service candidates (marked pending_review so user validates)
  const seenH1 = new Set<string>();
  for (const page of params.crawledPages.slice(0, 12)) {
    const h1 = page.h1_texts?.[0]?.trim();
    const label = h1 || page.title?.trim();
    if (!label || label.length < 3) continue;
    const key = label.toLowerCase();
    if (seenH1.has(key)) continue;
    seenH1.add(key);

    items.push({
      entityType: 'product_service',
      name: label.slice(0, 110),
      canonicalValue: page.url,
      description: page.meta_description?.slice(0, 300) || `Extracted from crawled page heading on ${page.url}`,
      sourceUrl: page.url,
      sourceOrigin: 'crawled_page',
      verificationStatus: 'pending_review',
      confidence: 78,
      facts: [
        {
          factKey: 'page_heading',
          factValue: label.slice(0, 220),
          sourceUrl: page.url,
          confidence: 82,
        },
        ...(page.schema_types.length > 0
          ? [
              {
                factKey: 'detected_schema',
                factValue: page.schema_types.join(', '),
                sourceUrl: page.url,
                confidence: 90,
              },
            ]
          : []),
      ],
    });
  }

  return items;
}

export async function extractAndPersistKnowledgeGraph(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  useAiEnrichment?: boolean;
  providerId?: SupportedAiProviderId;
}) {
  const [siteRes, locRes, pagesRes] = await Promise.all([
    params.supabase
      .from('websites')
      .select('domain, business_name, industry, region_label')
      .eq('id', params.websiteId)
      .single(),
    params.supabase
      .from('business_locations')
      .select('name, address, city, phone')
      .eq('website_id', params.websiteId)
      .limit(20),
    params.supabase
      .from('crawled_pages')
      .select('url, title, meta_description, h1_texts, schema_types')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .order('crawled_at', { ascending: false })
      .limit(20),
  ]);

  if (siteRes.error || !siteRes.data) {
    throw new Error('Website record not found.');
  }

  const website = siteRes.data;
  const locations = locRes.data ?? [];
  const crawledPages = (pagesRes.data ?? []).map((p) => ({
    url: String(p.url),
    title: p.title ? String(p.title) : null,
    meta_description: p.meta_description ? String(p.meta_description) : null,
    h1_texts: Array.isArray(p.h1_texts) ? (p.h1_texts as string[]) : [],
    schema_types: Array.isArray(p.schema_types) ? (p.schema_types as string[]) : [],
  }));

  const draftEntities = extractDeterministicKnowledgeFromProfile({
    website,
    locations,
    crawledPages,
  });

  // Optional AI enrichment strictly from crawled page context — ALWAYS stored as pending_review!
  if (params.useAiEnrichment && crawledPages.length > 0) {
    const provider = getAiProvider(params.providerId ?? 'gemini');
    if (provider.isConfigured()) {
      const validUrls = new Set(crawledPages.map((p) => p.url));
      try {
        const result = await provider.generateStructured({
          systemInstruction: [
            'Extract structured business services, terminology, FAQs, and service areas ONLY from the provided crawled page titles, H1s, and meta descriptions.',
            'NEVER invent facts, pricing, certifications, addresses, or claims not explicitly present in the crawled evidence.',
            'Always link each entity to the exact sourceUrl from crawledPages where it was observed.',
          ].join(' '),
          prompt: `Website: ${website.business_name} (${website.domain}). Extract concise business knowledge entities from:\n${JSON.stringify(crawledPages.slice(0, 12))}`,
          responseSchema: aiKnowledgeGeminiSchema,
          zodSchema: aiKnowledgeExtractionSchema,
          thinkingLevel: 'LOW',
        });

        for (const ent of result.data.entities) {
          const validSource = ent.sourceUrl && validUrls.has(ent.sourceUrl) ? ent.sourceUrl : null;
          draftEntities.push({
            entityType: ent.entityType,
            name: ent.name,
            canonicalValue: ent.canonicalValue,
            description: ent.description,
            sourceUrl: validSource,
            sourceOrigin: 'crawled_page',
            // AI-extracted facts NEVER auto-promote to verified
            verificationStatus: 'pending_review',
            confidence: Math.min(85, ent.confidence),
            facts: ent.facts.map((f) => ({
              factKey: f.factKey,
              factValue: f.factValue,
              sourceUrl: validSource,
              confidence: Math.min(85, ent.confidence),
            })),
          });
        }

        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          feature: 'knowledge_extraction',
          provider: provider.id,
          modelId: result.modelId,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          totalTokens: result.usage.totalTokens,
          estimatedCostUsd: result.usage.estimatedCostUsd,
          latencyMs: result.usage.latencyMs,
          status: 'success',
        });
      } catch (err) {
        if (err instanceof AiProviderError && err.code === 'PROVIDER_NOT_CONFIGURED') {
          // Graceful skip if optional enrichment cannot run
        } else {
          throw err;
        }
      }
    }
  }

  // Clear prior pending_review items (preserving user-verified, user-corrected, and user-rejected records!)
  await params.supabase
    .from('knowledge_entities')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('verification_status', 'pending_review');

  // Avoid duplicating already verified/corrected entities by name+type
  const { data: existingRows } = await params.supabase
    .from('knowledge_entities')
    .select('id, name, entity_type')
    .eq('website_id', params.websiteId);

  const existingKeys = new Set(
    (existingRows ?? []).map((r) => `${String(r.entity_type)}::${String(r.name).toLowerCase()}`)
  );

  let insertedCount = 0;
  for (const item of draftEntities) {
    const key = `${item.entityType}::${item.name.toLowerCase()}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);

    const { data: insertedEnt, error: entErr } = await params.supabase
      .from('knowledge_entities')
      .insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        entity_type: item.entityType,
        name: item.name,
        canonical_value: item.canonicalValue,
        description: item.description,
        source_url: item.sourceUrl,
        source_origin: item.sourceOrigin,
        verification_status: item.verificationStatus,
        confidence: item.confidence,
        last_verified_at: item.verificationStatus === 'verified' ? new Date().toISOString() : null,
        reviewed_by: item.verificationStatus === 'verified' ? params.userId : null,
      })
      .select('id')
      .single();

    if (entErr || !insertedEnt) continue;
    insertedCount += 1;

    if (item.facts.length > 0) {
      await params.supabase.from('knowledge_facts').insert(
        item.facts.map((f) => ({
          organization_id: params.organizationId,
          website_id: params.websiteId,
          entity_id: insertedEnt.id,
          fact_key: f.factKey,
          fact_value: f.factValue,
          source_url: f.sourceUrl,
          source_origin: item.sourceOrigin,
          verification_status: item.verificationStatus,
          confidence: f.confidence,
          last_verified_at: item.verificationStatus === 'verified' ? new Date().toISOString() : null,
          reviewed_by: item.verificationStatus === 'verified' ? params.userId : null,
        }))
      );
    }
  }

  return {
    insertedEntities: insertedCount,
    graph: await getKnowledgeGraph(params.supabase, params.websiteId),
  };
}

export async function getKnowledgeGraph(supabase: SupabaseClient, websiteId: string) {
  const [{ data: entities, error: entErr }, { data: facts, error: factErr }] = await Promise.all([
    supabase
      .from('knowledge_entities')
      .select('*')
      .eq('website_id', websiteId)
      .order('verification_status', { ascending: true })
      .order('created_at', { ascending: false }),
    supabase
      .from('knowledge_facts')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false }),
  ]);

  if (entErr) throw new Error(entErr.message);
  if (factErr) throw new Error(factErr.message);

  const entityList = entities ?? [];
  const factList = facts ?? [];

  const summary = {
    totalEntities: entityList.length,
    totalFacts: factList.length,
    verifiedFacts: factList.filter((f) => f.verification_status === 'verified' || f.verification_status === 'corrected').length,
    pendingReviewFacts: factList.filter((f) => f.verification_status === 'pending_review').length,
    rejectedFacts: factList.filter((f) => f.verification_status === 'rejected').length,
  };

  return {
    entities: entityList,
    facts: factList,
    summary,
  };
}

export async function reviewKnowledgeRecord(params: {
  supabase: SupabaseClient;
  organizationId: string;
  userId: string;
  targetType: 'entity' | 'fact';
  recordId: string;
  verificationStatus: KnowledgeVerificationStatus;
  correctedValue?: string;
}) {
  const now = new Date().toISOString();

  if (params.targetType === 'fact') {
    const updatePayload: Record<string, unknown> = {
      verification_status: params.verificationStatus,
      reviewed_by: params.userId,
      last_verified_at:
        params.verificationStatus === 'verified' || params.verificationStatus === 'corrected' ? now : null,
    };
    if (params.correctedValue && params.correctedValue.trim()) {
      updatePayload.fact_value = params.correctedValue.trim();
      updatePayload.source_origin = 'user_provided';
      updatePayload.confidence = 100;
    }

    const { data, error } = await params.supabase
      .from('knowledge_facts')
      .update(updatePayload)
      .eq('id', params.recordId)
      .eq('organization_id', params.organizationId)
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data;
  }

  const updatePayload: Record<string, unknown> = {
    verification_status: params.verificationStatus,
    reviewed_by: params.userId,
    last_verified_at:
      params.verificationStatus === 'verified' || params.verificationStatus === 'corrected' ? now : null,
  };
  if (params.correctedValue && params.correctedValue.trim()) {
    updatePayload.canonical_value = params.correctedValue.trim();
    updatePayload.source_origin = 'user_provided';
    updatePayload.confidence = 100;
  }

  const { data, error } = await params.supabase
    .from('knowledge_entities')
    .update(updatePayload)
    .eq('id', params.recordId)
    .eq('organization_id', params.organizationId)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data;
}
