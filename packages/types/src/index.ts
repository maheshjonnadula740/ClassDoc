export type UserRole = 'main_admin' | 'cr_admin' | 'faculty' | 'student';

export type SectionSlug = 'a' | 'b' | 'c';

export interface SectionSummary {
  id: string;
  name: string;
  slug: SectionSlug;
}
