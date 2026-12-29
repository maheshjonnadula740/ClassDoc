import type { SupabaseClient } from '@supabase/supabase-js';
import {
  announcementTargetSchema,
  createAnnouncementSchema,
  type AnnouncementTargetInput,
  type CreateAnnouncementInput,
  type PublishStatus,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface AnnouncementRecord {
  id: string;
  academic_term_id: string;
  created_by: string;
  title: string;
  body: string;
  is_global: boolean;
  status: PublishStatus;
  published_at: string | null;
}

export async function listAnnouncements(
  client: SupabaseClient,
  filters?: { academic_term_id?: string; status?: PublishStatus }
): Promise<ApiResult<AnnouncementRecord[]>> {
  let query = client
    .from('announcements')
    .select('id, academic_term_id, created_by, title, body, is_global, status, published_at')
    .order('created_at', { ascending: false });

  if (filters?.academic_term_id) query = query.eq('academic_term_id', filters.academic_term_id);
  if (filters?.status) query = query.eq('status', filters.status);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as AnnouncementRecord[]);
}

export async function createAnnouncement(
  client: SupabaseClient,
  input: CreateAnnouncementInput & { created_by: string }
): Promise<ApiResult<AnnouncementRecord>> {
  const parsed = createAnnouncementSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid announcement input.');

  const { data, error } = await client
    .from('announcements')
    .insert({ ...parsed.data, created_by: input.created_by })
    .select('id, academic_term_id, created_by, title, body, is_global, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as AnnouncementRecord);
}

export async function updateAnnouncementStatus(
  client: SupabaseClient,
  announcementId: string,
  status: PublishStatus
): Promise<ApiResult<AnnouncementRecord>> {
  const patch =
    status === 'published'
      ? { status, published_at: new Date().toISOString() }
      : { status };
  const { data, error } = await client
    .from('announcements')
    .update(patch)
    .eq('id', announcementId)
    .select('id, academic_term_id, created_by, title, body, is_global, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as AnnouncementRecord);
}

export async function addAnnouncementSectionTarget(
  client: SupabaseClient,
  input: AnnouncementTargetInput
): Promise<ApiResult<AnnouncementTargetInput>> {
  const parsed = announcementTargetSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid target input.');

  const { data, error } = await client
    .from('announcement_section_targets')
    .insert(parsed.data)
    .select('announcement_id, section_id, academic_term_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as AnnouncementTargetInput);
}
