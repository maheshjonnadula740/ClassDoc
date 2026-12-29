import { z } from 'zod';

export const verificationMethodSchema = z.enum(['email_otp', 'registration_code']);
export type VerificationMethod = z.infer<typeof verificationMethodSchema>;

export const claimRollSchema = z
  .object({
    roll_number: z.string().trim().min(1).max(64),
    academic_term_id: z.string().uuid(),
    display_name: z.string().trim().min(1).max(120),
    verification_method: verificationMethodSchema,
    registration_code: z.string().trim().min(1).max(128).optional(),
    email: z.string().trim().email().max(320).optional(),
    password: z.string().min(12).max(128).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.verification_method === 'registration_code') {
      if (!data.registration_code) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['registration_code'],
          message: 'registration_code is required for registration_code verification',
        });
      }
      if (!data.email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'email is required for registration_code verification',
        });
      }
      if (!data.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'password is required for registration_code verification',
        });
      }
    }
  });

export type ClaimRollInput = z.infer<typeof claimRollSchema>;

export const provisionFacultySchema = z.object({
  email: z.string().trim().email().max(320),
  display_name: z.string().trim().min(1).max(120),
  employee_code: z.string().trim().min(1).max(64),
  invite_ttl_hours: z.number().int().min(1).max(720).default(72),
  initial_status: z.enum(['pending', 'active']).default('pending'),
});

export type ProvisionFacultyInput = z.infer<typeof provisionFacultySchema>;

export const assignCrSchema = z.object({
  target_user_id: z.string().uuid(),
  section_id: z.string().uuid(),
});

export type AssignCrInput = z.infer<typeof assignCrSchema>;
