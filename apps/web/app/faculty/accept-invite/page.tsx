import Link from 'next/link';
import { APP_NAME } from '@classhub/shared';
import { AcceptInvitePanel } from '../../../components/auth/accept-invite-panel';
import { SignOutButton } from '../../../components/auth/sign-out-button';
import { getCurrentActor } from '../../../lib/server/auth';

export default async function FacultyAcceptInvitePage() {
  const actor = await getCurrentActor();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 shadow-sm">
        <div className="mb-6 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">{APP_NAME}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Faculty invitation</h1>
        </div>

        {!actor ? (
          <div className="space-y-4">
            <p className="text-sm text-neutral-300">
              Sign in with your invited institutional email to accept your faculty invitation.
            </p>
            <Link
              href="/login?next=/faculty/accept-invite"
              className="inline-block rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
            >
              Sign in to continue
            </Link>
          </div>
        ) : actor.isActive && actor.roles.some((r) => r.role === 'faculty') ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-300">Your faculty invitation has already been accepted.</p>
            <div className="flex items-center gap-3">
              <Link
                href="/faculty"
                className="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
              >
                Open Faculty Workspace
              </Link>
              <SignOutButton />
            </div>
          </div>
        ) : actor.status === 'disabled' ? (
          <div className="space-y-4">
            <p className="text-sm text-red-300">This account is disabled and cannot accept an invitation.</p>
            <SignOutButton />
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-neutral-300">
              Signed in as <span className="font-medium text-neutral-100">{actor.email ?? 'faculty member'}</span>.
              Confirm below to activate your faculty profile.
            </p>
            <AcceptInvitePanel />
            <div className="pt-2">
              <SignOutButton />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
