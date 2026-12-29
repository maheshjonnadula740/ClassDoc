import { APP_NAME } from '@classhub/shared';
import { ClaimRollForm } from '../../components/auth/claim-roll-form';

export default function ClaimRollPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 shadow-sm">
        <div className="mb-6 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">{APP_NAME}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Claim student roll number</h1>
          <p className="text-sm text-neutral-400">
            Activate your student account using your registration code or verified institutional email OTP.
          </p>
        </div>

        <ClaimRollForm />
      </div>
    </main>
  );
}
