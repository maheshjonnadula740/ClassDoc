import 'server-only';
import { redirect } from 'next/navigation';
import { getDefaultWorkspacePath, type AppRole, type UserStatus } from '../../auth/routing';
import { createSupabaseServerClient } from '../../supabase/server';
import { getSupabaseAdmin } from './supabase-admin';

export interface ActorRole {
  role: AppRole;
  scopeSectionId: string | null;
}

export interface ActorContext {
  userId: string;
  email: string | null;
  displayName: string | null;
  status: UserStatus | 'missing';
  roles: ActorRole[];
  isActive: boolean;
  hasPendingFacultyInvite: boolean;
}

/**
 * Verifies the current SSR user via `supabase.auth.getUser()` (never `getSession()`),
 * then loads live `public.profiles` and `public.user_roles` state.
 */
export async function getCurrentActor(): Promise<ActorContext | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    return null;
  }

  const user = data.user;
  const admin = getSupabaseAdmin();

  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    admin.from('profiles').select('display_name, status').eq('id', user.id).maybeSingle(),
    admin.from('user_roles').select('role, scope_section_id').eq('user_id', user.id),
  ]);

  if (!profile) {
    return {
      userId: user.id,
      email: user.email ?? null,
      displayName: null,
      status: 'missing',
      roles: [],
      isActive: false,
      hasPendingFacultyInvite: false,
    };
  }

  const status = profile.status as UserStatus;
  const roles: ActorRole[] = (roleRows ?? []).map((row) => ({
    role: row.role as AppRole,
    scopeSectionId: (row.scope_section_id as string | null) ?? null,
  }));

  const isActive = status === 'active';
  const hasPendingFacultyInvite = status === 'pending' && roles.some((r) => r.role === 'faculty');

  return {
    userId: user.id,
    email: user.email ?? null,
    displayName: (profile.display_name as string) ?? null,
    status,
    roles,
    isActive,
    hasPendingFacultyInvite,
  };
}

/**
 * Server-component guard enforcing authenticated, active status, and role membership.
 * Redirects unauthenticated or missing-profile users to `/login`,
 * pending/disabled users to `/account-status`, and unauthorized roles to `/unauthorized`.
 */
export async function requireActorRole(allowedRoles: readonly AppRole[]): Promise<ActorContext> {
  const actor = await getCurrentActor();

  if (!actor || actor.status === 'missing') {
    redirect('/login');
  }

  if (!actor.isActive) {
    redirect('/account-status');
  }

  const actorRoleNames = actor.roles.map((r) => r.role);
  const authorized = allowedRoles.some((allowed) => actorRoleNames.includes(allowed));
  if (!authorized) {
    redirect('/unauthorized');
  }

  return actor;
}

export function getActorDefaultPath(actor: ActorContext): string {
  if (!actor.isActive) {
    return actor.status === 'missing' ? '/login' : '/account-status';
  }
  return getDefaultWorkspacePath(actor.roles.map((r) => r.role));
}
