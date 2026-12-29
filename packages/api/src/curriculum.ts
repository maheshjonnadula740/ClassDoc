import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createMaterialSchema,
  createModuleSchema,
  createSubjectOfferingSchema,
  createSubjectSchema,
  createSyllabusVersionSchema,
  materialTargetSchema,
  type CreateMaterialInput,
  type CreateModuleInput,
  type CreateSubjectInput,
  type CreateSubjectOfferingInput,
  type CreateSyllabusVersionInput,
  type MaterialTargetInput,
  type PublishStatus,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface SubjectRecord {
  id: string;
  department_id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface MaterialRecord {
  id: string;
  subject_id: string;
  academic_term_id: string;
  module_id: string | null;
  uploaded_by: string;
  title: string;
  description: string | null;
  file_path: string | null;
  version: number;
  status: PublishStatus;
  published_at: string | null;
}

export async function listSubjects(client: SupabaseClient): Promise<ApiResult<SubjectRecord[]>> {
  const { data, error } = await client
    .from('subjects')
    .select('id, department_id, code, name, description')
    .order('code', { ascending: true });
  if (error) return fail(mapPostgrestError(error).code, mapPostgrestError(error).message);
  return ok((data ?? []) as SubjectRecord[]);
}

export async function createSubject(
  client: SupabaseClient,
  input: CreateSubjectInput
): Promise<ApiResult<SubjectRecord>> {
  const parsed = createSubjectSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid subject input.');

  const { data, error } = await client
    .from('subjects')
    .insert(parsed.data)
    .select('id, department_id, code, name, description')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as SubjectRecord);
}

export async function createSubjectOffering(
  client: SupabaseClient,
  input: CreateSubjectOfferingInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = createSubjectOfferingSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid offering input.');

  const { data, error } = await client.from('subject_offerings').insert(parsed.data).select('id').single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function assignFacultyToSubject(
  client: SupabaseClient,
  input: { faculty_id: string; subject_id: string; section_id: string; academic_term_id: string }
): Promise<ApiResult<{ id: string }>> {
  const { data, error } = await client
    .from('faculty_subject_assignments')
    .insert(input)
    .select('id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function createSyllabusVersion(
  client: SupabaseClient,
  input: CreateSyllabusVersionInput & { created_by: string }
): Promise<ApiResult<{ id: string }>> {
  const parsed = createSyllabusVersionSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid syllabus input.');

  const { data, error } = await client
    .from('syllabus_versions')
    .insert({ ...parsed.data, created_by: input.created_by })
    .select('id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function createModule(
  client: SupabaseClient,
  input: CreateModuleInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = createModuleSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid module input.');

  const { data, error } = await client.from('modules').insert(parsed.data).select('id').single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function listMaterials(
  client: SupabaseClient,
  filters?: { subject_id?: string; status?: PublishStatus }
): Promise<ApiResult<MaterialRecord[]>> {
  let query = client
    .from('materials')
    .select('id, subject_id, academic_term_id, module_id, uploaded_by, title, description, file_path, version, status, published_at')
    .order('created_at', { ascending: false });

  if (filters?.subject_id) query = query.eq('subject_id', filters.subject_id);
  if (filters?.status) query = query.eq('status', filters.status);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as MaterialRecord[]);
}

export async function createMaterial(
  client: SupabaseClient,
  input: CreateMaterialInput & { uploaded_by: string }
): Promise<ApiResult<MaterialRecord>> {
  const parsed = createMaterialSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid material input.');

  const { data, error } = await client
    .from('materials')
    .insert({ ...parsed.data, uploaded_by: input.uploaded_by })
    .select('id, subject_id, academic_term_id, module_id, uploaded_by, title, description, file_path, version, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as MaterialRecord);
}

export interface SubjectOfferingRecord {
  id: string;
  subject_id: string;
  section_id: string;
  academic_term_id: string;
}

export interface SyllabusVersionRecord {
  id: string;
  subject_offering_id: string;
  version: number;
  file_path: string | null;
  status: PublishStatus;
}

export interface ModuleRecord {
  id: string;
  subject_id: string;
  syllabus_version_id: string | null;
  module_number: number;
  title: string;
  description: string | null;
}

export async function listSubjectOfferings(
  client: SupabaseClient,
  filters?: { section_id?: string; academic_term_id?: string; subject_id?: string }
): Promise<ApiResult<SubjectOfferingRecord[]>> {
  let query = client
    .from('subject_offerings')
    .select('id, subject_id, section_id, academic_term_id')
    .order('created_at', { ascending: false });
  if (filters?.section_id) query = query.eq('section_id', filters.section_id);
  if (filters?.academic_term_id) query = query.eq('academic_term_id', filters.academic_term_id);
  if (filters?.subject_id) query = query.eq('subject_id', filters.subject_id);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as SubjectOfferingRecord[]);
}

export async function listSyllabusVersions(
  client: SupabaseClient,
  subjectOfferingId?: string
): Promise<ApiResult<SyllabusVersionRecord[]>> {
  let query = client
    .from('syllabus_versions')
    .select('id, subject_offering_id, version, file_path, status')
    .order('version', { ascending: false });
  if (subjectOfferingId) query = query.eq('subject_offering_id', subjectOfferingId);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as SyllabusVersionRecord[]);
}

export async function updateSyllabusVersionStatus(
  client: SupabaseClient,
  id: string,
  status: PublishStatus
): Promise<ApiResult<{ id: string; status: PublishStatus }>> {
  const { data, error } = await client
    .from('syllabus_versions')
    .update({ status })
    .eq('id', id)
    .select('id, status')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string; status: PublishStatus });
}

export async function listModules(
  client: SupabaseClient,
  subjectId: string
): Promise<ApiResult<ModuleRecord[]>> {
  const { data, error } = await client
    .from('modules')
    .select('id, subject_id, syllabus_version_id, module_number, title, description')
    .eq('subject_id', subjectId)
    .order('module_number', { ascending: true });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as ModuleRecord[]);
}

export async function updateMaterialStatus(
  client: SupabaseClient,
  materialId: string,
  status: PublishStatus
): Promise<ApiResult<MaterialRecord>> {
  const patch =
    status === 'published'
      ? { status, published_at: new Date().toISOString() }
      : { status };
  const { data, error } = await client
    .from('materials')
    .update(patch)
    .eq('id', materialId)
    .select('id, subject_id, academic_term_id, module_id, uploaded_by, title, description, file_path, version, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as MaterialRecord);
}

export async function addMaterialSectionTarget(
  client: SupabaseClient,
  input: MaterialTargetInput
): Promise<ApiResult<MaterialTargetInput>> {
  const parsed = materialTargetSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid target input.');

  const { data, error } = await client
    .from('material_section_targets')
    .insert(parsed.data)
    .select('material_id, subject_id, section_id, academic_term_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as MaterialTargetInput);
}
