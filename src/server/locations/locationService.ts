import type { SupabaseClient } from '@supabase/supabase-js';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';
import type { LocalLocationExtended } from '@/src/types/rankpilot';

function tokenizeNormalized(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function analyzeLocationContentUniqueness(
  locations: Array<{
    id: string;
    location_name?: string;
    name?: string;
    city: string;
    location_url?: string | null;
    primary_keyword?: string | null;
    local_content_summary?: string;
  }>
): Map<
  string,
  {
    uniquenessScore: number;
    thinContentFlag: boolean;
    duplicateContentFlag: boolean;
    recommendations: Array<{ severity: string; title: string; detail: string }>;
  }
> {
  const result = new Map<
    string,
    {
      uniquenessScore: number;
      thinContentFlag: boolean;
      duplicateContentFlag: boolean;
      recommendations: Array<{ severity: string; title: string; detail: string }>;
    }
  >();

  const tokenSets = new Map<string, Set<string>>();
  for (const loc of locations) {
    tokenSets.set(loc.id, tokenizeNormalized(loc.local_content_summary ?? ''));
  }

  for (const loc of locations) {
    const summary = (loc.local_content_summary ?? '').trim();
    const wordCount = summary ? summary.split(/\s+/).length : 0;
    const thinContentFlag = wordCount < 40;
    let maxSim = 0;
    let similarCity = '';

    const tokensA = tokenSets.get(loc.id) ?? new Set<string>();
    for (const other of locations) {
      if (other.id === loc.id) continue;
      const tokensB = tokenSets.get(other.id) ?? new Set<string>();
      const sim = jaccardSimilarity(tokensA, tokensB);
      if (sim > maxSim) {
        maxSim = sim;
        similarCity = other.city;
      }
    }

    const duplicateContentFlag = maxSim >= 0.72 && wordCount >= 10;
    const uniquenessScore = Math.max(
      0,
      Math.min(100, Math.round((1 - maxSim) * 100) - (thinContentFlag ? 20 : 0))
    );

    const recommendations: Array<{ severity: string; title: string; detail: string }> = [];
    if (!loc.location_url) {
      recommendations.push({
        severity: 'High',
        title: 'Assign dedicated local landing page URL',
        detail: `Create or link a canonical URL for ${loc.city} with authentic local staff, case studies, and directions.`,
      });
    }
    if (thinContentFlag) {
      recommendations.push({
        severity: 'High',
        title: 'Thin local page summary detected',
        detail:
          'Add genuine local differentiators (on-site team, local projects, parking/transit notes, city-specific testimonials) rather than short boilerplate.',
      });
    }
    if (duplicateContentFlag) {
      recommendations.push({
        severity: 'Critical',
        title: `Cookie-cutter overlap detected with ${similarCity}`,
        detail: `${Math.round(
          maxSim * 100
        )}% lexical overlap. Rewrite this location page with first-party local proof so search engines do not treat it as doorway content.`,
      });
    }

    result.set(loc.id, {
      uniquenessScore,
      thinContentFlag,
      duplicateContentFlag,
      recommendations,
    });
  }

  return result;
}

function toDisplayNapStatus(raw: unknown): LocalLocationExtended['napStatus'] {
  switch (String(raw ?? '')) {
    case 'phone_mismatch':
    case 'Phone Mismatch':
      return 'Phone Mismatch';
    case 'hours_outdated':
    case 'Hours Outdated':
      return 'Hours Outdated';
    default:
      return 'Consistent';
  }
}

export async function listWebsiteLocations(params: {
  supabase: SupabaseClient;
  websiteId: string;
}): Promise<LocalLocationExtended[]> {
  const { data: rows } = await params.supabase
    .from('business_locations')
    .select('*')
    .eq('website_id', params.websiteId)
    .order('created_at', { ascending: true });

  return (rows ?? []).map((r) => {
    const hoursJson = r.hours_json as { summary?: string } | null;
    return {
      id: String(r.id),
      name: String(r.name ?? r.location_name ?? ''),
      address: String(r.address ?? ''),
      phone: String(r.phone ?? ''),
      city: String(r.city ?? ''),
      gbpHealth: Number(r.gbp_health ?? r.gbp_health_score ?? 0),
      rating: String(r.rating ?? r.average_rating ?? '0.0'),
      reviews: Number(r.review_count ?? r.total_reviews ?? 0),
      unansweredReviews: Number(r.unanswered_reviews ?? 0),
      napStatus: toDisplayNapStatus(r.nap_status),
      packRank: String(r.pack_rank ?? r.map_pack_rank ?? 'Pending'),
      hoursSummary: String(hoursJson?.summary ?? r.hours_summary ?? 'Mon-Sat · Check GBP'),
      locationUrl: r.location_url ? String(r.location_url) : null,
      primaryKeyword: r.primary_keyword ? String(r.primary_keyword) : null,
      secondaryKeywords: Array.isArray(r.secondary_keywords) ? r.secondary_keywords.map(String) : [],
      localContentSummary: String(r.local_content_summary ?? ''),
      uniquenessScore: Number(r.uniqueness_score ?? 100),
      thinContentFlag: Boolean(r.thin_content_flag),
      duplicateContentFlag: Boolean(r.duplicate_content_flag),
      localRecommendations: Array.isArray(r.local_recommendations_json)
        ? (r.local_recommendations_json as Array<{ severity: string; title: string; detail: string }>)
        : [],
      lastAuditedAt: r.last_audited_at ? String(r.last_audited_at) : null,
    };
  });
}

export async function createOrUpdateLocation(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  planId: string;
  userId: string;
  input: {
    id?: string;
    locationName: string;
    address: string;
    city: string;
    phone: string;
    locationUrl?: string;
    primaryKeyword?: string;
    secondaryKeywords?: string[];
    localContentSummary?: string;
    hoursSummary?: string;
  };
}): Promise<{ ok: true; locationId: string } | { ok: false; statusCode: number; error: string }> {
  if (!params.input.id) {
    const quota = await consumeOrgQuota({
      supabase: params.supabase,
      organizationId: params.organizationId,
      metric: 'business_locations',
      units: 1,
      planId: params.planId,
      websiteId: params.websiteId,
      actorUserId: params.userId,
      sourceRoute: '/api/locations',
      allowOverageOverride: false,
    });
    if (!quota.allowed) {
      return {
        ok: false,
        statusCode: 429,
        error: `Business location limit reached (${quota.used}/${quota.limit}). Upgrade your plan to add more locations.`,
      };
    }
  }

  let savedId = params.input.id ?? '';
  const hoursSummary = params.input.hoursSummary?.trim() || 'Mon-Sat 9:00-18:00';
  if (savedId) {
    const { error } = await params.supabase
      .from('business_locations')
      .update({
        name: params.input.locationName.trim(),
        address: params.input.address.trim(),
        city: params.input.city.trim(),
        phone: params.input.phone.trim(),
        location_url: params.input.locationUrl?.trim() || null,
        primary_keyword: params.input.primaryKeyword?.trim() || null,
        secondary_keywords: params.input.secondaryKeywords ?? [],
        local_content_summary: params.input.localContentSummary?.trim() ?? '',
        hours_json: { summary: hoursSummary },
      })
      .eq('id', savedId)
      .eq('website_id', params.websiteId);
    if (error) return { ok: false, statusCode: 500, error: error.message };
  } else {
    const { data, error } = await params.supabase
      .from('business_locations')
      .insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        name: params.input.locationName.trim(),
        address: params.input.address.trim(),
        city: params.input.city.trim(),
        phone: params.input.phone.trim(),
        location_url: params.input.locationUrl?.trim() || null,
        primary_keyword: params.input.primaryKeyword?.trim() || null,
        secondary_keywords: params.input.secondaryKeywords ?? [],
        local_content_summary: params.input.localContentSummary?.trim() ?? '',
        hours_json: { summary: hoursSummary },
      })
      .select('id')
      .single();
    if (error || !data) return { ok: false, statusCode: 500, error: error?.message ?? 'Failed adding location.' };
    savedId = String(data.id);
  }

  // Re-run duplicate/thin content analysis across all locations for this website
  const { data: allLocs } = await params.supabase
    .from('business_locations')
    .select('id, name, city, location_url, primary_keyword, local_content_summary')
    .eq('website_id', params.websiteId);

  if (allLocs && allLocs.length > 0) {
    const analysis = analyzeLocationContentUniqueness(allLocs);
    const nowIso = new Date().toISOString();
    for (const loc of allLocs) {
      const a = analysis.get(String(loc.id));
      if (a) {
        await params.supabase
          .from('business_locations')
          .update({
            uniqueness_score: a.uniquenessScore,
            thin_content_flag: a.thinContentFlag,
            duplicate_content_flag: a.duplicateContentFlag,
            local_recommendations_json: a.recommendations,
            last_audited_at: nowIso,
          })
          .eq('id', loc.id);
      }
    }
  }

  return { ok: true, locationId: savedId };
}
