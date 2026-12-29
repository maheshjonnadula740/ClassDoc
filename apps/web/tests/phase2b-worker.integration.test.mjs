import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const WORKER_URL = `${SUPABASE_URL}/functions/v1/auth-reconciliation-worker`;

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

test('Supabase Edge Function auth-reconciliation-worker integration', async (t) => {
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const serveProc = spawn(
    'corepack',
    ['pnpm', 'exec', 'supabase', 'functions', 'serve', 'auth-reconciliation-worker', '--no-verify-jwt'],
    {
      cwd: new URL('../../..', import.meta.url),
      shell: true,
      stdio: 'pipe',
    }
  );

  t.after(() => {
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
  });

  await waitForWorker(WORKER_URL);

  // 1. Unauthorized call rejected
  const unauthRes = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { 'x-worker-secret': 'wrong-secret' },
  });
  assert.equal(unauthRes.status, 401);

  // 2. Seed an aged orphan Auth user (> 10 min old)
  const orphanEmail = `orphan.worker.${Date.now()}@college.edu`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: orphanEmail,
    password: 'StrongPassword!12345',
    email_confirm: true,
    app_metadata: { classhub_flow: 'student_claim' },
  });
  assert.ifError(createErr);

  runLocalSql(`
    UPDATE auth.users
    SET created_at = clock_timestamp() - interval '20 minutes'
    WHERE id = '${created.user.id}';
  `);

  // 3. First worker run discovers the orphan and enqueues orphan_auth_cleanup (created_at = now())
  const res1 = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
  });
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.ok(body1.discovered >= 1);
  assert.equal(typeof body1.processed, 'number');
  assert.equal(typeof body1.completed, 'number');
  assert.equal(typeof body1.failed, 'number');
  assert.equal(typeof body1.rate_limits_cleaned, 'number');

  // 4. Backdate queue row > 2 minutes so worker claims, deletes Auth user, and completes
  runLocalSql(`
    UPDATE public.auth_reconciliation_queue
    SET created_at = clock_timestamp() - interval '5 minutes'
    WHERE user_id = '${created.user.id}' AND kind = 'orphan_auth_cleanup';
  `);

  const res2 = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
  });
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.ok(body2.completed >= 1);

  const authCount = runLocalSql(`SELECT count(*)::int FROM auth.users WHERE id = '${created.user.id}';`);
  const fenceCount = runLocalSql(`SELECT count(*)::int FROM public.auth_cleanup_fences WHERE user_id = '${created.user.id}';`);
  assert.equal(authCount, '0');
  assert.equal(fenceCount, '0');
});
