import Link from 'next/link';
import { APP_NAME } from '@classhub/shared';
import { SignOutButton } from '../../components/auth/sign-out-button';

export default function UnauthorizedPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
        <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">{APP_NAME}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Access denied</h1>
        <p className="text-sm text-neutral-300">
          You do not have permission to view this workspace.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <Link
            href="/"
            className="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
          >
            Go to my workspace
          </Link>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
