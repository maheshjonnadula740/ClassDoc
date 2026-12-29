import 'server-only';
import { createServerClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import { getSupabaseAdmin, getSupabaseAnonKey, getSupabaseUrl } from './supabase-admin';

export class AuthError extends Error {
  readonly status: number;

  constructor(message = 'Authentication required', status = 401) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

function parseCookieHeader(cookieHeader: string | null): Array<{ name: string; value: string }> {
  if (!cookieHeader) {
    return [];
  }
  return cookieHeader
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return null;
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      return name ? { name, value } : null;
    })
    .filter((entry): entry is { name: string; value: string } => entry !== null);
}

/**
 * Validates the caller's Supabase JWT from either:
 * 1) `Authorization: Bearer <jwt>` (Expo mobile / API clients)
 * 2) SSR session cookies (Next.js web)
 */
export async function requireAuthenticatedUser(request: Request): Promise<{ user: User }> {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const jwt = authHeader.slice(7).trim();
    if (!jwt) {
      throw new AuthError('Missing bearer token', 401);
    }
    const { data, error } = await getSupabaseAdmin().auth.getUser(jwt);
    if (error || !data.user) {
      throw new AuthError('Invalid or expired session', 401);
    }
    return { user: data.user };
  }

  const parsedCookies = parseCookieHeader(request.headers.get('cookie'));
  if (parsedCookies.length === 0) {
    throw new AuthError('Authentication required', 401);
  }

  const ssrClient = createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll() {
        return parsedCookies;
      },
      setAll() {
        // Route handlers validating existing cookies do not mutate cookies here
      },
    },
  });

  const { data, error } = await ssrClient.auth.getUser();
  if (error || !data.user) {
    throw new AuthError('Invalid or expired session', 401);
  }

  return { user: data.user };
}
