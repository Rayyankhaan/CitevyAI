import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { contentFormatEnum } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { createManualContentDraft, listContentDrafts } from '@/src/server/content/contentService';

const createManualDraftSchema = z.object({
  websiteId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  topic: z.string().trim().min(2).max(250),
  format: contentFormatEnum.optional().default('SEO Article'),
  targetUrl: z.string().trim().min(1).max(300).optional().default('/'),
  targetKeyword: z.string().trim().max(160).optional(),
  searchIntent: z
    .enum(['Informational', 'Commercial', 'Transactional', 'Local', 'Navigational'])
    .optional()
    .default('Informational'),
  body: z.string().min(1).max(50000),
  briefId: z.string().uuid().nullable().optional(),
  campaignId: z.string().uuid().nullable().optional(),
  metadataJson: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(request: NextRequest) {
  const parsed = z
    .object({ websiteId: z.string().uuid('Valid websiteId is required.') })
    .safeParse({ websiteId: request.nextUrl.searchParams.get('websiteId') ?? '' });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  try {
    const drafts = await listContentDrafts(access.ctx.supabase, parsed.data.websiteId);
    return NextResponse.json({ drafts }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content drafts.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createManualDraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid manual draft payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const draft = await createManualContentDraft({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      userId: access.ctx.user.id,
      title: d.title,
      topic: d.topic,
      format: d.format,
      targetUrl: d.targetUrl,
      targetKeyword: d.targetKeyword,
      searchIntent: d.searchIntent,
      body: d.body,
      briefId: d.briefId,
      campaignId: d.campaignId,
      metadataJson: d.metadataJson,
    });
    return NextResponse.json({ draft }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed creating content draft.' },
      { status: 500 }
    );
  }
}
