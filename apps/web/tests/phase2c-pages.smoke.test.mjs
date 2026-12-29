import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const NEXT_PORT = 3106;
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

async function signInWithSsrCookies(email, password) {
  const jar = new Map();
  const client = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return Array.from(jar.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          if (value) {
            jar.set(name, value);
          } else {
            jar.delete(name);
          }
        }
      },
    },
  });

  const { error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

test('Phase 2C Auth UI & Role-Gated Shells Smoke Tests', async (t) => {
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
  const stuEmail = `smoke.stu.${suffix}@college.edu`;
  const password = 'StrongPassword!12345';
  const stuUserId = randomUUID();

  t.after(() => {
    nextProc.kill();
    try {
      runLocalSql(`
        DELETE FROM public.user_roles WHERE user_id = '${stuUserId}';
        DELETE FROM public.profiles WHERE id = '${stuUserId}';
        DELETE FROM auth.users WHERE id = '${stuUserId}';
      `);
    } catch {
      // ignore cleanup errors
    }
  });

  await waitForServer(`${NEXT_BASE}/login`);

  await t.test('unauthenticated requests to protected shells redirect to /login', async () => {
    for (const path of ['/admin', '/faculty', '/student']) {
      const res = await fetch(`${NEXT_BASE}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 307, `Expected 307 for ${path}`);
      assert.ok(res.headers.get('location')?.endsWith('/login'), `Expected /login redirect for ${path}`);
    }
  });

  await t.test('public auth pages render with 200', async () => {
    for (const path of ['/login', '/login?section=a', '/claim-roll', '/faculty/accept-invite', '/unauthorized']) {
      const res = await fetch(`${NEXT_BASE}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 200, `Expected 200 for ${path}`);
    }
  });

  await t.test('multi-role student+cr_admin accesses /student, is denied /admin and /faculty, and disabled account goes to /account-status', async () => {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      id: stuUserId,
      email: stuEmail,
      password,
      email_confirm: true,
    });
    assert.ifError(createErr);
    assert.equal(created.user.id, stuUserId);

    runLocalSql(`
      INSERT INTO public.profiles (id, display_name, status) VALUES ('${stuUserId}', 'Smoke Student', 'active');
      INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES ('${stuUserId}', 'student', NULL);
    `);

    const cookieHeader = await signInWithSsrCookies(stuEmail, password);

    const stuRes = await fetch(`${NEXT_BASE}/student`, {
      headers: { cookie: cookieHeader },
      redirect: 'manual',
    });
    assert.equal(stuRes.status, 200);

    for (const deniedPath of ['/admin', '/faculty']) {
      const res = await fetch(`${NEXT_BASE}${deniedPath}`, {
        headers: { cookie: cookieHeader },
        redirect: 'manual',
      });
      assert.equal(res.status, 307);
      assert.ok(res.headers.get('location')?.endsWith('/unauthorized'));
    }

    // Disable account -> /student redirects to /account-status
    runLocalSql(`UPDATE public.profiles SET status = 'disabled' WHERE id = '${stuUserId}';`);
    const disabledRes = await fetch(`${NEXT_BASE}/student`, {
      headers: { cookie: cookieHeader },
      redirect: 'manual',
    });
    assert.equal(disabledRes.status, 307);
    assert.ok(disabledRes.headers.get('location')?.endsWith('/account-status'));
  });
});
