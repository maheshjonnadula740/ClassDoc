import { NextResponse } from 'next/server';
import { assignCrSchema } from '@classhub/shared';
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

    const parsed = assignCrSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid CR assignment payload.' }, { status: 400 });
    }

    const body = parsed.data;
    const supabaseAdmin = getSupabaseAdmin();

    const { data: roleId, error } = await supabaseAdmin.rpc('assign_cr_admin', {
      p_actor_id: actor.id,
      p_target_user_id: body.target_user_id,
      p_section_id: body.section_id,
    });

    if (error || !roleId) {
      if (error?.code === '42501') {
        return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
      }
      if (error?.code === '23505') {
        return NextResponse.json({ error: 'CR Admin already assigned for this section.' }, { status: 409 });
      }
      return NextResponse.json({ error: 'Unable to assign CR Admin.' }, { status: 400 });
    }

    return NextResponse.json({ role_id: roleId }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to assign CR Admin.' }, { status: 500 });
  }
}
