import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createPersonalTimetableEntrySchema,
  createTimetableEntrySchema,
  createTimetableFileSchema,
  createTimetableRequestSchema,
  createTimetableVersionSchema,
  type CreatePersonalTimetableEntryInput,
  type CreateTimetableEntryInput,
  type CreateTimetableFileInput,
  type CreateTimetableRequestInput,
  type CreateTimetableVersionInput,
  type TimetableRequestStatus,
  type TimetableVersionStatus,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface TimetableVersionRecord {
  id: string;
  section_id: string;
  academic_term_id: string;
  version: number;
  status: TimetableVersionStatus;
  published_at: string | null;
}

export async function listTimetableVersions(
  client: SupabaseClient,
  filters?: { section_id?: string; status?: TimetableVersionStatus }
): Promise<ApiResult<TimetableVersionRecord[]>> {
  let query = client
    .from('timetable_versions')
    .select('id, section_id, academic_term_id, version, status, published_at')
    .order('version', { ascending: false });

  if (filters?.section_id) query = query.eq('section_id', filters.section_id);
  if (filters?.status) query = query.eq('status', filters.status);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as TimetableVersionRecord[]);
}

export async function createTimetableVersion(
  client: SupabaseClient,
  input: CreateTimetableVersionInput & { created_by: string }
): Promise<ApiResult<TimetableVersionRecord>> {
  const parsed = createTimetableVersionSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid version input.');

  const { data, error } = await client
    .from('timetable_versions')
    .insert({ ...parsed.data, created_by: input.created_by })
    .select('id, section_id, academic_term_id, version, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as TimetableVersionRecord);
}

export async function createTimetableEntry(
  client: SupabaseClient,
  input: CreateTimetableEntryInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = createTimetableEntrySchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid entry input.');

  const { data, error } = await client.from('timetable_entries').insert(parsed.data).select('id').single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function createTimetableFile(
  client: SupabaseClient,
  input: CreateTimetableFileInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = createTimetableFileSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid file input.');

  const { data, error } = await client.from('timetable_files').insert(parsed.data).select('id').single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function createTimetableRequest(
  client: SupabaseClient,
  input: CreateTimetableRequestInput & { requested_by: string }
): Promise<ApiResult<{ id: string; status: TimetableRequestStatus }>> {
  const parsed = createTimetableRequestSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid request input.');

  const { data, error } = await client
    .from('timetable_requests')
    .insert({ ...parsed.data, requested_by: input.requested_by })
    .select('id, status')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string; status: TimetableRequestStatus });
}

export async function listPersonalTimetableEntries(
  client: SupabaseClient
): Promise<ApiResult<Array<{ id: string; title: string; day_of_week: number; starts_at: string; ends_at: string }>>> {
  const { data, error } = await client
    .from('personal_timetable_entries')
    .select('id, title, day_of_week, starts_at, ends_at')
    .order('day_of_week', { ascending: true })
    .order('starts_at', { ascending: true });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as Array<{ id: string; title: string; day_of_week: number; starts_at: string; ends_at: string }>);
}

export async function createPersonalTimetableEntry(
  client: SupabaseClient,
  input: CreatePersonalTimetableEntryInput & { student_id: string }
): Promise<ApiResult<{ id: string }>> {
  const parsed = createPersonalTimetableEntrySchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid personal entry.');

  const { data, error } = await client
    .from('personal_timetable_entries')
    .insert({ ...parsed.data, student_id: input.student_id })
    .select('id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}
