import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assignFacultySubjectSchema,
  createAcademicTermSchema,
  createDepartmentSchema,
  createSectionSchema,
  upsertSectionBrandingSchema,
  type AssignFacultySubjectInput,
  type CreateAcademicTermInput,
  type CreateDepartmentInput,
  type CreateSectionInput,
  type UpsertSectionBrandingInput,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface AcademicTermRecord {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  is_active: boolean;
}

export interface DepartmentRecord {
  id: string;
  name: string;
  code: string;
}

export interface SectionRecord {
  id: string;
  department_id: string;
  academic_term_id: string;
  name: string;
  slug: string;
  is_active: boolean;
}

export interface FacultyProfileOption {
  id: string;
  profile_id: string;
  employee_code: string;
  status: string;
  display_name?: string;
}

export interface FacultyAssignmentRecord {
  id: string;
  faculty_id: string;
  subject_id: string;
  section_id: string;
  academic_term_id: string;
}

export interface SectionBrandingRecord {
  section_id: string;
  accent_color: string | null;
  welcome_message: string | null;
  banner_path: string | null;
  logo_path: string | null;
}

export interface StudentActiveEnrollment {
  student_id: string;
  roll_number: string;
  section_id: string;
  section_name: string;
  section_slug: string;
  academic_term_id: string;
  academic_term_name: string;
}

export async function listAcademicTerms(client: SupabaseClient): Promise<ApiResult<AcademicTermRecord[]>> {
  const { data, error } = await client
    .from('academic_terms')
    .select('id, name, starts_on, ends_on, is_active')
    .order('starts_on', { ascending: false });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as AcademicTermRecord[]);
}

export async function createAcademicTerm(
  client: SupabaseClient,
  input: CreateAcademicTermInput
): Promise<ApiResult<AcademicTermRecord>> {
  const parsed = createAcademicTermSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid term input.');

  const { data, error } = await client
    .from('academic_terms')
    .insert(parsed.data)
    .select('id, name, starts_on, ends_on, is_active')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as AcademicTermRecord);
}

export async function listDepartments(client: SupabaseClient): Promise<ApiResult<DepartmentRecord[]>> {
  const { data, error } = await client
    .from('departments')
    .select('id, name, code')
    .order('code', { ascending: true });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as DepartmentRecord[]);
}

export async function createDepartment(
  client: SupabaseClient,
  input: CreateDepartmentInput
): Promise<ApiResult<DepartmentRecord>> {
  const parsed = createDepartmentSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid department input.');

  const { data, error } = await client
    .from('departments')
    .insert(parsed.data)
    .select('id, name, code')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as DepartmentRecord);
}

export async function listSections(client: SupabaseClient): Promise<ApiResult<SectionRecord[]>> {
  const { data, error } = await client
    .from('sections')
    .select('id, department_id, academic_term_id, name, slug, is_active')
    .order('name', { ascending: true });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as SectionRecord[]);
}

export async function createSection(
  client: SupabaseClient,
  input: CreateSectionInput
): Promise<ApiResult<SectionRecord>> {
  const parsed = createSectionSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid section input.');

  const { data, error } = await client
    .from('sections')
    .insert(parsed.data)
    .select('id, department_id, academic_term_id, name, slug, is_active')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as SectionRecord);
}

export async function listFacultyProfiles(client: SupabaseClient): Promise<ApiResult<FacultyProfileOption[]>> {
  const { data, error } = await client
    .from('faculty_profiles')
    .select('id, profile_id, employee_code, status')
    .order('employee_code', { ascending: true });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as FacultyProfileOption[]);
}

export async function listFacultySubjectAssignments(
  client: SupabaseClient
): Promise<ApiResult<FacultyAssignmentRecord[]>> {
  const { data, error } = await client
    .from('faculty_subject_assignments')
    .select('id, faculty_id, subject_id, section_id, academic_term_id')
    .order('created_at', { ascending: false });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as FacultyAssignmentRecord[]);
}

export async function createFacultySubjectAssignment(
  client: SupabaseClient,
  input: AssignFacultySubjectInput
): Promise<ApiResult<FacultyAssignmentRecord>> {
  const parsed = assignFacultySubjectSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid assignment input.');

  const { data, error } = await client
    .from('faculty_subject_assignments')
    .insert(parsed.data)
    .select('id, faculty_id, subject_id, section_id, academic_term_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as FacultyAssignmentRecord);
}

export async function listSectionBranding(client: SupabaseClient): Promise<ApiResult<SectionBrandingRecord[]>> {
  const { data, error } = await client
    .from('section_branding')
    .select('section_id, accent_color, welcome_message, banner_path, logo_path');
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as SectionBrandingRecord[]);
}

export async function upsertSectionBranding(
  client: SupabaseClient,
  input: UpsertSectionBrandingInput
): Promise<ApiResult<SectionBrandingRecord>> {
  const parsed = upsertSectionBrandingSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid branding input.');

  const { data, error } = await client
    .from('section_branding')
    .upsert(parsed.data, { onConflict: 'section_id' })
    .select('section_id, accent_color, welcome_message, banner_path, logo_path')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as SectionBrandingRecord);
}

export async function getStudentActiveEnrollment(
  client: SupabaseClient,
  userId: string
): Promise<ApiResult<StudentActiveEnrollment | null>> {
  const { data: student, error: stuErr } = await client
    .from('students')
    .select('id, roll_number')
    .eq('profile_id', userId)
    .maybeSingle();

  if (stuErr) {
    const mapped = mapPostgrestError(stuErr);
    return fail(mapped.code, mapped.message);
  }
  if (!student) return ok(null);

  const { data: enrollment, error: enrErr } = await client
    .from('student_section_enrollments')
    .select('section_id, academic_term_id')
    .eq('student_id', student.id)
    .eq('status', 'active')
    .maybeSingle();

  if (enrErr) {
    const mapped = mapPostgrestError(enrErr);
    return fail(mapped.code, mapped.message);
  }
  if (!enrollment) return ok(null);

  const [{ data: sec }, { data: term }] = await Promise.all([
    client.from('sections').select('name, slug').eq('id', enrollment.section_id).maybeSingle(),
    client.from('academic_terms').select('name').eq('id', enrollment.academic_term_id).maybeSingle(),
  ]);

  return ok({
    student_id: student.id as string,
    roll_number: student.roll_number as string,
    section_id: enrollment.section_id as string,
    section_name: (sec?.name as string) ?? 'Section',
    section_slug: (sec?.slug as string) ?? '',
    academic_term_id: enrollment.academic_term_id as string,
    academic_term_name: (term?.name as string) ?? 'Active Term',
  });
}
