import { z } from 'zod';

export const assignmentStatusSchema = z.enum(['draft', 'published', 'closed', 'evaluated', 'archived']);
export type AssignmentStatus = z.infer<typeof assignmentStatusSchema>;

export const submissionStatusSchema = z.enum([
  'draft',
  'submitted',
  'late',
  'returned_for_revision',
  'resubmitted',
  'evaluated',
]);
export type SubmissionStatus = z.infer<typeof submissionStatusSchema>;

export const questionTypeSchema = z.enum(['mcq', 'short_answer', 'long_answer', 'file_upload']);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const marksReleasePolicySchema = z.enum(['immediate', 'after_evaluation', 'manual_release']);
export type MarksReleasePolicy = z.infer<typeof marksReleasePolicySchema>;

export const createAssignmentSchema = z.object({
  subject_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().max(10000).nullable().optional(),
  attachment_path: z.string().trim().min(1).max(500).nullable().optional(),
  status: assignmentStatusSchema.default('draft'),
});
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;

export const assignmentSectionTargetSchema = z
  .object({
    assignment_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    section_id: z.string().uuid(),
    academic_term_id: z.string().uuid(),
    opens_at: z.string().datetime().nullable().optional(),
    due_at: z.string().datetime().nullable().optional(),
    late_until: z.string().datetime().nullable().optional(),
    allow_late: z.boolean().default(false),
    allow_resubmission: z.boolean().default(false),
    max_attempts: z.number().int().min(1).default(1),
    marks_release_policy: marksReleasePolicySchema.default('after_evaluation'),
  })
  .superRefine((data, ctx) => {
    if (data.opens_at && data.due_at && new Date(data.opens_at) > new Date(data.due_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['due_at'],
        message: 'due_at must be greater than or equal to opens_at',
      });
    }
    if (data.due_at && data.late_until && new Date(data.late_until) < new Date(data.due_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['late_until'],
        message: 'late_until must be greater than or equal to due_at',
      });
    }
  });
export type AssignmentSectionTargetInput = z.infer<typeof assignmentSectionTargetSchema>;

export const createAssignmentQuestionSchema = z.object({
  assignment_id: z.string().uuid(),
  question_type: questionTypeSchema,
  prompt: z.string().trim().min(1).max(5000),
  marks: z.number().min(0).max(10000).default(0),
  sort_order: z.number().int().min(1).default(1),
  options_json: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type CreateAssignmentQuestionInput = z.infer<typeof createAssignmentQuestionSchema>;

export const upsertQuestionKeySchema = z.object({
  question_id: z.string().uuid(),
  answer_key: z.record(z.string(), z.unknown()).nullable().optional(),
  grading_rubric: z.string().trim().max(5000).nullable().optional(),
});
export type UpsertQuestionKeyInput = z.infer<typeof upsertQuestionKeySchema>;

export const createSubmissionSchema = z.object({
  assignment_id: z.string().uuid(),
  section_id: z.string().uuid(),
});
export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;

export const upsertSubmissionAnswerSchema = z.object({
  submission_id: z.string().uuid(),
  assignment_id: z.string().uuid(),
  question_id: z.string().uuid(),
  text_answer: z.string().max(50000).nullable().optional(),
  file_path: z.string().trim().min(1).max(500).nullable().optional(),
});
export type UpsertSubmissionAnswerInput = z.infer<typeof upsertSubmissionAnswerSchema>;

export const upsertSubmissionGradeSchema = z.object({
  submission_id: z.string().uuid(),
  total_marks: z.number().min(0).nullable().optional(),
  feedback: z.string().max(10000).nullable().optional(),
});
export type UpsertSubmissionGradeInput = z.infer<typeof upsertSubmissionGradeSchema>;

export const upsertSubmissionAnswerGradeSchema = z.object({
  submission_answer_id: z.string().uuid(),
  awarded_marks: z.number().min(0).nullable().optional(),
  feedback: z.string().max(5000).nullable().optional(),
});
export type UpsertSubmissionAnswerGradeInput = z.infer<typeof upsertSubmissionAnswerGradeSchema>;
