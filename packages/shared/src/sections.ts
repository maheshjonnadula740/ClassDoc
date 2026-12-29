import { z } from 'zod';
import type { SectionSlug } from '@classhub/types';

export const ALLOWED_SECTION_SLUGS = ['a', 'b', 'c'] as const satisfies readonly SectionSlug[];

export const sectionSlugSchema = z.enum(ALLOWED_SECTION_SLUGS);
