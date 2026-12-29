'use client';

import { useState, type FormEvent } from 'react';
import {
  createAcademicTerm,
  createDepartment,
  createFacultySubjectAssignment,
  createSection,
  createSubject,
  createSubjectOffering,
  type AcademicTermRecord,
  type DepartmentRecord,
  type FacultyAssignmentRecord,
  type FacultyProfileOption,
  type SectionRecord,
  type SubjectOfferingRecord,
  type SubjectRecord,
} from '@classhub/api';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

interface AcademicsManagerProps {
  initialTerms: AcademicTermRecord[];
  initialDepartments: DepartmentRecord[];
  initialSections: SectionRecord[];
  initialSubjects: SubjectRecord[];
  initialOfferings: SubjectOfferingRecord[];
  initialFaculty: FacultyProfileOption[];
  initialAssignments: FacultyAssignmentRecord[];
}

export function AcademicsManager({
  initialTerms,
  initialDepartments,
  initialSections,
  initialSubjects,
  initialOfferings,
  initialFaculty,
  initialAssignments,
}: AcademicsManagerProps) {
  const [terms, setTerms] = useState(initialTerms);
  const [departments, setDepartments] = useState(initialDepartments);
  const [sections, setSections] = useState(initialSections);
  const [subjects, setSubjects] = useState(initialSubjects);
  const [offerings, setOfferings] = useState(initialOfferings);
  const [assignments, setAssignments] = useState(initialAssignments);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Term form
  const [termName, setTermName] = useState('');
  const [termStart, setTermStart] = useState('');
  const [termEnd, setTermEnd] = useState('');
  const [termActive, setTermActive] = useState(true);

  // Department form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');

  // Section form
  const [secDeptId, setSecDeptId] = useState(initialDepartments[0]?.id ?? '');
  const [secTermId, setSecTermId] = useState(initialTerms[0]?.id ?? '');
  const [secName, setSecName] = useState('');
  const [secSlug, setSecSlug] = useState<'a' | 'b' | 'c'>('a');

  // Subject form
  const [subDeptId, setSubDeptId] = useState(initialDepartments[0]?.id ?? '');
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');

  // Offering form
  const [offSubjectId, setOffSubjectId] = useState(initialSubjects[0]?.id ?? '');
  const [offSectionId, setOffSectionId] = useState(initialSections[0]?.id ?? '');
  const [offTermId, setOffTermId] = useState(initialTerms[0]?.id ?? '');

  // Faculty assignment form
  const [fsaFacultyId, setFsaFacultyId] = useState(initialFaculty[0]?.id ?? '');
  const [fsaSubjectId, setFsaSubjectId] = useState(initialSubjects[0]?.id ?? '');
  const [fsaSectionId, setFsaSectionId] = useState(initialSections[0]?.id ?? '');
  const [fsaTermId, setFsaTermId] = useState(initialTerms[0]?.id ?? '');

  async function handleCreateTerm(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createAcademicTerm(createSupabaseBrowserClient(), {
      name: termName,
      starts_on: termStart,
      ends_on: termEnd,
      is_active: termActive,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setTerms([res.data, ...terms]);
    setTermName('');
    setFeedback({ ok: true, text: `Created term "${res.data.name}".` });
  }

  async function handleCreateDepartment(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createDepartment(createSupabaseBrowserClient(), {
      name: deptName,
      code: deptCode,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setDepartments([...departments, res.data]);
    if (!secDeptId) setSecDeptId(res.data.id);
    if (!subDeptId) setSubDeptId(res.data.id);
    setDeptName('');
    setDeptCode('');
    setFeedback({ ok: true, text: `Created department "${res.data.code}".` });
  }

  async function handleCreateSection(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createSection(createSupabaseBrowserClient(), {
      department_id: secDeptId,
      academic_term_id: secTermId,
      name: secName,
      slug: secSlug,
      is_active: true,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setSections([...sections, res.data]);
    if (!offSectionId) setOffSectionId(res.data.id);
    if (!fsaSectionId) setFsaSectionId(res.data.id);
    setSecName('');
    setFeedback({ ok: true, text: `Created section "${res.data.name}" (${res.data.slug}).` });
  }

  async function handleCreateSubject(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createSubject(createSupabaseBrowserClient(), {
      department_id: subDeptId,
      code: subCode,
      name: subName,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setSubjects([...subjects, res.data]);
    if (!offSubjectId) setOffSubjectId(res.data.id);
    if (!fsaSubjectId) setFsaSubjectId(res.data.id);
    setSubCode('');
    setSubName('');
    setFeedback({ ok: true, text: `Created subject "${res.data.code}".` });
  }

  async function handleCreateOffering(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createSubjectOffering(createSupabaseBrowserClient(), {
      subject_id: offSubjectId,
      section_id: offSectionId,
      academic_term_id: offTermId,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setOfferings([
      { id: res.data.id, subject_id: offSubjectId, section_id: offSectionId, academic_term_id: offTermId },
      ...offerings,
    ]);
    setFeedback({ ok: true, text: 'Created subject offering.' });
  }

  async function handleAssignFaculty(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createFacultySubjectAssignment(createSupabaseBrowserClient(), {
      faculty_id: fsaFacultyId,
      subject_id: fsaSubjectId,
      section_id: fsaSectionId,
      academic_term_id: fsaTermId,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setAssignments([res.data, ...assignments]);
    setFeedback({ ok: true, text: 'Assigned faculty to subject offering.' });
  }

  return (
    <div className="space-y-6">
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
        <form onSubmit={handleCreateTerm} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">1. Academic Terms ({terms.length})</h2>
          <input
            type="text"
            required
            placeholder="Term name (e.g. 2026-2027 Sem 1)"
            value={termName}
            onChange={(e) => setTermName(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={termStart}
              onChange={(e) => setTermStart(e.target.value)}
              className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            />
            <input
              type="date"
              required
              value={termEnd}
              onChange={(e) => setTermEnd(e.target.value)}
              className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-neutral-300">
            <input type="checkbox" checked={termActive} onChange={(e) => setTermActive(e.target.checked)} />
            Active term
          </label>
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Create Term
          </button>
        </form>

        <form onSubmit={handleCreateDepartment} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">2. Departments ({departments.length})</h2>
          <input
            type="text"
            required
            placeholder="Department name"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <input
            type="text"
            required
            placeholder="Code (e.g. CSE-AIML)"
            value={deptCode}
            onChange={(e) => setDeptCode(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Create Department
          </button>
        </form>

        <form onSubmit={handleCreateSection} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">3. Sections ({sections.length})</h2>
          <select
            value={secDeptId}
            onChange={(e) => setSecDeptId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
            ))}
          </select>
          <select
            value={secTermId}
            onChange={(e) => setSecTermId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Section A"
              value={secName}
              onChange={(e) => setSecName(e.target.value)}
              className="col-span-2 rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
            />
            <select
              value={secSlug}
              onChange={(e) => setSecSlug(e.target.value as 'a' | 'b' | 'c')}
              className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs"
            >
              <option value="a">Slug: a</option>
              <option value="b">Slug: b</option>
              <option value="c">Slug: c</option>
            </select>
          </div>
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Create Section
          </button>
        </form>

        <form onSubmit={handleCreateSubject} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">4. Subjects ({subjects.length})</h2>
          <select
            value={subDeptId}
            onChange={(e) => setSubDeptId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Code (e.g. CS301)"
            value={subCode}
            onChange={(e) => setSubCode(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <input
            type="text"
            required
            placeholder="Subject name"
            value={subName}
            onChange={(e) => setSubName(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Create Subject
          </button>
        </form>

        <form onSubmit={handleCreateOffering} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">5. Subject Offerings ({offerings.length})</h2>
          <select
            value={offSubjectId}
            onChange={(e) => setOffSubjectId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
            ))}
          </select>
          <select
            value={offSectionId}
            onChange={(e) => setOffSectionId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>
            ))}
          </select>
          <select
            value={offTermId}
            onChange={(e) => setOffTermId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Create Offering
          </button>
        </form>

        <form onSubmit={handleAssignFaculty} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          <h2 className="text-sm font-semibold">6. Faculty Subject Assignments ({assignments.length})</h2>
          <select
            value={fsaFacultyId}
            onChange={(e) => setFsaFacultyId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {initialFaculty.map((f) => (
              <option key={f.id} value={f.id}>{f.employee_code} ({f.status})</option>
            ))}
          </select>
          <select
            value={fsaSubjectId}
            onChange={(e) => setFsaSubjectId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
            ))}
          </select>
          <select
            value={fsaSectionId}
            onChange={(e) => setFsaSectionId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>
            ))}
          </select>
          <select
            value={fsaTermId}
            onChange={(e) => setFsaTermId(e.target.value)}
            className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <button type="submit" className="w-full rounded bg-neutral-100 py-1.5 text-xs font-semibold text-neutral-950">
            Assign Faculty
          </button>
        </form>
      </div>
    </div>
  );
}
