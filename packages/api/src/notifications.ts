import type { SupabaseClient } from '@supabase/supabase-js';
import {
  registerDeviceTokenSchema,
  updateNotificationPreferencesSchema,
  type RegisterDeviceTokenInput,
  type UpdateNotificationPreferencesInput,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface NotificationRecord {
  id: string;
  type: string;
  title: string;
  body: string;
  deep_link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreferencesRecord {
  user_id: string;
  push_enabled: boolean;
  email_enabled: boolean;
  muted_types: string[];
}

export async function listNotifications(
  client: SupabaseClient,
  limit = 50
): Promise<ApiResult<NotificationRecord[]>> {
  const { data, error } = await client
    .from('notifications')
    .select('id, type, title, body, deep_link, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as NotificationRecord[]);
}

export async function markNotificationRead(
  client: SupabaseClient,
  notificationId: string
): Promise<ApiResult<{ id: string }>> {
  const { data, error } = await client
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .select('id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function getNotificationPreferences(
  client: SupabaseClient
): Promise<ApiResult<NotificationPreferencesRecord | null>> {
  const { data, error } = await client
    .from('user_notification_preferences')
    .select('user_id, push_enabled, email_enabled, muted_types')
    .maybeSingle();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data as NotificationPreferencesRecord | null) ?? null);
}

export async function upsertNotificationPreferences(
  client: SupabaseClient,
  userId: string,
  input: UpdateNotificationPreferencesInput
): Promise<ApiResult<NotificationPreferencesRecord>> {
  const parsed = updateNotificationPreferencesSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid preferences.');

  const { data, error } = await client
    .from('user_notification_preferences')
    .upsert({ user_id: userId, ...parsed.data }, { onConflict: 'user_id' })
    .select('user_id, push_enabled, email_enabled, muted_types')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as NotificationPreferencesRecord);
}

export async function registerDeviceToken(
  client: SupabaseClient,
  input: RegisterDeviceTokenInput
): Promise<ApiResult<string>> {
  const parsed = registerDeviceTokenSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid device token.');

  const { data, error } = await client.rpc('register_device_token', {
    p_platform: parsed.data.platform,
    p_push_token: parsed.data.push_token,
  });
  if (error || !data) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as string);
}
