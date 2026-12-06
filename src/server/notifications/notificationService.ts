import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '@/src/lib/env';
import type {
  NotificationCategory,
  NotificationPreferencesRecord,
  NotificationRecord,
} from '@/src/types/rankpilot';

export const ALL_NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  'seo_alert',
  'ai_visibility_change',
  'citation_change',
  'crawl_failure',
  'gsc_anomaly',
  'quota_warning',
  'billing_event',
  'payment_failure',
  'integration_failure',
  'autopilot_approval',
  'autopilot_execution',
  'rollback_event',
  'scheduled_report',
];

export const DEFAULT_NOTIFICATION_CATEGORIES: Record<NotificationCategory, boolean> = {
  seo_alert: true,
  ai_visibility_change: true,
  citation_change: true,
  crawl_failure: true,
  gsc_anomaly: true,
  quota_warning: true,
  billing_event: true,
  payment_failure: true,
  integration_failure: true,
  autopilot_approval: true,
  autopilot_execution: true,
  rollback_event: true,
  scheduled_report: true,
};

export async function sendTransactionalEmail(
  params: {
    supabase: SupabaseClient;
    organizationId?: string | null;
    to: string;
    subject: string;
    category: string;
    textBody: string;
  },
  fetchFn: typeof fetch = fetch
): Promise<{ status: 'sent' | 'skipped_unconfigured' | 'failed'; messageId?: string; error?: string }> {
  const env = getServerEnv();
  const provider = env.EMAIL_PROVIDER;
  const apiKey = env.EMAIL_PROVIDER_API_KEY;
  const from = env.EMAIL_FROM_ADDRESS || 'notifications@citevy.ai';

  if (provider === 'none' || !apiKey) {
    await params.supabase.from('email_delivery_logs').insert({
      organization_id: params.organizationId ?? null,
      recipient_email: params.to,
      subject: params.subject,
      category: params.category,
      provider: 'none',
      status: 'skipped_unconfigured',
      error_message: 'EMAIL_PROVIDER / EMAIL_PROVIDER_API_KEY is not configured on the server.',
    });
    return { status: 'skipped_unconfigured' };
  }

  try {
    let providerMessageId = '';
    if (provider === 'resend') {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          text: params.textBody,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Resend returned ${res.status}: ${txt.slice(0, 160)}`);
      }
      const data = (await res.json()) as { id?: string };
      providerMessageId = data.id ?? '';
    } else if (provider === 'postmark') {
      const res = await fetchFn('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          'X-Postmark-Server-Token': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          From: from,
          To: params.to,
          Subject: params.subject,
          TextBody: params.textBody,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Postmark returned ${res.status}: ${txt.slice(0, 160)}`);
      }
      const data = (await res.json()) as { MessageID?: string };
      providerMessageId = data.MessageID ?? '';
    } else {
      throw new Error(`Unsupported EMAIL_PROVIDER "${provider}".`);
    }

    await params.supabase.from('email_delivery_logs').insert({
      organization_id: params.organizationId ?? null,
      recipient_email: params.to,
      subject: params.subject,
      category: params.category,
      provider,
      status: 'sent',
      provider_message_id: providerMessageId || null,
    });
    return { status: 'sent', messageId: providerMessageId };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Email send error';
    await params.supabase.from('email_delivery_logs').insert({
      organization_id: params.organizationId ?? null,
      recipient_email: params.to,
      subject: params.subject,
      category: params.category,
      provider,
      status: 'failed',
      error_message: errMsg,
    });
    return { status: 'failed', error: errMsg };
  }
}

export async function loadNotificationsAndPreferences(params: {
  supabase: SupabaseClient;
  organizationId: string;
  userId: string;
}): Promise<{
  notifications: NotificationRecord[];
  preferences: NotificationPreferencesRecord;
  emailConfigured: boolean;
}> {
  const env = getServerEnv();
  const [{ data: notifRows }, { data: prefRow }] = await Promise.all([
    params.supabase
      .from('notifications')
      .select('id, organization_id, category, severity, title, subtitle, target_section, read_at, email_status, created_at')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false })
      .limit(50),
    params.supabase
      .from('notification_preferences')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('user_id', params.userId)
      .maybeSingle(),
  ]);

  const rawCats = ((prefRow?.categories_json ?? {}) as Record<string, boolean>) || {};
  const mergedCats = { ...DEFAULT_NOTIFICATION_CATEGORIES };
  for (const cat of ALL_NOTIFICATION_CATEGORIES) {
    if (typeof rawCats[cat] === 'boolean') mergedCats[cat] = rawCats[cat];
  }

  const notifications: NotificationRecord[] = (notifRows ?? []).map((row) => {
    const rawSeverity = String(row.severity ?? 'info');
    const severity: NotificationRecord['severity'] =
      rawSeverity === 'error' || rawSeverity === 'critical'
        ? 'critical'
        : rawSeverity === 'warning'
        ? 'warning'
        : 'info';
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      website_id: null,
      category: String(row.category ?? 'seo_alert') as NotificationRecord['category'],
      severity,
      title: String(row.title ?? ''),
      body: String(row.subtitle ?? ''),
      action_url: row.target_section ? String(row.target_section) : null,
      is_read: Boolean(row.read_at),
      email_status: row.email_status ? String(row.email_status) : null,
      created_at: String(row.created_at ?? ''),
    };
  });

  return {
    notifications,
    preferences: {
      in_app_enabled: prefRow?.in_app_enabled ?? true,
      email_enabled: prefRow?.email_enabled ?? false,
      digest_frequency: ((prefRow?.digest_frequency as string) ?? 'weekly') as NotificationPreferencesRecord['digest_frequency'],
      whatsapp_enabled: prefRow?.whatsapp_enabled ?? false,
      categories_json: mergedCats,
    },
    emailConfigured: Boolean(env.EMAIL_PROVIDER !== 'none' && env.EMAIL_PROVIDER_API_KEY),
  };
}
