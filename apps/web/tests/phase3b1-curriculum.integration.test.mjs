import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import {
  addAnnouncementSectionTarget,
  addMaterialSectionTarget,
  createAcademicTerm,
  createAnnouncement,
  createDepartment,
  createFacultySubjectAssignment,
  createMaterial,
  createModule,
  createSection,
  createSignedDownloadUrl,
  createSubject,
  createSubjectOffering,
  createSyllabusVersion,
  listAnnouncements,
  listMaterials,
  updateSyllabusVersionStatus,
} from '@classhub/api';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const NEXT_PORT = 3107;
const NEXT_BASE = `http://127.0.0.1:${NEXT_PORT}`;

function runLocalSql(sql) {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_classhub', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: sql, encoding: 'utf8' }
  ).trim();
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function signInClientAndCookies(email, password) {
  const jar = new Map();
  const ssrClient = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return Array.from(jar.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const { error: ssrErr } = await ssrClient.auth.signInWithPassword({ email, password });
  assert.ifError(ssrErr);

  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: sessionData, error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);

  return {
    client,
    jwt: sessionData.session.access_token,
    cookieHeader: Array.from(jar.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
  };
}

test('Phase 3B-1 Curriculum, Materials, Announcements & Route Protection Integration', async (t) => {
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const nextProc = spawn(
    'node',
    ['node_modules/next/dist/bin/next', 'start', '-p', String(NEXT_PORT), '-H', '127.0.0.1'],
    {
      cwd: new URL('..', import.meta.url),
      env: {
        ...process.env,
        SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
        SUPABASE_ANON_KEY,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
      },
      stdio: 'pipe',
    }
  );

  const suffix = Date.now().toString().slice(-6);
  const password = 'StrongPassword!12345';
  const adminUserId = randomUUID();
  const facUserId = randomUUID();
  const facProfileId = randomUUID();
  const stuAUserId = randomUUID();
  const stuAId = randomUUID();
  const stuBUserId = randomUUID();
  const stuBId = randomUUID();

  let createdTermId = null;
  let createdDeptId = null;
  let createdSubjectId = null;
  let uploadedPath = null;

  t.after(async () => {
    nextProc.kill();
    if (uploadedPath) {
      await admin.storage.from('learning-materials').remove([uploadedPath]).catch(() => {});
    }
    try {
      runLocalSql(`
        ${createdSubjectId ? `DELETE FROM public.materials WHERE subject_id = '${createdSubjectId}';` : ''}
        ${createdSubjectId ? `DELETE FROM public.modules WHERE subject_id = '${createdSubjectId}';` : ''}
        ${createdSubjectId ? `DELETE FROM public.syllabus_versions WHERE subject_offering_id IN (SELECT id FROM public.subject_offerings WHERE subject_id = '${createdSubjectId}');` : ''}
        ${createdTermId ? `DELETE FROM public.announcements WHERE academic_term_id = '${createdTermId}';` : ''}
        ${createdSubjectId ? `DELETE FROM public.faculty_subject_assignments WHERE subject_id = '${createdSubjectId}';` : ''}
        ${createdSubjectId ? `DELETE FROM public.subject_offerings WHERE subject_id = '${createdSubjectId}';` : ''}
        ${createdSubjectId ? `DELETE FROM public.subjects WHERE id = '${createdSubjectId}';` : ''}
        ${createdTermId ? `DELETE FROM public.student_section_enrollments WHERE academic_term_id = '${createdTermId}';` : ''}
        DELETE FROM public.students WHERE id IN ('${stuAId}', '${stuBId}');
        DELETE FROM public.user_roles WHERE user_id IN ('${adminUserId}', '${facUserId}', '${stuAUserId}', '${stuBUserId}');
        DELETE FROM public.faculty_profiles WHERE id = '${facProfileId}';
        DELETE FROM public.profiles WHERE id IN ('${adminUserId}', '${facUserId}', '${stuAUserId}', '${stuBUserId}');
        ${createdTermId ? `DELETE FROM public.sections WHERE academic_term_id = '${createdTermId}';` : ''}
        ${createdTermId ? `DELETE FROM public.academic_terms WHERE id = '${createdTermId}';` : ''}
        ${createdDeptId ? `DELETE FROM public.departments WHERE id = '${createdDeptId}';` : ''}
        DELETE FROM auth.users WHERE id IN ('${adminUserId}', '${facUserId}', '${stuAUserId}', '${stuBUserId}');
      `);
    } catch {
      // ignore cleanup errors
    }
  });

  await waitForServer(`${NEXT_BASE}/login`);

  await t.test('unauthenticated requests to Phase 3B-1 routes redirect to /login', async () => {
    for (const path of [
      '/admin/academics',
      '/admin/branding',
      '/admin/announcements',
      '/faculty/announcements',
      '/student/subjects',
      '/student/announcements',
    ]) {
      const res = await fetch(`${NEXT_BASE}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 307, `Expected 307 for ${path}`);
      assert.ok(res.headers.get('location')?.endsWith('/login'));
    }
  });

  // Seed users & faculty permissions
  for (const [id, email] of [
    [adminUserId, `admin3b1.${suffix}@college.edu`],
    [facUserId, `fac3b1.${suffix}@college.edu`],
    [stuAUserId, `stua3b1.${suffix}@college.edu`],
    [stuBUserId, `stub3b1.${suffix}@college.edu`],
  ]) {
    const { error } = await admin.auth.admin.createUser({ id, email, password, email_confirm: true });
    assert.ifError(error);
  }

  runLocalSql(`
    INSERT INTO public.role_permissions (role, permission_key) VALUES
      ('faculty', 'faculty.manage_subjects'),
      ('faculty', 'faculty.publish_materials'),
      ('faculty', 'faculty.create_assignments'),
      ('faculty', 'faculty.evaluate_submissions')
    ON CONFLICT DO NOTHING;

    UPDATE public.academic_terms SET is_active = false WHERE is_active = true;

    INSERT INTO public.profiles (id, display_name, status) VALUES
      ('${adminUserId}', 'Main Admin 3B1', 'active'),
      ('${facUserId}', 'Faculty 3B1', 'active'),
      ('${stuAUserId}', 'Student A 3B1', 'active'),
      ('${stuBUserId}', 'Student B 3B1', 'active');

    INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status)
    VALUES ('${facProfileId}', '${facUserId}', 'EMP3B1-${suffix}', 'active');

    INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
      ('${stuAId}', '${stuAUserId}', '3B1-A-${suffix}', 'active'),
      ('${stuBId}', '${stuBUserId}', '3B1-B-${suffix}', 'active');

    INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
      ('${adminUserId}', 'main_admin', NULL),
      ('${facUserId}', 'faculty', NULL),
      ('${stuAUserId}', 'student', NULL),
      ('${stuBUserId}', 'student', NULL);
  `);

  const [adminSession, facSession, stuASession, stuBSession] = await Promise.all([
    signInClientAndCookies(`admin3b1.${suffix}@college.edu`, password),
    signInClientAndCookies(`fac3b1.${suffix}@college.edu`, password),
    signInClientAndCookies(`stua3b1.${suffix}@college.edu`, password),
    signInClientAndCookies(`stub3b1.${suffix}@college.edu`, password),
  ]);

  await t.test('cross-role access to /admin/academics and /faculty/announcements redirects to /unauthorized', async () => {
    for (const path of ['/admin/academics', '/faculty/announcements']) {
      const res = await fetch(`${NEXT_BASE}${path}`, {
        headers: { cookie: stuASession.cookieHeader },
        redirect: 'manual',
      });
      assert.equal(res.status, 307);
      assert.ok(res.headers.get('location')?.endsWith('/unauthorized'));
    }
  });

  await t.test('end-to-end Main Admin -> Faculty -> Student RLS & Storage flow', async () => {
    const today = new Date();
    const startsOn = new Date(today.getTime() - 86400000 * 30).toISOString().slice(0, 10);
    const endsOn = new Date(today.getTime() + 86400000 * 180).toISOString().slice(0, 10);

    const termRes = await createAcademicTerm(adminSession.client, {
      name: `Term 3B1 ${suffix}`,
      starts_on: startsOn,
      ends_on: endsOn,
      is_active: true,
    });
    assert.equal(termRes.ok, true);
    createdTermId = termRes.data.id;

    const deptRes = await createDepartment(adminSession.client, {
      name: `Dept 3B1 ${suffix}`,
      code: `D3B1-${suffix}`,
    });
    assert.equal(deptRes.ok, true);
    createdDeptId = deptRes.data.id;

    const secARes = await createSection(adminSession.client, {
      department_id: createdDeptId,
      academic_term_id: createdTermId,
      name: 'Section A',
      slug: 'a',
      is_active: true,
    });
    assert.equal(secARes.ok, true);

    const secBRes = await createSection(adminSession.client, {
      department_id: createdDeptId,
      academic_term_id: createdTermId,
      name: 'Section B',
      slug: 'b',
      is_active: true,
    });
    assert.equal(secBRes.ok, true);

    // Enroll Student A in Section A, Student B in Section B
    runLocalSql(`
      INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, starts_on, status, created_by) VALUES
        ('${stuAId}', '${secARes.data.id}', '${createdTermId}', clock_timestamp(), 'active', '${stuAUserId}'),
        ('${stuBId}', '${secBRes.data.id}', '${createdTermId}', clock_timestamp(), 'active', '${stuBUserId}');
    `);

    const subRes = await createSubject(adminSession.client, {
      department_id: createdDeptId,
      code: `CS3B1-${suffix}`,
      name: 'Operating Systems',
    });
    assert.equal(subRes.ok, true);
    createdSubjectId = subRes.data.id;

    const offARes = await createSubjectOffering(adminSession.client, {
      subject_id: createdSubjectId,
      section_id: secARes.data.id,
      academic_term_id: createdTermId,
    });
    assert.equal(offARes.ok, true);

    const offBRes = await createSubjectOffering(adminSession.client, {
      subject_id: createdSubjectId,
      section_id: secBRes.data.id,
      academic_term_id: createdTermId,
    });
    assert.equal(offBRes.ok, true);

    const assignRes = await createFacultySubjectAssignment(adminSession.client, {
      faculty_id: facProfileId,
      subject_id: createdSubjectId,
      section_id: secARes.data.id,
      academic_term_id: createdTermId,
    });
    assert.equal(assignRes.ok, true);

    const globalAnn = await createAnnouncement(adminSession.client, {
      academic_term_id: createdTermId,
      created_by: adminUserId,
      title: 'Campus Notice',
      body: 'Welcome to the semester.',
      is_global: true,
      status: 'published',
    });
    assert.equal(globalAnn.ok, true);

    // Faculty publishes syllabus, module, uploaded material, and Section A announcement
    const sylRes = await createSyllabusVersion(facSession.client, {
      subject_offering_id: offARes.data.id,
      version: 1,
      status: 'draft',
      created_by: facUserId,
    });
    assert.equal(sylRes.ok, true);
    const pubSyl = await updateSyllabusVersionStatus(facSession.client, sylRes.data.id, 'published');
    assert.equal(pubSyl.ok, true);

    const modRes = await createModule(facSession.client, {
      subject_id: createdSubjectId,
      module_number: 1,
      title: 'Processes & Threads',
    });
    assert.equal(modRes.ok, true);

    const formData = new FormData();
    formData.append('subject_id', createdSubjectId);
    formData.append('academic_term_id', createdTermId);
    formData.append('material_id', randomUUID());
    formData.append('file', new Blob(['%PDF-1.4\n%3b1\n'], { type: 'application/pdf' }), 'os-notes.pdf');

    const upRes = await fetch(`${NEXT_BASE}/api/storage/material-upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${facSession.jwt}` },
      body: formData,
    });
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json();
    uploadedPath = upJson.path;

    const matRes = await createMaterial(facSession.client, {
      subject_id: createdSubjectId,
      academic_term_id: createdTermId,
      module_id: modRes.data.id,
      uploaded_by: facUserId,
      title: 'OS Lecture 1',
      file_path: uploadedPath,
      version: 1,
      status: 'published',
    });
    assert.equal(matRes.ok, true);

    const matTarget = await addMaterialSectionTarget(facSession.client, {
      material_id: matRes.data.id,
      subject_id: createdSubjectId,
      section_id: secARes.data.id,
      academic_term_id: createdTermId,
    });
    assert.equal(matTarget.ok, true);

    const secAnn = await createAnnouncement(facSession.client, {
      academic_term_id: createdTermId,
      created_by: facUserId,
      title: 'Section A Lab',
      body: 'Lab starts Monday.',
      is_global: false,
      status: 'published',
    });
    assert.equal(secAnn.ok, true);

    const secAnnTarget = await addAnnouncementSectionTarget(facSession.client, {
      announcement_id: secAnn.data.id,
      section_id: secARes.data.id,
      academic_term_id: createdTermId,
    });
    assert.equal(secAnnTarget.ok, true);

    // Student A reads published items, signs URL, and loads /student/subjects + /student/announcements
    const stuAMats = await listMaterials(stuASession.client, { subject_id: createdSubjectId });
    assert.equal(stuAMats.ok, true);
    assert.equal(stuAMats.data.length, 1);

    const stuASign = await createSignedDownloadUrl(stuASession.client, 'learning-materials', uploadedPath, 120);
    assert.equal(stuASign.ok, true);

    const stuAAnn = await listAnnouncements(stuASession.client, { academic_term_id: createdTermId });
    assert.equal(stuAAnn.ok, true);
    assert.equal(stuAAnn.data.length, 2);

    const stuSubjectsPage = await fetch(`${NEXT_BASE}/student/subjects`, {
      headers: { cookie: stuASession.cookieHeader },
    });
    assert.equal(stuSubjectsPage.status, 200);

    // Student B remains isolated from Section A material, signed URL, and Section A announcement
    const stuBMats = await listMaterials(stuBSession.client, { subject_id: createdSubjectId });
    assert.equal(stuBMats.ok, true);
    assert.equal(stuBMats.data.length, 0);

    const stuBSign = await createSignedDownloadUrl(stuBSession.client, 'learning-materials', uploadedPath, 120);
    assert.equal(stuBSign.ok, false);

    const stuBAnn = await listAnnouncements(stuBSession.client, { academic_term_id: createdTermId });
    assert.equal(stuBAnn.ok, true);
    assert.equal(stuBAnn.data.length, 1);
    assert.equal(stuBAnn.data[0].title, 'Campus Notice');
  });
});
