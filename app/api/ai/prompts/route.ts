import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createPromptGroupSchema,
  createTrackedPromptSchema,
  updateTrackedPromptSchema,
} from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';

const websiteQuerySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId query parameter is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = websiteQuerySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase } = access.ctx;
  const [{ data: prompts, error: pErr }, { data: groups, error: gErr }] = await Promise.all([
    supabase
      .from('tracked_prompts')
      .select('id, prompt_text, topic, intent, country, language, target_brand, group_id, competitors_json, is_active, created_at')
      .eq('website_id', parsed.data.websiteId)
      .order('created_at', { ascending: false }),
    supabase
      .from('ai_prompt_groups')
      .select('id, name, description, color, created_at')
      .eq('website_id', parsed.data.websiteId)
      .order('name', { ascending: true }),
  ]);

  if (pErr || gErr) {
    return NextResponse.json({ error: 'Failed to load tracked prompts.' }, { status: 500 });
  }

  return NextResponse.json({ prompts: prompts ?? [], groups: groups ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const kind = typeof body === 'object' && body !== null && 'kind' in body ? (body as { kind?: unknown }).kind : 'prompt';

  if (kind === 'group') {
    const parsedGroup = createPromptGroupSchema.safeParse(body);
    if (!parsedGroup.success) {
      return NextResponse.json(
        { error: parsedGroup.error.issues[0]?.message ?? 'Invalid prompt group payload.' },
        { status: 400 }
      );
    }

    const access = await requireWebsiteAccess({
      websiteId: parsedGroup.data.websiteId,
      allowedRoles: ['owner', 'admin', 'editor'],
    });
    if (!access.ok) return access.response;

    const { supabase, organization, website } = access.ctx;
    const { data, error } = await supabase
      .from('ai_prompt_groups')
      .insert({
        organization_id: organization.id,
        website_id: website.id,
        name: parsedGroup.data.name,
        description: parsedGroup.data.description,
        color: parsedGroup.data.color,
      })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ group: data }, { status: 201 });
  }

  const parsed = createTrackedPromptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid prompt payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website } = access.ctx;

  const { data: prompt, error } = await supabase
    .from('tracked_prompts')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      prompt_text: parsed.data.promptText,
      topic: parsed.data.topic,
      intent: parsed.data.intent,
      country: parsed.data.country,
      language: parsed.data.language,
      target_brand: parsed.data.targetBrand || website.business_name,
      group_id: parsed.data.groupId ?? null,
      competitors_json: parsed.data.competitors,
      is_active: true,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ prompt }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateTrackedPromptSchema.extend({ websiteId: z.string().uuid() }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid prompt update payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;
  const updateFields: Record<string, unknown> = {};
  if (parsed.data.isActive !== undefined) updateFields.is_active = parsed.data.isActive;
  if (parsed.data.topic !== undefined) updateFields.topic = parsed.data.topic;
  if (parsed.data.groupId !== undefined) updateFields.group_id = parsed.data.groupId;

  const { data, error } = await supabase
    .from('tracked_prompts')
    .update(updateFields)
    .eq('id', parsed.data.promptId)
    .eq('website_id', website.id)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: 'Tracked prompt not found or update failed.' }, { status: 404 });
  }

  return NextResponse.json({ prompt: data }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const promptId = request.nextUrl.searchParams.get('promptId') ?? '';
  const parsed = z
    .object({ websiteId: z.string().uuid(), promptId: z.string().uuid() })
    .safeParse({ websiteId, promptId });

  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid websiteId and promptId are required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;
  const { error } = await supabase
    .from('tracked_prompts')
    .delete()
    .eq('id', parsed.data.promptId)
    .eq('website_id', website.id);

  if (error) {
    return NextResponse.json({ error: 'Failed to delete prompt.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
