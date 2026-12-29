import Link from 'next/link';
import { redirect } from 'next/navigation';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../components/auth/sign-out-button';
import { getActorDefaultPath, getCurrentActor } from '../../lib/server/auth';

export default async function AccountStatusPage() {
  const actor = await getCurrentActor();
  if (!actor) {
    redirect('/login');
  }

  if (actor.isActive) {
    redirect(getActorDefaultPath(actor));
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
        <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">{APP_NAME}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {actor.status === 'disabled' ? 'Account disabled' : 'Account pending activation'}
        </h1>

        {actor.status === 'disabled' ? (
          <p className="text-sm text-neutral-300">
            Your account has been disabled by an administrator. Contact your institution administrator for assistance.
          </p>
        ) : actor.hasPendingFacultyInvite ? (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">
              Your faculty invitation is pending acceptance. Complete activation to open your faculty workspace.
            </p>
            <Link
              href="/faculty/accept-invite"
              className="inline-block rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
            >
              Accept faculty invitation
            </Link>
          </div>
        ) : (
          <p className="text-sm text-neutral-300">
            Your account is not active yet. Please complete onboarding or contact an administrator.
          </p>
        )}

        <div className="pt-2">
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
