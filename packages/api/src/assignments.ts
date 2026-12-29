import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assignmentSectionTargetSchema,
  createAssignmentQuestionSchema,
  createAssignmentSchema,
  createSubmissionSchema,
  upsertQuestionKeySchema,
  upsertSubmissionAnswerGradeSchema,
  upsertSubmissionAnswerSchema,
  upsertSubmissionGradeSchema,
  type AssignmentSectionTargetInput,
  type AssignmentStatus,
  type CreateAssignmentInput,
  type CreateAssignmentQuestionInput,
  type CreateSubmissionInput,
  type SubmissionStatus,
  type UpsertQuestionKeyInput,
  type UpsertSubmissionAnswerGradeInput,
  type UpsertSubmissionAnswerInput,
  type UpsertSubmissionGradeInput,
} from '@classhub/shared';
import { fail, mapPostgrestError, ok, type ApiResult } from './errors.ts';

export interface AssignmentRecord {
  id: string;
  subject_id: string;
  academic_term_id: string;
  created_by: string;
  title: string;
  instructions: string | null;
  attachment_path: string | null;
  status: AssignmentStatus;
  published_at: string | null;
}

export interface SubmissionRecord {
  id: string;
  assignment_id: string;
  student_id: string;
  section_id: string;
  status: SubmissionStatus;
  submitted_at: string | null;
  attempt_number: number;
}

export async function listAssignments(
  client: SupabaseClient,
  filters?: { subject_id?: string; status?: AssignmentStatus }
): Promise<ApiResult<AssignmentRecord[]>> {
  let query = client
    .from('assignments')
    .select('id, subject_id, academic_term_id, created_by, title, instructions, attachment_path, status, published_at')
    .order('created_at', { ascending: false });

  if (filters?.subject_id) query = query.eq('subject_id', filters.subject_id);
  if (filters?.status) query = query.eq('status', filters.status);

  const { data, error } = await query;
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as AssignmentRecord[]);
}

export async function createAssignment(
  client: SupabaseClient,
  input: CreateAssignmentInput & { created_by: string }
): Promise<ApiResult<AssignmentRecord>> {
  const parsed = createAssignmentSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid assignment input.');

  const { data, error } = await client
    .from('assignments')
    .insert({ ...parsed.data, created_by: input.created_by })
    .select('id, subject_id, academic_term_id, created_by, title, instructions, attachment_path, status, published_at')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as AssignmentRecord);
}

export async function addAssignmentSectionTarget(
  client: SupabaseClient,
  input: AssignmentSectionTargetInput
): Promise<ApiResult<{ assignment_id: string; section_id: string }>> {
  const parsed = assignmentSectionTargetSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid target input.');

  const { data, error } = await client
    .from('assignment_section_targets')
    .insert(parsed.data)
    .select('assignment_id, section_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { assignment_id: string; section_id: string });
}

export async function createAssignmentQuestion(
  client: SupabaseClient,
  input: CreateAssignmentQuestionInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = createAssignmentQuestionSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid question input.');

  const { data, error } = await client.from('assignment_questions').insert(parsed.data).select('id').single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function upsertQuestionKey(
  client: SupabaseClient,
  input: UpsertQuestionKeyInput
): Promise<ApiResult<{ question_id: string }>> {
  const parsed = upsertQuestionKeySchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid question key input.');

  const { data, error } = await client
    .from('assignment_question_keys')
    .upsert(parsed.data, { onConflict: 'question_id' })
    .select('question_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { question_id: string });
}

export async function listQuestionKeys(
  client: SupabaseClient,
  questionIds: string[]
): Promise<ApiResult<Array<{ question_id: string; answer_key: unknown; grading_rubric: string | null }>>> {
  if (questionIds.length === 0) return ok([]);
  const { data, error } = await client
    .from('assignment_question_keys')
    .select('question_id, answer_key, grading_rubric')
    .in('question_id', questionIds);
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as Array<{ question_id: string; answer_key: unknown; grading_rubric: string | null }>);
}

export async function createSubmissionDraft(
  client: SupabaseClient,
  input: CreateSubmissionInput & { student_id: string }
): Promise<ApiResult<SubmissionRecord>> {
  const parsed = createSubmissionSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid submission input.');

  const { data, error } = await client
    .from('submissions')
    .insert({ ...parsed.data, student_id: input.student_id })
    .select('id, assignment_id, student_id, section_id, status, submitted_at, attempt_number')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as SubmissionRecord);
}

export async function upsertSubmissionAnswer(
  client: SupabaseClient,
  input: UpsertSubmissionAnswerInput
): Promise<ApiResult<{ id: string }>> {
  const parsed = upsertSubmissionAnswerSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid answer input.');

  const { data, error } = await client
    .from('submission_answers')
    .upsert(parsed.data, { onConflict: 'submission_id,question_id' })
    .select('id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { id: string });
}

export async function upsertSubmissionGrade(
  client: SupabaseClient,
  input: UpsertSubmissionGradeInput
): Promise<ApiResult<{ submission_id: string }>> {
  const parsed = upsertSubmissionGradeSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid grade input.');

  const { data, error } = await client
    .from('submission_grades')
    .upsert(parsed.data, { onConflict: 'submission_id' })
    .select('submission_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { submission_id: string });
}

export async function upsertSubmissionAnswerGrade(
  client: SupabaseClient,
  input: UpsertSubmissionAnswerGradeInput
): Promise<ApiResult<{ submission_answer_id: string }>> {
  const parsed = upsertSubmissionAnswerGradeSchema.safeParse(input);
  if (!parsed.success) return fail('validation_error', parsed.error.issues[0]?.message ?? 'Invalid answer grade input.');

  const { data, error } = await client
    .from('submission_answer_grades')
    .upsert(parsed.data, { onConflict: 'submission_answer_id' })
    .select('submission_answer_id')
    .single();
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok(data as { submission_answer_id: string });
}

export async function listSubmissionEvents(
  client: SupabaseClient,
  submissionId: string
): Promise<ApiResult<Array<{ id: string; event_type: string; actor_type: string; created_at: string }>>> {
  const { data, error } = await client
    .from('submission_events')
    .select('id, event_type, actor_type, created_at')
    .eq('submission_id', submissionId)
    .order('created_at', { ascending: false });
  if (error) {
    const mapped = mapPostgrestError(error);
    return fail(mapped.code, mapped.message);
  }
  return ok((data ?? []) as Array<{ id: string; event_type: string; actor_type: string; created_at: string }>);
}
