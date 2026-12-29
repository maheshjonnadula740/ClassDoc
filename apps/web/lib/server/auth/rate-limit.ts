import 'server-only';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from './supabase-admin';

interface RateLimitRow {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

/**
 * Calls `public.check_and_increment_auth_rate_limit` and returns a `429` NextResponse
 * with `Retry-After` if the bucket is currently blocked, or `null` if allowed.
 */
export async function enforceAuthRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
  lockoutSeconds: number
): Promise<Response | null> {
  const { data, error } = await getSupabaseAdmin().rpc('check_and_increment_auth_rate_limit', {
    p_bucket_key: bucketKey,
    p_max_attempts: maxAttempts,
    p_window_seconds: windowSeconds,
    p_lockout_seconds: lockoutSeconds,
  });

  if (error) {
    throw new Error('Rate limit check failed');
  }

  const row = (Array.isArray(data) ? data[0] : data) as RateLimitRow | undefined;
  if (!row) {
    throw new Error('Rate limit check returned empty result');
  }

  if (!row.allowed) {
    const retryAfter = Math.max(1, row.retry_after_seconds || lockoutSeconds);
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfter),
        },
      }
    );
  }

  return null;
}
