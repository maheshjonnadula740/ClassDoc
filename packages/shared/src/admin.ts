import { z } from 'zod';
import { sectionSlugSchema } from './sections.ts';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date');

export const createAcademicTermSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    starts_on: isoDateSchema,
    ends_on: isoDateSchema,
    is_active: z.boolean().default(false),
  })
  .refine((d) => d.starts_on < d.ends_on, {
    message: 'ends_on must be after starts_on',
    path: ['ends_on'],
  });
export type CreateAcademicTermInput = z.infer<typeof createAcademicTermSchema>;

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(32),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const createSectionSchema = z.object({
  department_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  slug: sectionSlugSchema,
  is_active: z.boolean().default(true),
});
export type CreateSectionInput = z.infer<typeof createSectionSchema>;

export const assignFacultySubjectSchema = z.object({
  faculty_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  section_id: z.string().uuid(),
  academic_term_id: z.string().uuid(),
});
export type AssignFacultySubjectInput = z.infer<typeof assignFacultySubjectSchema>;

export const upsertSectionBrandingSchema = z.object({
  section_id: z.string().uuid(),
  accent_color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Expected hex color like #2563EB')
    .nullable()
    .optional(),
  welcome_message: z.string().trim().max(500).nullable().optional(),
  banner_path: z.string().trim().min(1).max(500).nullable().optional(),
  logo_path: z.string().trim().min(1).max(500).nullable().optional(),
});
export type UpsertSectionBrandingInput = z.infer<typeof upsertSectionBrandingSchema>;
