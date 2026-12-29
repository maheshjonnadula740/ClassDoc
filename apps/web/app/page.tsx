import Link from 'next/link';
import { redirect } from 'next/navigation';
import { APP_NAME } from '@classhub/shared';
import { getActorDefaultPath, getCurrentActor } from '../lib/server/auth';

export default async function HomePage() {
  const actor = await getCurrentActor();
  if (actor) {
    redirect(getActorDefaultPath(actor));
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 px-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="text-sm text-neutral-400">
          Academic portal for students, class representatives, faculty, and administration.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/login"
          className="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
        >
          Sign in
        </Link>
        <Link
          href="/claim-roll"
          className="rounded-md border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm font-medium text-neutral-100 transition hover:bg-neutral-800"
        >
          Claim student roll number
        </Link>
      </div>
    </main>
  );
}
