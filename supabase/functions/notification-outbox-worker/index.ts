import { createClient } from 'npm:@supabase/supabase-js@2';

interface OutboxRow {
  id: string;
  event_type: string;
  idempotency_key: string;
  payload: Record<string, unknown>;
  status: string;
  attempts: number;
  max_attempts: number;
  claim_token: string | null;
  locked_until: string | null;
}

interface DeliveryResult {
  ok: boolean;
  error?: string;
}

interface PushTransport {
  readonly mode: 'dry_run';
  send(job: OutboxRow): Promise<DeliveryResult>;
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

function createDryRunTransport(): PushTransport {
  return {
    mode: 'dry_run',
    async send(job: OutboxRow): Promise<DeliveryResult> {
      const title = job.payload?.title;
      const body = job.payload?.body;
      if (typeof title !== 'string' || title.trim().length === 0 || typeof body !== 'string' || body.trim().length === 0) {
        return { ok: false, error: 'invalid_notification_payload' };
      }
      console.log(
        JSON.stringify({
          adapter: 'dry_run',
          job_id: job.id,
          event_type: job.event_type,
          idempotency_key: job.idempotency_key,
          attempt: job.attempts,
        })
      );
      return { ok: true };
    },
  };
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

  // Sweep any expired max-attempt processing jobs to dead_letter first
  await supabaseAdmin.rpc('dead_letter_expired_outbox_jobs');

  const { data: claimedData, error: claimErr } = await supabaseAdmin.rpc('claim_notification_outbox_jobs', {
    p_limit: 20,
    p_lease_seconds: 120,
  });

  if (claimErr) {
    return Response.json({ error: 'Failed to claim outbox jobs' }, { status: 500 });
  }

  const jobs = (Array.isArray(claimedData) ? claimedData : []) as OutboxRow[];
  const transport = createDryRunTransport();

  let sent = 0;
  let retried = 0;
  let failed = 0;

  for (const job of jobs) {
    if (!job.claim_token) {
      failed += 1;
      continue;
    }

    // Respect user notification preferences if user_id is specified
    const targetUserId = typeof job.payload?.user_id === 'string' ? job.payload.user_id : null;
    if (targetUserId) {
      const { data: prefs } = await supabaseAdmin
        .from('user_notification_preferences')
        .select('push_enabled, muted_types')
        .eq('user_id', targetUserId)
        .maybeSingle();

      const mutedTypes = Array.isArray(prefs?.muted_types) ? (prefs.muted_types as string[]) : [];
      if (prefs && (!prefs.push_enabled || mutedTypes.includes(job.event_type))) {
        const { data: completed } = await supabaseAdmin.rpc('complete_notification_outbox_job', {
          p_job_id: job.id,
          p_claim_token: job.claim_token,
        });
        if (completed) sent += 1;
        else failed += 1;
        continue;
      }
    }

    const result = await transport.send(job);
    if (result.ok) {
      const { data: completed } = await supabaseAdmin.rpc('complete_notification_outbox_job', {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
      });
      if (completed) {
        sent += 1;
      } else {
        failed += 1;
      }
    } else {
      const { data: failRecorded } = await supabaseAdmin.rpc('fail_notification_outbox_job', {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
        p_error: result.error ?? 'delivery_failed',
        p_retry_delay_seconds: 60,
      });
      if (failRecorded && job.attempts < job.max_attempts) {
        retried += 1;
      } else {
        failed += 1;
      }
    }
  }

  return Response.json({
    mode: transport.mode,
    claimed: jobs.length,
    sent,
    retried,
    failed,
  });
});
