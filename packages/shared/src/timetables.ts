import { z } from 'zod';

export const timetableVersionStatusSchema = z.enum([
  'draft',
  'submitted_for_review',
  'approved',
  'changes_requested',
  'published',
  'archived',
]);
export type TimetableVersionStatus = z.infer<typeof timetableVersionStatusSchema>;

export const timetableRequestStatusSchema = z.enum([
  'requested',
  'in_progress',
  'submitted_for_review',
  'approved',
  'changes_requested',
  'cancelled',
]);
export type TimetableRequestStatus = z.infer<typeof timetableRequestStatusSchema>;

export const devicePlatformSchema = z.enum(['android', 'web']);
export type DevicePlatform = z.infer<typeof devicePlatformSchema>;

const timeHhMmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Expected HH:MM or HH:MM:SS');

export const createTimetableVersionSchema = z.object({
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
  version: z.number().int().positive(),
});
export type CreateTimetableVersionInput = z.infer<typeof createTimetableVersionSchema>;

export const createTimetableEntrySchema = z
  .object({
    timetable_version_id: z.string().uuid(),
    section_id: z.string().uuid(),
    academic_term_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    faculty_id: z.string().uuid().nullable().optional(),
    day_of_week: z.number().int().min(1).max(7),
    starts_at: timeHhMmSchema,
    ends_at: timeHhMmSchema,
    room: z.string().trim().max(64).nullable().optional(),
  })
  .refine((data) => data.starts_at < data.ends_at, {
    message: 'starts_at must be before ends_at',
    path: ['ends_at'],
  });
export type CreateTimetableEntryInput = z.infer<typeof createTimetableEntrySchema>;

export const createTimetableFileSchema = z.object({
  timetable_version_id: z.string().uuid(),
  file_path: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((p) => !/(^|\/)\.\.(\/|$)/.test(p), 'Path traversal is not allowed'),
  file_type: z.string().trim().min(1).max(120),
});
export type CreateTimetableFileInput = z.infer<typeof createTimetableFileSchema>;

export const createTimetableRequestSchema = z.object({
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
  assigned_faculty_id: z.string().uuid(),
  instructions: z.string().trim().max(5000).nullable().optional(),
  due_at: z.string().datetime().nullable().optional(),
});
export type CreateTimetableRequestInput = z.infer<typeof createTimetableRequestSchema>;

export const createPersonalTimetableEntrySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    day_of_week: z.number().int().min(1).max(7),
    starts_at: timeHhMmSchema,
    ends_at: timeHhMmSchema,
    reminder_minutes: z.number().int().min(0).max(1440).nullable().optional(),
    timezone: z.string().trim().min(1).max(64).default('Asia/Kolkata'),
  })
  .refine((data) => data.starts_at < data.ends_at, {
    message: 'starts_at must be before ends_at',
    path: ['ends_at'],
  });
export type CreatePersonalTimetableEntryInput = z.infer<typeof createPersonalTimetableEntrySchema>;

export const registerDeviceTokenSchema = z.object({
  platform: devicePlatformSchema,
  push_token: z.string().trim().min(1).max(512),
});
export type RegisterDeviceTokenInput = z.infer<typeof registerDeviceTokenSchema>;

export const updateNotificationPreferencesSchema = z.object({
  push_enabled: z.boolean().optional(),
  email_enabled: z.boolean().optional(),
  muted_types: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
});
export type UpdateNotificationPreferencesInput = z.infer<typeof updateNotificationPreferencesSchema>;
