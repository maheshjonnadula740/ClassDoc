import {
  getStudentActiveEnrollment,
  listMaterials,
  listModules,
  listSubjectOfferings,
  listSubjects,
  listSyllabusVersions,
} from '@classhub/api';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { STUDENT_NAV_ITEMS, WorkspaceNav } from '../../../components/layout/workspace-nav';
import { MaterialDownloadButton } from '../../../components/student/material-download-button';
import { requireActorRole } from '../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../lib/supabase/server';

export default async function StudentSubjectsPage() {
  const actor = await requireActorRole(['student', 'cr_admin']);
  const supabase = await createSupabaseServerClient();

  const enrollmentRes = await getStudentActiveEnrollment(supabase, actor.userId);
  const enrollment = enrollmentRes.ok ? enrollmentRes.data : null;

  const [offeringsRes, subjectsRes, materialsRes] = enrollment
    ? await Promise.all([
        listSubjectOfferings(supabase, {
          section_id: enrollment.section_id,
          academic_term_id: enrollment.academic_term_id,
        }),
        listSubjects(supabase),
        listMaterials(supabase, { status: 'published' }),
      ])
    : [{ ok: true as const, data: [] }, { ok: true as const, data: [] }, { ok: true as const, data: [] }];

  const offerings = offeringsRes.ok ? offeringsRes.data : [];
  const subjectsMap = new Map((subjectsRes.ok ? subjectsRes.data : []).map((s) => [s.id, s]));
  const materials = materialsRes.ok ? materialsRes.data : [];

  const subjectDetails = await Promise.all(
    offerings.map(async (offering) => {
      const [sylRes, modRes] = await Promise.all([
        listSyllabusVersions(supabase, offering.id),
        listModules(supabase, offering.subject_id),
      ]);
      const publishedSyllabus = (sylRes.ok ? sylRes.data : []).find((s) => s.status === 'published') ?? null;
      return {
        offering,
        subject: subjectsMap.get(offering.subject_id),
        publishedSyllabus,
        modules: modRes.ok ? modRes.data : [],
        materials: materials.filter((m) => m.subject_id === offering.subject_id),
      };
    })
  );

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">
            {APP_NAME} · Subjects & Materials
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Published Curriculum</h1>
        </div>
        <SignOutButton />
      </header>

      <WorkspaceNav items={STUDENT_NAV_ITEMS} currentPath="/student/subjects" />

      {subjectDetails.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-6 text-sm text-neutral-400">
          No published curriculum items found for your active section.
        </div>
      ) : (
        <div className="space-y-6">
          {subjectDetails.map(({ offering, subject, publishedSyllabus, modules, materials: subjectMats }) => (
            <section key={offering.id} className="space-y-4 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-3">
                <div>
                  <p className="text-xs text-neutral-400">{subject?.code ?? 'Subject'}</p>
                  <h2 className="text-lg font-semibold text-neutral-100">{subject?.name ?? offering.subject_id}</h2>
                </div>
                {publishedSyllabus ? (
                  <span className="rounded bg-emerald-950/60 px-2.5 py-1 text-xs text-emerald-200">
                    Syllabus v{publishedSyllabus.version}
                  </span>
                ) : (
                  <span className="text-xs text-neutral-500">No published syllabus</span>
                )}
              </div>

              {modules.length > 0 ? (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Modules</h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {modules.map((m) => (
                      <li key={m.id} className="rounded border border-neutral-800 bg-neutral-950/60 px-3 py-2 text-xs text-neutral-200">
                        Module {m.module_number}: {m.title}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Materials ({subjectMats.length})
                </h3>
                {subjectMats.length === 0 ? (
                  <p className="text-xs text-neutral-500">No materials published yet.</p>
                ) : (
                  <div className="space-y-2">
                    {subjectMats.map((mat) => (
                      <div key={mat.id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-neutral-800 bg-neutral-950/60 px-3 py-2 text-xs">
                        <span className="font-medium text-neutral-100">{mat.title}</span>
                        {mat.file_path ? <MaterialDownloadButton filePath={mat.file_path} /> : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
