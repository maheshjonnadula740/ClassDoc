import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buildLearningMaterialPath, validateStorageFile } from '@classhub/api';
import {
  AuthError,
  getSupabaseAdmin,
  getSupabaseAnonKey,
  getSupabaseUrl,
  requireAuthenticatedUser,
} from '../../../../lib/server/auth';
import { createSupabaseServerClient } from '../../../../lib/supabase/server';

function hasAllowedMaterialMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
  }
  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45;
  }
  return false;
}

export async function POST(request: Request) {
  try {
    await requireAuthenticatedUser(request);
    const formData = await request.formData();
    const subjectId = String(formData.get('subject_id') ?? '').trim();
    const academicTermId = String(formData.get('academic_term_id') ?? '').trim();
    const materialId = String(formData.get('material_id') ?? '').trim();
    const file = formData.get('file');

    if (!subjectId || !academicTermId || !materialId || !(file instanceof File)) {
      return NextResponse.json(
        { error: 'subject_id, academic_term_id, material_id, and file are required.' },
        { status: 400 }
      );
    }

    const check = validateStorageFile('learning-materials', file.type, file.size);
    if (!check.ok) {
      return NextResponse.json({ error: check.error.message }, { status: 400 });
    }

    const buf = new Uint8Array(await file.arrayBuffer());
    if (!hasAllowedMaterialMagicBytes(buf, file.type)) {
      return NextResponse.json({ error: 'Invalid file signature for declared content type.' }, { status: 400 });
    }

    const authHeader = request.headers.get('authorization');
    const bearerJwt = authHeader?.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : null;
    const callerClient = bearerJwt
      ? createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
          global: { headers: { Authorization: `Bearer ${bearerJwt}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : await createSupabaseServerClient();

    const [{ data: isAdmin }, { data: isAssigned }, { data: canPublish }] = await Promise.all([
      callerClient.rpc('is_main_admin'),
      callerClient.rpc('is_assigned_faculty_for_subject', { p_subject_id: subjectId }),
      callerClient.rpc('has_faculty_permission', { p_perm: 'faculty.publish_materials' }),
    ]);

    if (!isAdmin && !(isAssigned && canPublish)) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    let objectPath: string;
    try {
      objectPath = buildLearningMaterialPath(subjectId, academicTermId, materialId, file.name);
    } catch {
      return NextResponse.json({ error: 'Invalid identifiers or filename.' }, { status: 400 });
    }

    const { error: uploadErr } = await getSupabaseAdmin().storage
      .from('learning-materials')
      .upload(objectPath, buf, { contentType: file.type, upsert: true });

    if (uploadErr) {
      return NextResponse.json({ error: 'Unable to upload learning material.' }, { status: 500 });
    }

    return NextResponse.json({ path: objectPath }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to upload learning material.' }, { status: 500 });
  }
}
