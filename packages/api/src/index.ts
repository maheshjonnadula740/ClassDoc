import { APP_NAME, sectionSlugSchema } from '@classhub/shared';
import type { SectionSlug } from '@classhub/types';

export function isValidSectionSlug(slug: string): slug is SectionSlug {
  return sectionSlugSchema.safeParse(slug).success;
}

export function getApiClientInfo(): { appName: string; status: 'ready' } {
  return {
    appName: APP_NAME,
    status: 'ready',
  };
}

export * from './errors.ts';
export * from './admin.ts';
export * from './curriculum.ts';
export * from './announcements.ts';
export * from './assignments.ts';
export * from './timetables.ts';
export * from './notifications.ts';
export * from './storage.ts';
