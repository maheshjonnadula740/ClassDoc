import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import {
  addAnnouncementSectionTarget,
  addMaterialSectionTarget,
  buildLearningMaterialPath,
  createAnnouncement,
  createAssignment,
  createAssignmentQuestion,
  createMaterial,
  createSignedDownloadUrl,
  listAnnouncements,
  listMaterials,
  listQuestionKeys,
  uploadPrivateObject,
  upsertQuestionKey,
} from '@classhub/api';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const WORKER_URL = `${SUPABASE_URL}/functions/v1/notification-outbox-worker`;

function runLocalSql(sql) {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_classhub', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: sql, encoding: 'utf8' }
  ).trim();
}

async function waitForWorker(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { method: 'POST' });
      if (res.status === 401 || res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function createSignedInClient(email, password) {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  return client;
}

test('Phase 3A RLS Domain Layer, Private Storage & Notification Outbox Worker Integration', async (t) => {
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const serveProc = spawn(
    'corepack',
    ['pnpm', 'exec', 'supabase', 'functions', 'serve', 'notification-outbox-worker', '--no-verify-jwt'],
    {
      cwd: new URL('../../..', import.meta.url),
      shell: true,
      stdio: 'pipe',
    }
  );

  const suffix = Date.now().toString().slice(-6);
  const deptId = randomUUID();
  const termId = randomUUID();
  const secAId = randomUUID();
  const secBId = randomUUID();
  const subjectId = randomUUID();
  const facProfileRowId = randomUUID();
  const stuAId = randomUUID();
  const stuBId = randomUUID();
  const password = 'StrongPassword!12345';

  const facEmail = `fac3a.${suffix}@college.edu`;
  const stuAEmail = `stua3a.${suffix}@college.edu`;
  const stuBEmail = `stub3a.${suffix}@college.edu`;

  const { data: facAuth, error: facAuthErr } = await admin.auth.admin.createUser({
    email: facEmail,
    password,
    email_confirm: true,
  });
  assert.ifError(facAuthErr);

  const { data: stuAAuth, error: stuAErr } = await admin.auth.admin.createUser({
    email: stuAEmail,
    password,
    email_confirm: true,
  });
  assert.ifError(stuAErr);

  const { data: stuBAuth, error: stuBErr } = await admin.auth.admin.createUser({
    email: stuBEmail,
    password,
    email_confirm: true,
  });
  assert.ifError(stuBErr);

  const facUserId = facAuth.user.id;
  const stuAUserId = stuAAuth.user.id;
  const stuBUserId = stuBAuth.user.id;
  const outboxOkId = randomUUID();
  const outboxBadId = randomUUID();
  let uploadedMaterialPath = null;

  t.after(async () => {
    if (serveProc.pid) {
      if (process.platform === 'win32') {
        try {
          execFileSync('taskkill', ['/PID', String(serveProc.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {
          // already exited
        }
      } else {
        serveProc.kill();
      }
    }

    if (uploadedMaterialPath) {
      await admin.storage.from('learning-materials').remove([uploadedMaterialPath]).catch(() => {});
    }

    try {
      runLocalSql(`
        DELETE FROM public.notification_outbox WHERE id IN ('${outboxOkId}', '${outboxBadId}');
        DELETE FROM public.assignment_question_keys WHERE question_id IN (
          SELECT aq.id FROM public.assignment_questions aq
          JOIN public.assignments a ON a.id = aq.assignment_id
          WHERE a.subject_id = '${subjectId}'
        );
        DELETE FROM public.assignments WHERE subject_id = '${subjectId}';
        DELETE FROM public.announcements WHERE academic_term_id = '${termId}';
        DELETE FROM public.materials WHERE subject_id = '${subjectId}';
        DELETE FROM public.faculty_subject_assignments WHERE faculty_id = '${facProfileRowId}';
        DELETE FROM public.subject_offerings WHERE subject_id = '${subjectId}';
        DELETE FROM public.subjects WHERE id = '${subjectId}';
        DELETE FROM public.student_section_enrollments WHERE academic_term_id = '${termId}';
        DELETE FROM public.students WHERE id IN ('${stuAId}', '${stuBId}');
        DELETE FROM public.user_roles WHERE user_id IN ('${facUserId}', '${stuAUserId}', '${stuBUserId}');
        DELETE FROM public.faculty_profiles WHERE id = '${facProfileRowId}';
        DELETE FROM public.profiles WHERE id IN ('${facUserId}', '${stuAUserId}', '${stuBUserId}');
        DELETE FROM public.sections WHERE id IN ('${secAId}', '${secBId}');
        DELETE FROM public.academic_terms WHERE id = '${termId}';
        DELETE FROM public.departments WHERE id = '${deptId}';
        DELETE FROM auth.users WHERE id IN ('${facUserId}', '${stuAUserId}', '${stuBUserId}');
      `);
    } catch {
      // ignore cleanup errors
    }
  });

  runLocalSql(`
    INSERT INTO public.role_permissions (role, permission_key) VALUES
      ('faculty', 'faculty.publish_materials'),
      ('faculty', 'faculty.create_assignments'),
      ('faculty', 'faculty.evaluate_submissions')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.departments (id, name, code) VALUES ('${deptId}', 'CSE 3A ${suffix}', 'CSE3A-${suffix}');
    UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
    INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active)
    VALUES ('${termId}', 'Term 3A ${suffix}', CURRENT_DATE - 30, CURRENT_DATE + 180, true);

    INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
      ('${secAId}', '${deptId}', '${termId}', 'Section A', 'a', true),
      ('${secBId}', '${deptId}', '${termId}', 'Section B', 'b', true);

    INSERT INTO public.profiles (id, display_name, status) VALUES
      ('${facUserId}', 'Faculty A', 'active'),
      ('${stuAUserId}', 'Student A', 'active'),
      ('${stuBUserId}', 'Student B', 'active');

    INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status)
    VALUES ('${facProfileRowId}', '${facUserId}', 'EMP3A-${suffix}', 'active');

    INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
      ('${stuAId}', '${stuAUserId}', '3A-A-${suffix}', 'active'),
      ('${stuBId}', '${stuBUserId}', '3A-B-${suffix}', 'active');

    INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, starts_on, status, created_by) VALUES
      ('${stuAId}', '${secAId}', '${termId}', clock_timestamp(), 'active', '${stuAUserId}'),
      ('${stuBId}', '${secBId}', '${termId}', clock_timestamp(), 'active', '${stuBUserId}');

    INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
      ('${facUserId}', 'faculty', NULL),
      ('${stuAUserId}', 'student', NULL),
      ('${stuBUserId}', 'student', NULL);

    INSERT INTO public.subjects (id, department_id, code, name)
    VALUES ('${subjectId}', '${deptId}', 'SUB3A-${suffix}', 'Distributed Systems');

    INSERT INTO public.subject_offerings (subject_id, section_id, academic_term_id) VALUES
      ('${subjectId}', '${secAId}', '${termId}'),
      ('${subjectId}', '${secBId}', '${termId}');

    -- Faculty A is ONLY assigned to Section A (NOT Section B)
    INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id)
    VALUES ('${facProfileRowId}', '${subjectId}', '${secAId}', '${termId}');

    -- Seed outbox jobs for worker test
    INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, status) VALUES
      ('${outboxOkId}', 'material.published', '3a-ok-${suffix}', '{"title":"New Notes","body":"Uploaded"}'::jsonb, 'pending'),
      ('${outboxBadId}', 'material.published', '3a-bad-${suffix}', '{}'::jsonb, 'pending');
  `);

  const [facClient, stuAClient, stuBClient] = await Promise.all([
    createSignedInClient(facEmail, password),
    createSignedInClient(stuAEmail, password),
    createSignedInClient(stuBEmail, password),
  ]);

  await t.test('Faculty manages assigned Section A material + storage, blocked from unassigned Section B', async () => {
    const materialId = randomUUID();
    uploadedMaterialPath = buildLearningMaterialPath(subjectId, termId, materialId, 'notes.pdf');

    const uploadRes = await uploadPrivateObject(
      admin,
      'learning-materials',
      uploadedMaterialPath,
      new TextEncoder().encode('%PDF-1.4\n%test\n'),
      { contentType: 'application/pdf', sizeBytes: 15 }
    );
    assert.equal(uploadRes.ok, true);

    const pubMat = await createMaterial(facClient, {
      subject_id: subjectId,
      academic_term_id: termId,
      uploaded_by: facUserId,
      title: 'Week 1 Notes',
      file_path: uploadedMaterialPath,
      version: 1,
      status: 'published',
    });
    assert.equal(pubMat.ok, true);

    const targetA = await addMaterialSectionTarget(facClient, {
      material_id: pubMat.data.id,
      subject_id: subjectId,
      section_id: secAId,
      academic_term_id: termId,
    });
    assert.equal(targetA.ok, true);

    // Unassigned Section B target must be rejected by RLS
    const targetB = await addMaterialSectionTarget(facClient, {
      material_id: pubMat.data.id,
      subject_id: subjectId,
      section_id: secBId,
      academic_term_id: termId,
    });
    assert.equal(targetB.ok, false);
    assert.equal(targetB.error.code, 'forbidden');

    // Draft material (not visible to students)
    const draftMat = await createMaterial(facClient, {
      subject_id: subjectId,
      academic_term_id: termId,
      uploaded_by: facUserId,
      title: 'Draft Notes',
      version: 2,
      status: 'draft',
    });
    assert.equal(draftMat.ok, true);
    await addMaterialSectionTarget(facClient, {
      material_id: draftMat.data.id,
      subject_id: subjectId,
      section_id: secAId,
      academic_term_id: termId,
    });

    // Student A sees only published Section A material + can sign URL; Student B sees none and cannot sign URL
    const stuAMats = await listMaterials(stuAClient, { subject_id: subjectId });
    assert.equal(stuAMats.ok, true);
    assert.equal(stuAMats.data.length, 1);
    assert.equal(stuAMats.data[0].title, 'Week 1 Notes');

    const stuBMats = await listMaterials(stuBClient, { subject_id: subjectId });
    assert.equal(stuBMats.ok, true);
    assert.equal(stuBMats.data.length, 0);

    const signedA = await createSignedDownloadUrl(stuAClient, 'learning-materials', uploadedMaterialPath, 120);
    assert.equal(signedA.ok, true);
    assert.equal(signedA.data.expiresInSeconds, 120);

    const signedB = await createSignedDownloadUrl(stuBClient, 'learning-materials', uploadedMaterialPath, 120);
    assert.equal(signedB.ok, false);
  });

  await t.test('Students can read published Section A announcements only, and cannot read answer keys', async () => {
    const ann = await createAnnouncement(facClient, {
      academic_term_id: termId,
      created_by: facUserId,
      title: 'Section A Notice',
      body: 'Class at 10am',
      is_global: false,
      status: 'published',
    });
    assert.equal(ann.ok, true);

    const annTarget = await addAnnouncementSectionTarget(facClient, {
      announcement_id: ann.data.id,
      section_id: secAId,
      academic_term_id: termId,
    });
    assert.equal(annTarget.ok, true);

    const stuAAnn = await listAnnouncements(stuAClient, { academic_term_id: termId });
    assert.equal(stuAAnn.ok, true);
    assert.equal(stuAAnn.data.length, 1);

    const stuBAnn = await listAnnouncements(stuBClient, { academic_term_id: termId });
    assert.equal(stuBAnn.ok, true);
    assert.equal(stuBAnn.data.length, 0);

    const assign = await createAssignment(facClient, {
      subject_id: subjectId,
      academic_term_id: termId,
      created_by: facUserId,
      title: 'Quiz 1',
      status: 'published',
    });
    assert.equal(assign.ok, true);

    const q = await createAssignmentQuestion(facClient, {
      assignment_id: assign.data.id,
      question_type: 'mcq',
      prompt: '2+2=?',
      marks: 5,
      sort_order: 1,
    });
    assert.equal(q.ok, true);

    const key = await upsertQuestionKey(facClient, {
      question_id: q.data.id,
      answer_key: { correct: '4' },
    });
    assert.equal(key.ok, true);

    const stuKeys = await listQuestionKeys(stuAClient, [q.data.id]);
    assert.equal(stuKeys.ok, true);
    assert.equal(stuKeys.data.length, 0);
  });

  await t.test('notification-outbox-worker rejects unauthorized calls, delivers valid jobs in dry_run, and retries invalid payloads', async () => {
    await waitForWorker(WORKER_URL);

    const unauth = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { 'x-worker-secret': 'wrong-secret' },
    });
    assert.equal(unauth.status, 401);

    const res = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.mode, 'dry_run');
    assert.ok(json.claimed >= 2);
    assert.ok(json.sent >= 1);
    assert.ok(json.retried >= 1);

    const okStatus = runLocalSql(`SELECT status FROM public.notification_outbox WHERE id = '${outboxOkId}';`);
    const badState = runLocalSql(`SELECT status || ':' || attempts::text FROM public.notification_outbox WHERE id = '${outboxBadId}';`);
    assert.equal(okStatus, 'sent');
    assert.equal(badState, 'failed:1');
  });
});
