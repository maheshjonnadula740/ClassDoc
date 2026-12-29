import { listAnnouncements } from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { STUDENT_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function StudentAnnouncementsPage() {
  await requireActorRole(['student', 'cr_admin']);
  const supabase = await createSupabaseServerClient();

  const res = await listAnnouncements(supabase, { status: 'published' });
  const announcements = res.ok ? res.data : [];

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Student Announcements
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={STUDENT_NAV_ITEMS} currentPath="/student/announcements" />

      {announcements.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-6 text-sm text-neutral-400">
          No published announcements yet.
        </div>
      ) : (
        <div className="space-y-3">
          {announcements.map((a) => (
            <article key={a.id} className="space-y-1.5 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-neutral-100">{a.title}</h2>
                {a.is_global ? (
                  <span className="rounded bg-sky-950 px-2 py-0.5 text-xs text-sky-200">Global</span>
                ) : (
                  <span className="rounded bg-neutral-800 px-2 py-0.5 text-xs text-neutral-300">Section</span>
                )}
              </div>
              <p className="text-sm text-neutral-300">{a.body}</p>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
