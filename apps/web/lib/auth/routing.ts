export type AppRole = 'main_admin' | 'cr_admin' | 'faculty' | 'student';
export type UserStatus = 'pending' | 'active' | 'disabled';

/**
 * Validates a post-login redirect target (`?next=`).
 * Only relative paths starting with a single `/` are accepted.
 * Rejects protocol-relative `//`, backslashes `/\`, schemes, and control chars.
 */
export function sanitizeRedirectPath(nextParam: string | null | undefined): string | null {
  if (!nextParam) return null;
  const trimmed = nextParam.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
  if (/^\/[^/]*:/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Returns the highest-appropriate workspace path for a user's roles.
 */
export function getDefaultWorkspacePath(roles: readonly AppRole[]): string {
  if (roles.includes('main_admin')) return '/admin';
  if (roles.includes('faculty')) return '/faculty';
  if (roles.includes('student') || roles.includes('cr_admin')) return '/student';
  return '/account-status';
}
