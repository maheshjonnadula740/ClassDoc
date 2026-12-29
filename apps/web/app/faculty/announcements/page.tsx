import {
  listAnnouncements,
  listFacultySubjectAssignments,
  listSections,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { FacultyAnnouncementsManager } from '../../../components/faculty/faculty-announcements-manager';
import { FACULTY_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function FacultyAnnouncementsPage() {
  const actor = await requireActorRole(['faculty']);
  const supabase = await createSupabaseServerClient();

  const [assignmentsRes, sectionsRes, announcementsRes] = await Promise.all([
    listFacultySubjectAssignments(supabase),
    listSections(supabase),
    listAnnouncements(supabase),
  ]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Faculty Announcements
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Section Announcements</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={FACULTY_NAV_ITEMS} currentPath="/faculty/announcements" />

      <FacultyAnnouncementsManager
        actorId={actor.userId}
        assignments={assignmentsRes.ok ? assignmentsRes.data : []}
        sections={sectionsRes.ok ? sectionsRes.data : []}
        initialAnnouncements={announcementsRes.ok ? announcementsRes.data : []}
      />
    </main>
  );
}
