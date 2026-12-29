import { z } from 'zod';

export const publishStatusSchema = z.enum(['draft', 'published', 'archived']);
export type PublishStatus = z.infer<typeof publishStatusSchema>;

export const createSubjectSchema = z.object({
  department_id: z.string().uuid(),
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
});
export type CreateSubjectInput = z.infer<typeof createSubjectSchema>;

export const createSubjectOfferingSchema = z.object({
  subject_id: z.string().uuid(),
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
});
export type CreateSubjectOfferingInput = z.infer<typeof createSubjectOfferingSchema>;

export const createSyllabusVersionSchema = z.object({
  subject_offering_id: z.string().uuid(),
  version: z.number().int().positive(),
  file_path: z.string().trim().min(1).max(500).nullable().optional(),
  status: publishStatusSchema.default('draft'),
});
export type CreateSyllabusVersionInput = z.infer<typeof createSyllabusVersionSchema>;

export const createModuleSchema = z.object({
  subject_id: z.string().uuid(),
  syllabus_version_id: z.string().uuid().nullable().optional(),
  module_number: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
});
export type CreateModuleInput = z.infer<typeof createModuleSchema>;

export const createMaterialSchema = z.object({
  subject_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
  module_id: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  file_path: z.string().trim().min(1).max(500).nullable().optional(),
  version: z.number().int().positive().default(1),
  status: publishStatusSchema.default('draft'),
});
export type CreateMaterialInput = z.infer<typeof createMaterialSchema>;

export const materialTargetSchema = z.object({
  material_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
});
export type MaterialTargetInput = z.infer<typeof materialTargetSchema>;

export const createAnnouncementSchema = z.object({
  academic_term_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
  is_global: z.boolean().default(false),
  status: publishStatusSchema.default('draft'),
});
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;

export const announcementTargetSchema = z.object({
  announcement_id: z.string().uuid(),
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
});
export type AnnouncementTargetInput = z.infer<typeof announcementTargetSchema>;
