import { isSupabaseAuthEnabled } from '../config.mjs';
import { verifySupabaseAccessToken } from './auth-supabase.mjs';
import { isTidbConfigured, upsertUserFromSupabaseAuth } from './db-tidb.mjs';
import { rankOf } from '../rbac.mjs';

function parseCookieToken(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractBearerOrCookieToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return parseCookieToken(req, 'sb_access_token');
}

/**
 * Verifies a Supabase Auth access token (Auth source of truth) and resolves
 * the user's application record (role/rank/section) from TiDB when enabled.
 */
export async function resolveSupabaseUser(req) {
  if (!isSupabaseAuthEnabled()) return null;
  const token = extractBearerOrCookieToken(req);
  if (!token) return null;

  const authUser = await verifySupabaseAccessToken(token);
  if (!authUser?.id || !authUser?.email) return null;

  if (isTidbConfigured()) {
    const row = await upsertUserFromSupabaseAuth(authUser);
    return { ...row, rank: rankOf(row), auth_source: 'supabase+tidb' };
  }

  return {
    id: authUser.id,
    email: authUser.email,
    name: authUser.user_metadata?.name || authUser.email.split('@')[0].toUpperCase(),
    role: 'student',
    section_id: null,
    roll_number: authUser.email.split('@')[0].toUpperCase(),
    rank: rankOf('student'),
    auth_source: 'supabase',
  };
}
