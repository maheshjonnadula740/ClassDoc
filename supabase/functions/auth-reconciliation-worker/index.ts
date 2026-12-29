import { createClient } from 'npm:@supabase/supabase-js@2';

interface ReconciliationRow {
  task_id: string;
  operation_id: string;
  user_id: string | null;
  roll_id: string | null;
  lease_token: string | null;
  should_delete_auth_user: boolean;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function sanitizeErrorCode(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'auth_delete_failed';
}

function isAuthUserNotFound(error: { status?: number; message?: string } | null): boolean {
  if (!error) return false;
  if (error.status === 404) return true;
  return /not\s*found/i.test(error.message ?? '');
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const workerSecret = Deno.env.get('CLASSHUB_WORKER_SECRET');

  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Worker misconfigured' }, { status: 500 });
  }

  const headerSecret = req.headers.get('x-worker-secret') ?? '';
  const authHeader = req.headers.get('authorization') ?? '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  const authorizedByWorkerSecret = Boolean(workerSecret && headerSecret && constantTimeEqual(headerSecret, workerSecret));
  const authorizedByServiceRole = Boolean(bearerToken && constantTimeEqual(bearerToken, serviceRoleKey));

  if (!authorizedByWorkerSecret && !authorizedByServiceRole) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  // Step 1: Discover orphaned Auth users outside active flows/grace periods
  const { data: discoveredData, error: discoverErr } = await supabaseAdmin.rpc('discover_orphaned_auth_users', {
    p_grace_minutes: 10,
    p_limit: 50,
  });
  if (discoverErr) {
    return Response.json({ error: 'Orphan discovery failed' }, { status: 500 });
  }
  const discovered = typeof discoveredData === 'number' ? discoveredData : 0;

  // Step 2: Claim pending/expired reconciliation tasks
  const { data: claimedRows, error: claimErr } = await supabaseAdmin.rpc('process_auth_reconciliation_step', {
    p_action: 'claim',
    p_task_id: null,
    p_lease_token: null,
    p_limit: 20,
    p_lease_seconds: 120,
    p_retry_delay_seconds: 60,
    p_safe_error_code: null,
  });
  if (claimErr) {
    return Response.json({ error: 'Reconciliation claim failed' }, { status: 500 });
  }

  const rows = (Array.isArray(claimedRows) ? claimedRows : []) as ReconciliationRow[];
  let completed = 0;
  let failed = 0;

  // Step 3: Process each row authorized for Auth deletion
  for (const row of rows) {
    if (!row.should_delete_auth_user || !row.user_id || !row.lease_token) {
      continue;
    }

    const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(row.user_id);
    if (!deleteErr || isAuthUserNotFound(deleteErr)) {
      const { error: completeErr } = await supabaseAdmin.rpc('process_auth_reconciliation_step', {
        p_action: 'complete',
        p_task_id: row.task_id,
        p_lease_token: row.lease_token,
      });
      if (!completeErr) {
        completed += 1;
      } else {
        failed += 1;
      }
    } else {
      await supabaseAdmin.rpc('process_auth_reconciliation_step', {
        p_action: 'fail',
        p_task_id: row.task_id,
        p_lease_token: row.lease_token,
        p_retry_delay_seconds: 60,
        p_safe_error_code: sanitizeErrorCode(deleteErr.message ?? 'auth_delete_failed'),
      });
      failed += 1;
    }
  }

  // Step 4: Clean up expired rate-limit buckets
  const { data: cleanedData, error: cleanupErr } = await supabaseAdmin.rpc('cleanup_expired_auth_rate_limits', {
    p_retention_hours: 24,
  });
  if (cleanupErr) {
    return Response.json({ error: 'Rate limit cleanup failed' }, { status: 500 });
  }
  const rateLimitsCleaned = typeof cleanedData === 'number' ? cleanedData : 0;

  return Response.json({
    discovered,
    processed: rows.length,
    completed,
    failed,
    rate_limits_cleaned: rateLimitsCleaned,
  });
});
