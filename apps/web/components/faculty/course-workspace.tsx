'use client';

import { useState, type FormEvent } from 'react';
import {
  addMaterialSectionTarget,
  createMaterial,
  createModule,
  createSignedDownloadUrl,
  createSyllabusVersion,
  updateMaterialStatus,
  updateSyllabusVersionStatus,
  validateStorageFile,
  type FacultyAssignmentRecord,
  type MaterialRecord,
  type ModuleRecord,
  type SectionRecord,
  type SubjectOfferingRecord,
  type SyllabusVersionRecord,
} from '@classhub/api';
import type { PublishStatus } from '@classhub/shared';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

interface CourseWorkspaceProps {
  actorId: string;
  subjectId: string;
  offerings: SubjectOfferingRecord[];
  assignedSections: Array<{ assignment: FacultyAssignmentRecord; section: SectionRecord | undefined }>;
  initialSyllabi: SyllabusVersionRecord[];
  initialModules: ModuleRecord[];
  initialMaterials: MaterialRecord[];
}

export function CourseWorkspace({
  actorId,
  subjectId,
  offerings,
  assignedSections,
  initialSyllabi,
  initialModules,
  initialMaterials,
}: CourseWorkspaceProps) {
  const supabase = createSupabaseBrowserClient();
  const [syllabi, setSyllabi] = useState(initialSyllabi);
  const [modules, setModules] = useState(initialModules);
  const [materials, setMaterials] = useState(initialMaterials);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Syllabus form
  const [sylOfferingId, setSylOfferingId] = useState(offerings[0]?.id ?? '');
  const [sylVersion, setSylVersion] = useState(1);

  // Module form
  const [modNumber, setModNumber] = useState(initialModules.length + 1);
  const [modTitle, setModTitle] = useState('');

  // Material form
  const [matTitle, setMatTitle] = useState('');
  const [matModuleId, setMatModuleId] = useState('');
  const [matSectionId, setMatSectionId] = useState(assignedSections[0]?.assignment.section_id ?? '');
  const [matStatus, setMatStatus] = useState<PublishStatus>('published');
  const [matFile, setMatFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleCreateSyllabus(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createSyllabusVersion(supabase, {
      subject_offering_id: sylOfferingId,
      version: Number(sylVersion),
      status: 'draft',
      created_by: actorId,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setSyllabi([
      { id: res.data.id, subject_offering_id: sylOfferingId, version: Number(sylVersion), file_path: null, status: 'draft' },
      ...syllabi,
    ]);
    setFeedback({ ok: true, text: `Created syllabus v${sylVersion}.` });
  }

  async function handleSyllabusStatus(id: string, status: PublishStatus) {
    setFeedback(null);
    const res = await updateSyllabusVersionStatus(supabase, id, status);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setSyllabi(syllabi.map((s) => (s.id === id ? { ...s, status: res.data.status } : s)));
  }

  async function handleCreateModule(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createModule(supabase, {
      subject_id: subjectId,
      module_number: Number(modNumber),
      title: modTitle,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setModules([
      ...modules,
      { id: res.data.id, subject_id: subjectId, syllabus_version_id: null, module_number: Number(modNumber), title: modTitle, description: null },
    ]);
    setModNumber(Number(modNumber) + 1);
    setModTitle('');
    setFeedback({ ok: true, text: 'Created module.' });
  }

  async function handleCreateMaterial(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const targetAssignment = assignedSections.find((s) => s.assignment.section_id === matSectionId)?.assignment;
    if (!targetAssignment) {
      setFeedback({ ok: false, text: 'Select an assigned section.' });
      return;
    }

    setBusy(true);
    try {
      let uploadedPath: string | null = null;
      const tempMaterialId = crypto.randomUUID();

      if (matFile) {
        const check = validateStorageFile('learning-materials', matFile.type, matFile.size);
        if (!check.ok) {
          setFeedback({ ok: false, text: check.error.message });
          return;
        }
        const formData = new FormData();
        formData.append('subject_id', subjectId);
        formData.append('academic_term_id', targetAssignment.academic_term_id);
        formData.append('material_id', tempMaterialId);
        formData.append('file', matFile);
        const upRes = await fetch('/api/storage/material-upload', { method: 'POST', body: formData });
        const upJson = (await upRes.json().catch(() => ({}))) as { path?: string; error?: string };
        if (!upRes.ok || !upJson.path) {
          setFeedback({ ok: false, text: upJson.error ?? 'File upload failed.' });
          return;
        }
        uploadedPath = upJson.path;
      }

      const matRes = await createMaterial(supabase, {
        subject_id: subjectId,
        academic_term_id: targetAssignment.academic_term_id,
        module_id: matModuleId || null,
        uploaded_by: actorId,
        title: matTitle,
        file_path: uploadedPath,
        version: 1,
        status: matStatus,
      });

      if (!matRes.ok) {
        setFeedback({ ok: false, text: matRes.error.message });
        return;
      }

      const targetRes = await addMaterialSectionTarget(supabase, {
        material_id: matRes.data.id,
        subject_id: subjectId,
        section_id: targetAssignment.section_id,
        academic_term_id: targetAssignment.academic_term_id,
      });

      if (!targetRes.ok) {
        setFeedback({ ok: false, text: targetRes.error.message });
        return;
      }

      setMaterials([matRes.data, ...materials]);
      setMatTitle('');
      setMatFile(null);
      setFeedback({ ok: true, text: `Created material "${matRes.data.title}".` });
    } finally {
      setBusy(false);
    }
  }

  async function handleMaterialStatus(id: string, status: PublishStatus) {
    setFeedback(null);
    const res = await updateMaterialStatus(supabase, id, status);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setMaterials(materials.map((m) => (m.id === id ? res.data : m)));
  }

  async function handleDownload(filePath: string) {
    setFeedback(null);
    const res = await createSignedDownloadUrl(supabase, 'learning-materials', filePath, 120);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    window.open(res.data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="space-y-8">
      {feedback ? (
        <div
          role="status"
          className={`rounded-md border px-3 py-2 text-sm ${
            feedback.ok
              ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
              : 'border-red-800/70 bg-red-950/50 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
          <h2 className="text-base font-semibold">Syllabus Versions</h2>
          <form onSubmit={handleCreateSyllabus} className="flex gap-2">
            <select
              value={sylOfferingId}
              onChange={(e) => setSylOfferingId(e.target.value)}
              className="flex-1 rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            >
              {offerings.map((o) => (
                <option key={o.id} value={o.id}>Offering {o.id.slice(0, 8)}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={sylVersion}
              onChange={(e) => setSylVersion(Number(e.target.value))}
              className="w-20 rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            />
            <button type="submit" className="rounded bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-950">
              Add
            </button>
          </form>

          <div className="space-y-2">
            {syllabi.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded border border-neutral-800 bg-neutral-950/60 px-3 py-2 text-xs">
                <span>v{s.version} · {s.status}</span>
                <div className="flex gap-1.5">
                  {s.status !== 'published' ? (
                    <button type="button" onClick={() => void handleSyllabusStatus(s.id, 'published')} className="rounded border border-neutral-700 px-2 py-0.5">
                      Publish
                    </button>
                  ) : null}
                  {s.status !== 'archived' ? (
                    <button type="button" onClick={() => void handleSyllabusStatus(s.id, 'archived')} className="rounded border border-neutral-700 px-2 py-0.5">
                      Archive
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
          <h2 className="text-base font-semibold">Modules</h2>
          <form onSubmit={handleCreateModule} className="flex gap-2">
            <input
              type="number"
              min={1}
              value={modNumber}
              onChange={(e) => setModNumber(Number(e.target.value))}
              className="w-16 rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Module title"
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              className="flex-1 rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
            />
            <button type="submit" className="rounded bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-950">
              Add
            </button>
          </form>

          <ul className="space-y-1.5 text-xs text-neutral-300">
            {modules.map((m) => (
              <li key={m.id} className="rounded border border-neutral-800 bg-neutral-950/60 px-3 py-2">
                Module {m.module_number}: {m.title}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="space-y-4 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold">Learning Materials</h2>
        <form onSubmit={handleCreateMaterial} className="grid gap-3 md:grid-cols-2">
          <input
            type="text"
            required
            placeholder="Material title"
            value={matTitle}
            onChange={(e) => setMatTitle(e.target.value)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <select
            value={matSectionId}
            onChange={(e) => setMatSectionId(e.target.value)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            {assignedSections.map(({ assignment, section }) => (
              <option key={assignment.id} value={assignment.section_id}>
                Target: {section?.name ?? assignment.section_id}
              </option>
            ))}
          </select>
          <select
            value={matModuleId}
            onChange={(e) => setMatModuleId(e.target.value)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            <option value="">No module</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>Module {m.module_number}: {m.title}</option>
            ))}
          </select>
          <select
            value={matStatus}
            onChange={(e) => setMatStatus(e.target.value as PublishStatus)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </select>
          <input
            type="file"
            onChange={(e) => setMatFile(e.target.files?.[0] ?? null)}
            className="text-xs text-neutral-400 md:col-span-2"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 disabled:opacity-50 md:col-span-2"
          >
            {busy ? 'Uploading & Saving...' : 'Create Material'}
          </button>
        </form>

        <div className="space-y-2">
          {materials.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-neutral-800 bg-neutral-950/60 px-3 py-2 text-xs">
              <div>
                <span className="font-semibold text-neutral-100">{m.title}</span>
                <span className="ml-2 rounded bg-neutral-800 px-1.5 py-0.5 text-neutral-300">{m.status}</span>
              </div>
              <div className="flex gap-2">
                {m.file_path ? (
                  <button
                    type="button"
                    onClick={() => void handleDownload(m.file_path!)}
                    className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800"
                  >
                    Download (120s URL)
                  </button>
                ) : null}
                {m.status !== 'published' ? (
                  <button
                    type="button"
                    onClick={() => void handleMaterialStatus(m.id, 'published')}
                    className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800"
                  >
                    Publish
                  </button>
                ) : null}
                {m.status !== 'archived' ? (
                  <button
                    type="button"
                    onClick={() => void handleMaterialStatus(m.id, 'archived')}
                    className="rounded border border-neutral-700 px-2.5 py-1 hover:bg-neutral-800"
                  >
                    Archive
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
