import { NextRequest, NextResponse } from 'next/server';
import { knowledgeExtractSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { extractAndPersistKnowledgeGraph } from '@/src/server/knowledge/knowledgeExtractor';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = knowledgeExtractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid knowledge extraction payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, organization, website } = access.ctx;
  if (parsed.data.useAiEnrichment) {
    const rate = checkAndConsumeOrgAiRateLimit(organization.id);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'AI rate limit reached. Retry shortly.' }, { status: 429 });
    }
  }

  try {
    const result = await extractAndPersistKnowledgeGraph({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      userId: user.id,
      useAiEnrichment: parsed.data.useAiEnrichment,
      providerId: parsed.data.provider,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
