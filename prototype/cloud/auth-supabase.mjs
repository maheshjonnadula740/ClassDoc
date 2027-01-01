import { config, isSupabaseAuthEnabled } from '../config.mjs';

/**
 * Real Supabase Auth + OAuth adapter using standard HTTP (zero SDK bloat).
 * Active whenever SUPABASE_URL and SUPABASE_ANON_KEY are set in prototype/.env.
 */

export function isAllowedCollegeEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const domain = config.allowedEmailDomain;
  if (!domain) return false;
  return normalized.endsWith(`@${domain}`) && normalized.indexOf('@') > 0;
}

export function extractRollFromEmail(email) {
  const normalized = String(email || '').trim();
  const at = normalized.indexOf('@');
  return at > 0 ? normalized.slice(0, at).toUpperCase() : null;
}

export function buildOAuthUrl(provider, redirectTo) {
  if (!isSupabaseAuthEnabled()) return null;
  if (!config.oauthProviders.includes(provider)) return null;
  const params = new URLSearchParams({ provider, redirect_to: redirectTo });
  return `${config.supabaseUrl}/auth/v1/authorize?${params.toString()}`;
}

export async function signUpWithPassword(email, password, profile = {}) {
  if (!isSupabaseAuthEnabled()) {
    throw new Error('Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in prototype/.env.');
  }
  if (!isAllowedCollegeEmail(email)) {
    throw new Error(`Only @${config.allowedEmailDomain} email addresses are allowed to sign up.`);
  }
  const cleanName = String(profile.name || '').trim();
  const cleanSection = ['a', 'b', 'c'].includes(String(profile.section_slug || '').toLowerCase())
    ? String(profile.section_slug).toLowerCase()
    : null;
  const res = await fetch(`${config.supabaseUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify({
      email: String(email).trim().toLowerCase(),
      password,
      data: {
        name: cleanName || extractRollFromEmail(email),
        roll_number: extractRollFromEmail(email),
        section_slug: cleanSection,
      },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.msg || data.message || data.error_description || data.error || `Signup failed (${res.status}).`);
  }
  return data;
}

export async function signInWithPassword(email, password) {
  if (!isSupabaseAuthEnabled()) {
    throw new Error('Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in prototype/.env.');
  }
  const res = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.msg || data.message || data.error_description || data.error || `Invalid email or password (${res.status}).`);
  }
  return data; // { access_token, refresh_token, expires_in, user }
}

export async function verifySupabaseAccessToken(accessToken) {
  if (!isSupabaseAuthEnabled() || !accessToken) return null;
  const res = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) return null;
  return res.json();
}

export function supabaseCookieHeader(accessToken, maxAgeSeconds = 3600, secure = false) {
  const sec = secure ? '; Secure' : '';
  return `sb_access_token=${encodeURIComponent(accessToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${sec}`;
}

export function clearSupabaseCookieHeader(secure = false) {
  const sec = secure ? '; Secure' : '';
  return `sb_access_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`;
}
