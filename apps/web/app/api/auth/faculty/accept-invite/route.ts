import { NextResponse } from 'next/server';
import { AuthError, getSupabaseAdmin, requireAuthenticatedUser } from '../../../../../lib/server/auth';

export async function POST(request: Request) {
  try {
    const { user } = await requireAuthenticatedUser(request);
    const supabaseAdmin = getSupabaseAdmin();

    const { data: facultyProfileId, error } = await supabaseAdmin.rpc('accept_faculty_invitation', {
      p_user_id: user.id,
    });

    if (error || !facultyProfileId) {
      if (error?.code === '42501') {
        return NextResponse.json({ error: 'Invitation cannot be accepted.' }, { status: 403 });
      }
      if (error?.code === 'P0001') {
        return NextResponse.json({ error: 'Invitation not found.' }, { status: 404 });
      }
      return NextResponse.json({ error: 'Unable to accept faculty invitation.' }, { status: 400 });
    }

    return NextResponse.json({ faculty_profile_id: facultyProfileId }, { status: 200 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to accept faculty invitation.' }, { status: 500 });
  }
}
