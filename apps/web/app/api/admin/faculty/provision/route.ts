import { NextResponse } from 'next/server';
import { provisionFacultySchema } from '@classhub/shared';
import { AuthError, getSupabaseAdmin, requireAuthenticatedUser } from '../../../../../lib/server/auth';

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuthenticatedUser(request);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = provisionFacultySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid faculty provisioning payload.' }, { status: 400 });
    }

    const body = parsed.data;
    const supabaseAdmin = getSupabaseAdmin();

    // Fast-fail admin check before creating an Auth user
    const [{ data: profile }, { data: adminRole }] = await Promise.all([
      supabaseAdmin.from('profiles').select('status').eq('id', actor.id).maybeSingle(),
      supabaseAdmin
        .from('user_roles')
        .select('id')
        .eq('user_id', actor.id)
        .eq('role', 'main_admin')
        .maybeSingle(),
    ]);

    if (!profile || profile.status !== 'active' || !adminRole) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: body.email,
      email_confirm: body.initial_status === 'active',
      app_metadata: { classhub_flow: 'faculty_invite' },
    });

    if (createError || !created.user) {
      return NextResponse.json({ error: 'Unable to create faculty Auth account.' }, { status: 400 });
    }

    const newUserId = created.user.id;

    const { data: facultyProfileId, error: rpcError } = await supabaseAdmin.rpc('provision_faculty_account', {
      p_actor_id: actor.id,
      p_user_id: newUserId,
      p_display_name: body.display_name,
      p_employee_code: body.employee_code,
      p_invite_ttl_hours: body.invite_ttl_hours,
      p_initial_status: body.initial_status,
    });

    if (rpcError || !facultyProfileId) {
      const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(newUserId);
      if (deleteErr) {
        await supabaseAdmin.rpc('enqueue_auth_reconciliation', {
          p_operation_id: null,
          p_user_id: newUserId,
          p_roll_id: null,
          p_claim_lock_token: null,
          p_kind: 'orphan_auth_cleanup',
          p_safe_error_code: 'faculty_provision_rollback_failed',
        });
      }

      if (rpcError?.code === '42501') {
        return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
      }
      if (rpcError?.code === '23505') {
        return NextResponse.json({ error: 'Faculty account or employee code already exists.' }, { status: 409 });
      }
      return NextResponse.json({ error: 'Unable to provision faculty account.' }, { status: 400 });
    }

    return NextResponse.json(
      {
        faculty_profile_id: facultyProfileId,
        user_id: newUserId,
        status: body.initial_status,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to provision faculty account.' }, { status: 500 });
  }
}
