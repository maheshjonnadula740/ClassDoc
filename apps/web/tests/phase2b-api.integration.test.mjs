import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ROLL_HMAC_SECRET = process.env.CLASSHUB_ROLL_HMAC_SECRET || 'local-dev-roll-hmac-secret-32chars';

const NEXT_PORT = 3105;
const NEXT_BASE = `http://127.0.0.1:${NEXT_PORT}`;

function makeScryptHash(plaintext) {
  const salt = randomBytes(16);
  const derived = scryptSync(plaintext.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 });
  return `$scrypt$16384$8$1$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { method: 'POST', body: '{}' });
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function runLocalSql(sql) {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_classhub', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: sql, encoding: 'utf8' }
  ).trim();
}

test('Phase 2B Next.js Route Handlers + Local Supabase Integration', async (t) => {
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
        CLASSHUB_ROLL_HMAC_SECRET: ROLL_HMAC_SECRET,
      },
      stdio: 'pipe',
    }
  );

  t.after(() => {
    nextProc.kill();
    try {
      runLocalSql(`
        DELETE FROM public.auth_rate_limits WHERE bucket_key LIKE 'ip:claim:%' OR bucket_key LIKE 'roll:claim:${termId}:%';
        DELETE FROM public.user_roles WHERE scope_section_id IN ('${secAId}', '${secBId}') OR user_id IN (SELECT id FROM auth.users WHERE email LIKE '%.${suffix}@college.edu');
        DELETE FROM public.student_section_enrollments WHERE academic_term_id = '${termId}';
        DELETE FROM public.students WHERE profile_id IN (SELECT id FROM auth.users WHERE email LIKE '%.${suffix}@college.edu');
        DELETE FROM public.allowed_roll_numbers WHERE academic_term_id = '${termId}';
        DELETE FROM public.faculty_invitations WHERE user_id IN (SELECT id FROM auth.users WHERE email LIKE '%.${suffix}@college.edu');
        DELETE FROM public.faculty_profiles WHERE employee_code LIKE 'EMP-2B-${suffix}%';
        DELETE FROM public.profiles WHERE id IN (SELECT id FROM auth.users WHERE email LIKE '%.${suffix}@college.edu');
        DELETE FROM public.sections WHERE id IN ('${secAId}', '${secBId}');
        DELETE FROM public.academic_terms WHERE id = '${termId}';
        DELETE FROM public.departments WHERE id = '${deptId}';
        DELETE FROM auth.users WHERE email LIKE '%.${suffix}@college.edu';
      `);
    } catch {
      // ignore cleanup errors if test aborted early
    }
  });

  await waitForHttp(`${NEXT_BASE}/api/auth/claim-roll`);

  const suffix = Date.now().toString().slice(-6);
  const deptId = randomUUID();
  const termId = randomUUID();
  const secAId = randomUUID();
  const secBId = randomUUID();
  const term = { id: termId };
  const secA = { id: secAId };
  const secB = { id: secBId };

  const regCode = 'SECRET-REG-2026';
  const rollCode = `2B-${suffix}-1`;
  const rollOtp = `2B-${suffix}-2`;
  const stuCodeEmail = `stu.code.${suffix}@college.edu`;
  const stuOtpEmail = `stu.otp.${suffix}@college.edu`;
  const adminEmail = `main.admin.${suffix}@college.edu`;
  const facEmail = `fac.${suffix}@college.edu`;
  const password = 'StrongPassword!12345';

  // Seed Main Admin Auth user via Auth Admin API
  const { data: adminAuth, error: adminAuthErr } = await admin.auth.admin.createUser({
    email: adminEmail,
    password,
    email_confirm: true,
  });
  assert.ifError(adminAuthErr);

  // Seed DB fixtures as postgres
  runLocalSql(`
    INSERT INTO public.departments (id, name, code)
    VALUES ('${deptId}', 'CSE Test ${suffix}', 'CSET-${suffix}');

    UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
    INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active)
    VALUES ('${termId}', 'Term ${suffix}', CURRENT_DATE - 30, CURRENT_DATE + 180, true);

    INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active)
    VALUES
      ('${secAId}', '${deptId}', '${termId}', 'Section A', 'a', true),
      ('${secBId}', '${deptId}', '${termId}', 'Section B', 'b', true);

    INSERT INTO public.profiles (id, display_name, status)
    VALUES ('${adminAuth.user.id}', 'Main Admin 2B', 'active');

    INSERT INTO public.user_roles (user_id, role, scope_section_id)
    VALUES ('${adminAuth.user.id}', 'main_admin', NULL);

    INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, registration_code_hash, code_expires_at, status)
    VALUES
      ('${rollCode}', '${secAId}', '${termId}', '${stuCodeEmail}', '${makeScryptHash(regCode)}', clock_timestamp() + interval '1 day', 'pending'),
      ('${rollOtp}', '${secBId}', '${termId}', '${stuOtpEmail}', NULL, NULL, 'pending');
  `);

  const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: adminSignIn, error: adminSignInErr } = await anonClient.auth.signInWithPassword({
    email: adminEmail,
    password,
  });
  assert.ifError(adminSignInErr);
  const adminJwt = adminSignIn.session.access_token;

  await t.test('POST /api/auth/claim-roll rejects unknown roll with generic 400 (no enumeration)', async () => {
    const res = await fetch(`${NEXT_BASE}/api/auth/claim-roll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({
        roll_number: 'NONEXISTENT-999',
        academic_term_id: term.id,
        display_name: 'Ghost',
        verification_method: 'registration_code',
        registration_code: 'WRONG',
        email: 'ghost@college.edu',
        password,
      }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.error, 'Unable to claim roll number with the provided details.');
  });

  let stuCodeUserId;
  await t.test('POST /api/auth/claim-roll succeeds with registration_code and creates student', async () => {
    const res = await fetch(`${NEXT_BASE}/api/auth/claim-roll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
      body: JSON.stringify({
        roll_number: rollCode,
        academic_term_id: term.id,
        display_name: 'Student Code',
        verification_method: 'registration_code',
        registration_code: regCode,
        email: stuCodeEmail,
        password,
      }),
    });
    assert.equal(res.status, 201);
    const json = await res.json();
    assert.ok(json.student_id);
    assert.equal(json.section_id, secA.id);

    const { data: st } = await admin.from('students').select('profile_id').eq('id', json.student_id).single();
    stuCodeUserId = st.profile_id;
  });

  await t.test('POST /api/auth/claim-roll succeeds with email_otp Bearer JWT', async () => {
    const { data: otpAuth, error: otpErr } = await admin.auth.admin.createUser({
      email: stuOtpEmail,
      password,
      email_confirm: true,
    });
    assert.ifError(otpErr);

    const { data: signInData } = await anonClient.auth.signInWithPassword({ email: stuOtpEmail, password });
    const res = await fetch(`${NEXT_BASE}/api/auth/claim-roll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${signInData.session.access_token}`,
        'x-forwarded-for': '10.0.0.3',
      },
      body: JSON.stringify({
        roll_number: rollOtp,
        academic_term_id: term.id,
        display_name: 'Student OTP',
        verification_method: 'email_otp',
      }),
    });
    assert.equal(res.status, 201);
    const json = await res.json();
    assert.equal(json.section_id, secB.id);
    assert.ok(otpAuth.user.id);
  });

  await t.test('POST /api/auth/claim-roll enforces rate limit 429 with Retry-After', async () => {
    const rateRoll = `RATE-${suffix}`;
    let lastRes;
    for (let i = 0; i < 6; i += 1) {
      lastRes = await fetch(`${NEXT_BASE}/api/auth/claim-roll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `10.0.1.${i}` },
        body: JSON.stringify({
          roll_number: rateRoll,
          academic_term_id: term.id,
          display_name: 'Rate Test',
          verification_method: 'registration_code',
          registration_code: 'BAD',
          email: 'rate@college.edu',
          password,
        }),
      });
    }
    assert.equal(lastRes.status, 429);
    assert.ok(Number(lastRes.headers.get('retry-after')) >= 1);
  });

  await t.test('POST /api/admin/faculty/provision + POST /api/auth/faculty/accept-invite', async () => {
    const unauth = await fetch(`${NEXT_BASE}/api/admin/faculty/provision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(unauth.status, 401);

    const provRes = await fetch(`${NEXT_BASE}/api/admin/faculty/provision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({
        email: facEmail,
        display_name: 'Prof 2B',
        employee_code: `EMP-2B-${suffix}`,
        invite_ttl_hours: 72,
        initial_status: 'pending',
      }),
    });
    assert.equal(provRes.status, 201);
    const provJson = await provRes.json();
    assert.equal(provJson.status, 'pending');

    // Set password on faculty user so we can sign in and test accept-invite
    await admin.auth.admin.updateUserById(provJson.user_id, { password, email_confirm: true });
    const { data: facSignIn } = await anonClient.auth.signInWithPassword({ email: facEmail, password });

    const accRes = await fetch(`${NEXT_BASE}/api/auth/faculty/accept-invite`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${facSignIn.session.access_token}` },
    });
    assert.equal(accRes.status, 200);
    const accJson = await accRes.json();
    assert.equal(accJson.faculty_profile_id, provJson.faculty_profile_id);
  });

  await t.test('POST /api/admin/cr/assign assigns CR Admin and enforces section isolation', async () => {
    const badRes = await fetch(`${NEXT_BASE}/api/admin/cr/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({ target_user_id: stuCodeUserId, section_id: secB.id }),
    });
    assert.equal(badRes.status, 403);

    const okRes = await fetch(`${NEXT_BASE}/api/admin/cr/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({ target_user_id: stuCodeUserId, section_id: secA.id }),
    });
    assert.equal(okRes.status, 201);
    const okJson = await okRes.json();
    assert.ok(okJson.role_id);
  });
});
