import Link from 'next/link';
import {
  listAcademicTerms,
  listFacultySubjectAssignments,
  listSections,
  listSubjects,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../components/auth/sign-out-button';
import { FACULTY_NAV_ITEMS, WorkspaceNav } from '../../components/layout/workspace-nav';
import { requireActorRole } from '../../lib/server/auth';
import { createSupabaseServerClient } from '../../lib/supabase/server';

export default async function FacultyWorkspacePage() {
  const actor = await requireActorRole(['faculty']);
  const supabase = await createSupabaseServerClient();

  const [assignmentsRes, subjectsRes, sectionsRes, termsRes] = await Promise.all([
    listFacultySubjectAssignments(supabase),
    listSubjects(supabase),
    listSections(supabase),
    listAcademicTerms(supabase),
  ]);

  const assignments = assignmentsRes.ok ? assignmentsRes.data : [];
  const subjects = new Map((subjectsRes.ok ? subjectsRes.data : []).map((s) => [s.id, s]));
  const sections = new Map((sectionsRes.ok ? sectionsRes.data : []).map((s) => [s.id, s]));
  const terms = new Map((termsRes.ok ? termsRes.data : []).map((t) => [t.id, t]));

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Faculty Workspace
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {actor.displayName ?? actor.email ?? 'Faculty'}
          </h1>
          <p className="text-xs text-neutral-400">
            Status: {actor.status} · Roles: {actor.roles.map((r) => r.role).join(', ')}
          </p>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={FACULTY_NAV_ITEMS} currentPath="/faculty" />

      {assignments.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-6 text-sm text-neutral-400">
          No active subject-section assignments found for your account yet.
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assignments.map((a) => {
            const sub = subjects.get(a.subject_id);
            const sec = sections.get(a.section_id);
            const term = terms.get(a.academic_term_id);
            return (
              <Link
                key={a.id}
                href={`/faculty/subjects/${a.subject_id}`}
                className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-5 transition hover:border-neutral-600"
              >
                <p className="text-xs font-medium text-neutral-400">{sub?.code ?? 'Subject'}</p>
                <h2 className="mt-1 text-base font-semibold text-neutral-100">{sub?.name ?? a.subject_id}</h2>
                <p className="mt-2 text-xs text-neutral-300">
                  {sec?.name ?? 'Section'} · {term?.name ?? 'Term'}
                </p>
              </Link>
            );
          })}
        </section>
      )}
    </main>
  );
}
