import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { claimRollSchema } from '@classhub/shared';
import {
  AuthError,
  computeRollHmac,
  enforceAuthRateLimit,
  extractClientIp,
  getSupabaseAdmin,
  requireAuthenticatedUser,
  verifyRegistrationCode,
} from '../../../../lib/server/auth';

interface ReservationRow {
  roll_id: string;
  claim_lock_token: string;
  claim_lock_expires_at: string;
  section_id: string;
  academic_term_id: string;
  expected_email: string | null;
  expected_phone_e164: string | null;
  registration_code_hash: string | null;
  code_expires_at: string | null;
}

const GENERIC_CLAIM_ERROR = 'Unable to claim roll number with the provided details.';

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = claimRollSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
  }

  const body = parsed.data;
  const supabaseAdmin = getSupabaseAdmin();

  try {
    const ip = extractClientIp(request);
    const ipBlocked = await enforceAuthRateLimit(`ip:claim:${ip}`, 10, 900, 900);
    if (ipBlocked) return ipBlocked;

    const rollBlocked = await enforceAuthRateLimit(
      `roll:claim:${body.academic_term_id}:${body.roll_number.toLowerCase()}`,
      5,
      900,
      900
    );
    if (rollBlocked) return rollBlocked;

    // For email_otp, verify caller's confirmed Auth session BEFORE acquiring a DB lock
    let otpUser: { id: string; email?: string; email_confirmed_at?: string } | null = null;
    if (body.verification_method === 'email_otp') {
      const { user } = await requireAuthenticatedUser(request);
      if (!user.email || !user.email_confirmed_at) {
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }
      otpUser = user;
    }

    const { data: reserveData, error: reserveError } = await supabaseAdmin.rpc('reserve_roll_number_claim', {
      p_roll_number: body.roll_number,
      p_academic_term_id: body.academic_term_id,
      p_ttl_seconds: 30,
    });

    if (reserveError) {
      return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
    }

    const reservation = (Array.isArray(reserveData) ? reserveData[0] : reserveData) as ReservationRow | undefined;
    if (!reservation) {
      return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
    }

    const releaseLock = async () => {
      await supabaseAdmin.rpc('release_roll_number_claim', {
        p_roll_id: reservation.roll_id,
        p_claim_lock_token: reservation.claim_lock_token,
      });
    };

    const operationId = randomUUID();
    const { error: enqueueError } = await supabaseAdmin.rpc('enqueue_auth_reconciliation', {
      p_operation_id: operationId,
      p_user_id: null,
      p_roll_id: reservation.roll_id,
      p_claim_lock_token: reservation.claim_lock_token,
      p_kind: 'claim_reconcile',
      p_safe_error_code: null,
    });

    if (enqueueError) {
      await releaseLock();
      return NextResponse.json({ error: 'Unable to process roll number claim.' }, { status: 500 });
    }

    let userId: string;
    let expectedCodeHash: string | null = null;

    if (body.verification_method === 'registration_code') {
      if (
        !reservation.registration_code_hash ||
        (reservation.code_expires_at && new Date(reservation.code_expires_at).getTime() <= Date.now())
      ) {
        await releaseLock();
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }

      const codeValid = await verifyRegistrationCode(body.registration_code!, reservation.registration_code_hash);
      if (!codeValid) {
        await releaseLock();
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }

      if (
        reservation.expected_email &&
        body.email!.toLowerCase() !== reservation.expected_email.toLowerCase()
      ) {
        await releaseLock();
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }

      const { data: createdUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: body.email!,
        password: body.password!,
        email_confirm: true,
        app_metadata: {
          classhub_flow: 'student_claim',
          classhub_op_id: operationId,
        },
      });

      if (createError || !createdUser.user) {
        await releaseLock();
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }

      userId = createdUser.user.id;
      expectedCodeHash = reservation.registration_code_hash;
    } else {
      if (
        !reservation.expected_email ||
        !otpUser?.email ||
        otpUser.email.toLowerCase() !== reservation.expected_email.toLowerCase()
      ) {
        await releaseLock();
        return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
      }
      userId = otpUser.id;
    }

    // Post-Auth creation: bind user_id to write-ahead intent, then finalize atomically.
    // On failure here, leave the claim_reconcile intent for the reconciliation worker.
    const { error: attachError } = await supabaseAdmin.rpc('attach_auth_user_to_claim_intent', {
      p_operation_id: operationId,
      p_user_id: userId,
    });

    if (attachError) {
      return NextResponse.json({ error: 'Unable to complete roll number claim.' }, { status: 500 });
    }

    const rollHmac = computeRollHmac(body.roll_number);
    const { data: studentId, error: finalizeError } = await supabaseAdmin.rpc('finalize_roll_number_claim', {
      p_roll_id: reservation.roll_id,
      p_claim_lock_token: reservation.claim_lock_token,
      p_user_id: userId,
      p_display_name: body.display_name,
      p_verification_method: body.verification_method,
      p_expected_code_hash: expectedCodeHash,
      p_roll_hmac: rollHmac,
    });

    if (finalizeError || !studentId) {
      return NextResponse.json({ error: GENERIC_CLAIM_ERROR }, { status: 400 });
    }

    return NextResponse.json(
      {
        student_id: studentId,
        section_id: reservation.section_id,
        academic_term_id: reservation.academic_term_id,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Unable to process roll number claim.' }, { status: 500 });
  }
}
