import { listAcademicTerms, listAnnouncements } from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { AdminAnnouncementsManager } from '../../../components/admin/admin-announcements-manager';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { ADMIN_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function AdminAnnouncementsPage() {
  const actor = await requireActorRole(['main_admin']);
  const supabase = await createSupabaseServerClient();

  const [terms, announcements] = await Promise.all([
    listAcademicTerms(supabase),
    listAnnouncements(supabase),
  ]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Main Admin
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Global Announcements</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={ADMIN_NAV_ITEMS} currentPath="/admin/announcements" />

      <AdminAnnouncementsManager
        actorId={actor.userId}
        terms={terms.ok ? terms.data : []}
        initialAnnouncements={announcements.ok ? announcements.data : []}
      />
    </main>
  );
}
