import { NextRequest, NextResponse } from 'next/server';
import { promptSuggestionsSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { generateWebsitePromptSuggestions } from '@/src/server/geo/promptSuggestionService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = promptSuggestionsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid prompt suggestions payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website } = access.ctx;

  const { data: siteMeta } = await supabase
    .from('websites')
    .select('region_label')
    .eq('id', website.id)
    .maybeSingle();

  try {
    const result = await generateWebsitePromptSuggestions({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      businessName: website.business_name,
      domain: website.domain,
      industry: website.industry || 'General',
      regionLabel: String(siteMeta?.region_label ?? 'Global'),
      useAi: parsed.data.useAi,
      providerId: parsed.data.provider,
      filterType: parsed.data.filterType,
    });

    return NextResponse.json(
      {
        suggestions: result.suggestions,
        usedAi: result.usedAi,
        providerId: result.providerId,
        note: 'Prompt suggestions are planning ideas derived from website pages, keywords, and competitors — not executed AI observations.',
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed generating prompt suggestions.' },
      { status: 500 }
    );
  }
}
