import Link from 'next/link';
import {
  getStudentActiveEnrollment,
  listSubjectOfferings,
  listSubjects,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../components/auth/sign-out-button';
import { STUDENT_NAV_ITEMS, WorkspaceNav } from '../../components/layout/workspace-nav';
import { requireActorRole } from '../../lib/server/auth';
import { createSupabaseServerClient } from '../../lib/supabase/server';

export default async function StudentWorkspacePage() {
  const actor = await requireActorRole(['student', 'cr_admin']);
  const crAdminRole = actor.roles.find((r) => r.role === 'cr_admin');
  const supabase = await createSupabaseServerClient();

  const enrollmentRes = await getStudentActiveEnrollment(supabase, actor.userId);
  const enrollment = enrollmentRes.ok ? enrollmentRes.data : null;

  const [offeringsRes, subjectsRes] = enrollment
    ? await Promise.all([
        listSubjectOfferings(supabase, {
          section_id: enrollment.section_id,
          academic_term_id: enrollment.academic_term_id,
        }),
        listSubjects(supabase),
      ])
    : [{ ok: true as const, data: [] }, { ok: true as const, data: [] }];

  const offerings = offeringsRes.ok ? offeringsRes.data : [];
  const subjectsMap = new Map((subjectsRes.ok ? subjectsRes.data : []).map((s) => [s.id, s]));

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Student Workspace
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">
              {actor.displayName ?? actor.email ?? 'Student'}
            </h1>
            {crAdminRole ? (
              <span className="rounded-full border border-amber-700/70 bg-amber-950/60 px-2.5 py-0.5 text-xs font-medium text-amber-200">
                CR Admin
              </span>
            ) : null}
          </div>
          <p className="text-xs text-neutral-400">
            {enrollment
              ? `${enrollment.section_name} · ${enrollment.academic_term_name} · Roll ${enrollment.roll_number}`
              : `Roles: ${actor.roles.map((r) => r.role).join(', ')}`}
          </p>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={STUDENT_NAV_ITEMS} currentPath="/student" />

      {crAdminRole ? (
        <section className="rounded-lg border border-amber-800/60 bg-amber-950/25 p-5">
          <h2 className="text-base font-semibold text-amber-200">Class Representative Controls</h2>
          <p className="mt-1 text-sm text-neutral-300">
            Assigned Section Scope:{' '}
            <code className="rounded bg-neutral-900 px-1.5 py-0.5 text-xs text-neutral-200">
              {crAdminRole.scopeSectionId ?? 'unscoped'}
            </code>
          </p>
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Enrolled Subjects ({offerings.length})</h2>
          <Link href="/student/subjects" className="text-xs text-neutral-300 underline underline-offset-4">
            Open Subjects & Materials
          </Link>
        </div>
        {offerings.length === 0 ? (
          <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-5 text-sm text-neutral-400">
            No subject offerings are currently enrolled for your active section.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {offerings.map((o) => {
              const sub = subjectsMap.get(o.subject_id);
              return (
                <Link
                  key={o.id}
                  href="/student/subjects"
                  className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-5 transition hover:border-neutral-600"
                >
                  <p className="text-xs font-medium text-neutral-400">{sub?.code ?? 'Subject'}</p>
                  <h3 className="mt-1 text-base font-semibold text-neutral-100">{sub?.name ?? o.subject_id}</h3>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
