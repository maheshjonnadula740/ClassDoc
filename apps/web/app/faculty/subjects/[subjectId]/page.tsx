import Link from 'next/link';
import {
  listFacultySubjectAssignments,
  listMaterials,
  listModules,
  listSections,
  listSubjectOfferings,
  listSubjects,
  listSyllabusVersions,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../../../components/auth/sign-out-button';
import { CourseWorkspace } from '../../../../components/faculty/course-workspace';
import { FACULTY_NAV_ITEMS, WorkspaceNav } from '../../../../components/layout/workspace-nav';
import { requireActorRole } from '../../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../../lib/supabase/server';

interface FacultySubjectPageProps {
  params: Promise<{ subjectId: string }>;
}

export default async function FacultySubjectPage({ params }: FacultySubjectPageProps) {
  const actor = await requireActorRole(['faculty']);
  const { subjectId } = await params;
  const supabase = await createSupabaseServerClient();

  const [assignmentsRes, subjectsRes, sectionsRes, offeringsRes, modulesRes, materialsRes] = await Promise.all([
    listFacultySubjectAssignments(supabase),
    listSubjects(supabase),
    listSections(supabase),
    listSubjectOfferings(supabase, { subject_id: subjectId }),
    listModules(supabase, subjectId),
    listMaterials(supabase, { subject_id: subjectId }),
  ]);

  const subject = (subjectsRes.ok ? subjectsRes.data : []).find((s) => s.id === subjectId);
  const sectionsMap = new Map((sectionsRes.ok ? sectionsRes.data : []).map((s) => [s.id, s]));
  const subjectAssignments = (assignmentsRes.ok ? assignmentsRes.data : []).filter(
    (a) => a.subject_id === subjectId
  );

  const offerings = (offeringsRes.ok ? offeringsRes.data : []).filter((o) =>
    subjectAssignments.some((a) => a.section_id === o.section_id && a.academic_term_id === o.academic_term_id)
  );

  const syllabiArrays = await Promise.all(offerings.map((o) => listSyllabusVersions(supabase, o.id)));
  const syllabi = syllabiArrays.flatMap((res) => (res.ok ? res.data : []));

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Course Workspace
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {subject ? `${subject.code} — ${subject.name}` : 'Subject'}
          </h1>
          <Link href="/faculty" className="text-xs text-neutral-400 underline underline-offset-4">
            Back to My Courses
          </Link>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={FACULTY_NAV_ITEMS} currentPath="/faculty" />

      <CourseWorkspace
        actorId={actor.userId}
        subjectId={subjectId}
        offerings={offerings}
        assignedSections={subjectAssignments.map((assignment) => ({
          assignment,
          section: sectionsMap.get(assignment.section_id),
        }))}
        initialSyllabi={syllabi}
        initialModules={modulesRes.ok ? modulesRes.data : []}
        initialMaterials={materialsRes.ok ? materialsRes.data : []}
      />
    </main>
  );
}
