import {
  listAcademicTerms,
  listDepartments,
  listFacultyProfiles,
  listFacultySubjectAssignments,
  listSections,
  listSubjectOfferings,
  listSubjects,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { AcademicsManager } from '../../../components/admin/academics-manager';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { ADMIN_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function AdminAcademicsPage() {
  await requireActorRole(['main_admin']);
  const supabase = await createSupabaseServerClient();

  const [terms, depts, sections, subjects, offerings, faculty, assignments] = await Promise.all([
    listAcademicTerms(supabase),
    listDepartments(supabase),
    listSections(supabase),
    listSubjects(supabase),
    listSubjectOfferings(supabase),
    listFacultyProfiles(supabase),
    listFacultySubjectAssignments(supabase),
  ]);

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Main Admin
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Academic Setup</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={ADMIN_NAV_ITEMS} currentPath="/admin/academics" />

      <AcademicsManager
        initialTerms={terms.ok ? terms.data : []}
        initialDepartments={depts.ok ? depts.data : []}
        initialSections={sections.ok ? sections.data : []}
        initialSubjects={subjects.ok ? subjects.data : []}
        initialOfferings={offerings.ok ? offerings.data : []}
        initialFaculty={faculty.ok ? faculty.data : []}
        initialAssignments={assignments.ok ? assignments.data : []}
      />
    </main>
  );
}
