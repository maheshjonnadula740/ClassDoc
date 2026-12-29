import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildSectionBrandingPath, validateStorageFile } from '@classhub/api';
import {
  AuthError,
  getSupabaseAdmin,
  getSupabaseAnonKey,
  getSupabaseUrl,
  requireAuthenticatedUser,
} from '../../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../../lib/supabase/server';

function hasImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export async function POST(request: Request) {
  try {
    await requireAuthenticatedUser(request);
    const formData = await request.formData();
    const sectionId = String(formData.get('section_id') ?? '').trim();
    const file = formData.get('file');

    if (!sectionId || !(file instanceof File)) {
      return NextResponse.json({ error: 'section_id and file are required.' }, { status: 400 });
    }

    const check = validateStorageFile('section-branding', file.type, file.size);
    if (!check.ok) {
      return NextResponse.json({ error: check.error.message }, { status: 400 });
    }

    const buf = new Uint8Array(await file.arrayBuffer());
    if (!hasImageMagicBytes(buf, file.type)) {
      return NextResponse.json({ error: 'Invalid image file signature.' }, { status: 400 });
    }

    const authHeader = request.headers.get('authorization');
    const bearerJwt = authHeader?.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : null;
    const callerClient = bearerJwt
      ? createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
          global: { headers: { Authorization: `Bearer ${bearerJwt}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : await createSupabaseServerClient();

    const [{ data: isAdmin }, { data: canManage }] = await Promise.all([
      callerClient.rpc('is_main_admin'),
      callerClient.rpc('has_section_permission', { p_section_id: sectionId, p_perm: 'section.manage_branding' }),
    ]);

    if (!isAdmin && !canManage) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    let objectPath: string;
    try {
      objectPath = buildSectionBrandingPath(sectionId, file.name);
    } catch {
      return NextResponse.json({ error: 'Invalid section_id or filename.' }, { status: 400 });
    }

    const { error: uploadErr } = await getSupabaseAdmin().storage
      .from('section-branding')
      .upload(objectPath, buf, { contentType: file.type, upsert: true });

    if (uploadErr) {
      return NextResponse.json({ error: 'Unable to upload branding asset.' }, { status: 500 });
    }

    return NextResponse.json({ path: objectPath }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to upload branding asset.' }, { status: 500 });
  }
}
