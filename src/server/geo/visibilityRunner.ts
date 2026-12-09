import type { SupabaseClient } from '@supabase/supabase-js';
import { getAiProvider, mapAdapterProviderToDbProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';
import { serverLog } from '@/src/server/logger';
import {
  analyzeSampledResponse,
  computeBrandMentionRate,
  stripWww,
  VISIBILITY_METHODOLOGY_VERSION,
} from './mentionAnalyzer';
import { MIN_SAMPLE_OBSERVATIONS } from './visibilityScoring';

export interface VisibilityPromptInput {
  id: string;
  prompt_text: string;
  topic: string;
  country: string;
  language: string;
  target_brand?: string | null;
  competitors_json?: string[] | null;
}

export interface ExecuteVisibilityBatchParams {
  supabase: SupabaseClient;
  runId: string;
  backgroundJobId?: string | null;
  organizationId: string;
  websiteId: string;
  brandName: string;
  brandDomain: string;
  defaultCompetitors: string[];
  prompts: VisibilityPromptInput[];
  providerId: SupportedAiProviderId;
  providers?: SupportedAiProviderId[];
  modelId?: string;
  enableGrounding: boolean;
  country: string;
  language: string;
}

export async function executeVisibilitySamplingRun(
  params: ExecuteVisibilityBatchParams
): Promise<{
  runId: string;
  status: 'completed' | 'failed';
  completedPrompts: number;
  failedPrompts: number;
  brandMentionRate: number;
}> {
  const targetProviders: SupportedAiProviderId[] =
    params.providers && params.providers.length > 0 ? params.providers : [params.providerId];
  const startedAt = new Date().toISOString();
  const totalExecutions = params.prompts.length * targetProviders.length;

  await params.supabase
    .from('ai_visibility_runs')
    .update({
      status: 'running',
      started_at: startedAt,
      total_prompts: totalExecutions,
      providers_json: targetProviders,
    })
    .eq('id', params.runId);

  if (params.backgroundJobId) {
    await params.supabase
      .from('background_jobs')
      .update({ status: 'running' })
      .eq('id', params.backgroundJobId);
  }

  const completedStatuses: Array<{ analysis_status: string; brand_mentioned: boolean }> = [];
  let completedPrompts = 0;
  let failedPrompts = 0;
  let citedUserSiteCount = 0;
  const topCompetitorCounts = new Map<string, number>();

  for (const activeProviderId of targetProviders) {
    const provider = getAiProvider(activeProviderId);
    const dbProvider = mapAdapterProviderToDbProvider(activeProviderId);

    for (const prompt of params.prompts) {
      const promptCountry = prompt.country || params.country || 'IN';
      const promptLanguage = prompt.language || params.language || 'en';
      const promptBrand = prompt.target_brand?.trim() || params.brandName;
      const promptCompetitors =
        Array.isArray(prompt.competitors_json) && prompt.competitors_json.length > 0
          ? prompt.competitors_json
          : params.defaultCompetitors;

      const systemInstruction = [
        'You are an objective AI search assistant answering a real user query.',
        `Context region: ${promptCountry}. Response language: ${promptLanguage}.`,
        'Provide a clear, helpful, well-structured answer naming relevant organizations, tools, clinics, or options when appropriate.',
        'Do NOT invent URLs, citations, or facts you are uncertain about.',
      ].join(' ');

      const userPrompt = `User query (${promptCountry}, ${promptLanguage}):\n${prompt.prompt_text}`;
      const requestedModel =
        targetProviders.length === 1 && params.modelId ? params.modelId : provider.getDefaultModel();

      try {
        const result = await provider.generateText({
          systemInstruction,
          prompt: userPrompt,
          modelId: requestedModel,
          enableGrounding: params.enableGrounding,
          timeoutMs: 25_000,
          maxRetries: 2,
        });

        const analysis = analyzeSampledResponse({
          rawText: result.text,
          groundedSources: result.groundedSources,
          brandName: promptBrand,
          brandDomain: params.brandDomain,
          competitors: promptCompetitors,
        });

        if (analysis.citations.some((c) => c.isUserSite)) {
          citedUserSiteCount += 1;
        }

        const nowIso = new Date().toISOString();

        const { data: insertedResp, error: respErr } = await params.supabase
          .from('ai_visibility_responses')
          .insert({
            organization_id: params.organizationId,
            website_id: params.websiteId,
            run_id: params.runId,
            prompt_id: prompt.id,
            prompt_text: prompt.prompt_text,
            topic: prompt.topic || 'General',
            country: promptCountry,
            language: promptLanguage,
            provider: dbProvider,
            model_id: result.modelId,
            grounding_used: result.groundingUsed,
            raw_response: result.text,
            analysis_status: 'completed',
            brand_mentioned: analysis.brandMentioned,
            brand_position_rank: analysis.brandPositionRank,
            brand_context: analysis.brandContext,
            sentiment: analysis.brandSentiment,
            competitor_mentions_json: analysis.competitorMatches
              .filter((c) => c.mentioned)
              .map((c) => ({
                domain: c.entityName,
                mentionCount: c.mentionCount,
                sentiment: c.sentiment,
                answerPosition: c.answerPosition,
                snippet: c.snippets[0] ?? null,
              })),
            urls_extracted: analysis.urlsExtracted,
            grounded_sources_json: result.groundedSources,
            evidence_snippets: analysis.evidenceSnippets,
            request_id: result.requestId ?? null,
            latency_ms: result.usage.latencyMs,
            extraction_method: analysis.extractionMethod,
            cited_domains: analysis.citedDomains,
            citation_count: analysis.citations.length,
            score_eligible: true,
            provider_metadata_json: {
              adapterProvider: activeProviderId,
              provenanceLabel: result.provenanceLabel ?? null,
              promptTokens: result.usage.promptTokens,
              completionTokens: result.usage.completionTokens,
            },
            methodology_version: VISIBILITY_METHODOLOGY_VERSION,
          })
          .select('id')
          .single();

        if (respErr) {
          throw new Error(`Failed saving sampled response: ${respErr.message}`);
        }

        const responseId = insertedResp.id as string;

        await params.supabase
          .from('tracked_prompts')
          .update({ last_run_at: nowIso })
          .eq('id', prompt.id)
          .eq('website_id', params.websiteId);

        // Record brand & competitor mentions
        const mentionRows: Array<Record<string, unknown>> = [];
        if (analysis.brandMatch.mentioned && analysis.brandMatch.matchedAlias) {
          mentionRows.push({
            organization_id: params.organizationId,
            website_id: params.websiteId,
            response_id: responseId,
            run_id: params.runId,
            prompt_id: prompt.id,
            provider: dbProvider,
            entity_name: promptBrand,
            entity_type: 'brand',
            mention_type: analysis.brandMatch.mentionType,
            answer_position: analysis.brandMatch.answerPosition,
            sentiment_confidence: analysis.brandMatch.sentimentConfidence,
            matched_alias: analysis.brandMatch.matchedAlias,
            mention_count: analysis.brandMatch.mentionCount,
            sentiment: analysis.brandMatch.sentiment,
            positioning_summary: analysis.brandContext,
            evidence_snippet: analysis.brandMatch.snippets[0] ?? analysis.brandContext ?? '',
          });
        }

        for (const comp of analysis.competitorMatches) {
          if (comp.mentioned && comp.matchedAlias) {
            topCompetitorCounts.set(
              comp.entityName,
              (topCompetitorCounts.get(comp.entityName) ?? 0) + 1
            );
            mentionRows.push({
              organization_id: params.organizationId,
              website_id: params.websiteId,
              response_id: responseId,
              run_id: params.runId,
              prompt_id: prompt.id,
              provider: dbProvider,
              entity_name: comp.entityName,
              entity_type: 'competitor',
              mention_type: 'competitor',
              answer_position: comp.answerPosition,
              sentiment_confidence: comp.sentimentConfidence,
              matched_alias: comp.matchedAlias,
              mention_count: comp.mentionCount,
              sentiment: comp.sentiment,
              positioning_summary: comp.snippets[0] ?? null,
              evidence_snippet: comp.snippets[0] ?? '',
            });
          }
        }

        if (mentionRows.length > 0) {
          await params.supabase.from('ai_brand_mentions').insert(mentionRows);
        }

        // Persist strictly classified citation provenance
        if (analysis.citations.length > 0) {
          const cleanOwn = stripWww(params.brandDomain);
          const mentionedComps = analysis.competitorMatches
            .filter((c) => c.mentioned)
            .map((c) => c.entityName);

          const citationRows = analysis.citations.map((cit) => ({
            organization_id: params.organizationId,
            website_id: params.websiteId,
            response_id: responseId,
            run_id: params.runId,
            prompt_id: prompt.id,
            provider: dbProvider,
            source_url: cit.sourceUrl,
            normalized_url: cit.normalizedUrl,
            domain: cit.domain,
            cited_page_path: cit.citedPagePath,
            is_user_site: cit.isUserSite,
            title: cit.title,
            provenance_type: cit.provenanceType,
            source_type: cit.sourceType,
            citation_count: 1,
            cited_for_brand: cit.domain === cleanOwn || cit.domain.endsWith(`.${cleanOwn}`),
            cited_competitors: mentionedComps.filter(
              (comp) => cit.domain === stripWww(comp) || cit.domain.endsWith(`.${stripWww(comp)}`)
            ),
            first_seen_at: nowIso,
            last_seen_at: nowIso,
          }));

          await params.supabase
            .from('ai_citation_sources')
            .upsert(citationRows, {
              onConflict: 'response_id,normalized_url,provenance_type',
              ignoreDuplicates: true,
            });
        }

        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          feature: 'visibility_sampling',
          provider: activeProviderId,
          modelId: result.modelId,
          promptTokens: result.usage.promptTokens,
          completionTokens: result.usage.completionTokens,
          totalTokens: result.usage.totalTokens,
          estimatedCostUsd: result.usage.estimatedCostUsd,
          latencyMs: result.usage.latencyMs,
          status: 'success',
          quotaMetric: 'ai_prompts',
          quotaUnits: 1,
        });

        completedPrompts += 1;
        completedStatuses.push({
          analysis_status: 'completed',
          brand_mentioned: analysis.brandMentioned,
        });
      } catch (err) {
        failedPrompts += 1;
        const errCode = err instanceof AiProviderError ? err.code : 'UPSTREAM_ERROR';
        const errMsg = err instanceof Error ? err.message : 'Prompt sampling failed';

        await params.supabase.from('ai_visibility_responses').insert({
          organization_id: params.organizationId,
          website_id: params.websiteId,
          run_id: params.runId,
          prompt_id: prompt.id,
          prompt_text: prompt.prompt_text,
          topic: prompt.topic || 'General',
          country: promptCountry,
          language: promptLanguage,
          provider: dbProvider,
          model_id: requestedModel,
          grounding_used: false,
          raw_response: '',
          analysis_status: 'failed',
          brand_mentioned: false,
          sentiment: 'Absent',
          score_eligible: false,
          error_message: errMsg,
          methodology_version: VISIBILITY_METHODOLOGY_VERSION,
        });

        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          feature: 'visibility_sampling',
          provider: activeProviderId,
          modelId: requestedModel,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          latencyMs: 0,
          status: errCode === 'TIMEOUT' ? 'timeout' : errCode === 'RATE_LIMITED' ? 'rate_limited' : 'error',
          errorCode: errCode,
        });

        serverLog('warn', 'visibility.prompt_failed', {
          runId: params.runId,
          promptId: prompt.id,
          provider: activeProviderId,
          code: errCode,
        });
      }

      await params.supabase
        .from('ai_visibility_runs')
        .update({
          completed_prompts: completedPrompts,
          failed_prompts: failedPrompts,
        })
        .eq('id', params.runId);
    }
  }

  // Failed requests MUST NOT count as zero-mention results in brandMentionRate or score
  const brandMentionRate = computeBrandMentionRate(completedStatuses);
  const runFailedCompletely = completedPrompts === 0 && failedPrompts > 0;
  const finalStatus: 'completed' | 'failed' = runFailedCompletely ? 'failed' : 'completed';
  const sortedComps = Array.from(topCompetitorCounts.entries()).sort((a, b) => b[1] - a[1]);
  const topCompetitorDomain = sortedComps[0]?.[0] ?? null;

  const siteCitationRate =
    completedPrompts > 0 ? Number(((citedUserSiteCount / completedPrompts) * 100).toFixed(1)) : 0;
  const sampleSizeStatus =
    completedPrompts >= MIN_SAMPLE_OBSERVATIONS ? 'sufficient' : 'insufficient_data';
  const visibilityScore =
    sampleSizeStatus === 'sufficient'
      ? Math.round(brandMentionRate * 0.45 + siteCitationRate * 0.3 + 25)
      : null;

  await params.supabase
    .from('ai_visibility_runs')
    .update({
      status: finalStatus,
      completed_prompts: completedPrompts,
      failed_prompts: failedPrompts,
      brand_mention_rate: brandMentionRate,
      visibility_score: visibilityScore,
      sample_size_status: sampleSizeStatus,
      mention_status:
        brandMentionRate >= 50 ? 'Cited #1' : brandMentionRate > 0 ? 'Mentioned' : 'Not Cited',
      sentiment: brandMentionRate > 0 ? 'Positive' : 'Absent',
      top_competitor_domain: topCompetitorDomain,
      response_excerpt: `Sampled ${completedPrompts}/${totalExecutions} prompt observation(s) across ${targetProviders.join(', ')} (${failedPrompts} failed). Brand mention rate: ${brandMentionRate}%.`,
      completed_at: new Date().toISOString(),
      error_message: runFailedCompletely
        ? `All ${failedPrompts} provider call(s) failed. Verify configured server API keys and provider availability.`
        : null,
    })
    .eq('id', params.runId);

  if (params.backgroundJobId) {
    await params.supabase
      .from('background_jobs')
      .update({
        status: finalStatus,
        last_error: runFailedCompletely ? 'All prompt samples failed.' : null,
      })
      .eq('id', params.backgroundJobId);
  }

  return {
    runId: params.runId,
    status: finalStatus,
    completedPrompts,
    failedPrompts,
    brandMentionRate,
  };
}
