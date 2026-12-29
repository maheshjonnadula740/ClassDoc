'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function AcceptInvitePanel() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleAccept() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/faculty/accept-invite', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as { faculty_profile_id?: string; error?: string };

      if (!res.ok || !json.faculty_profile_id) {
        if (res.status === 403) {
          setError('This invitation is expired, already processed, or your email is not yet confirmed.');
        } else if (res.status === 404) {
          setError('No pending faculty invitation was found for this account.');
        } else {
          setError(json.error ?? 'Unable to accept faculty invitation.');
        }
        return;
      }

      router.push('/faculty');
      router.refresh();
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-800/70 bg-red-950/50 px-3 py-2 text-sm text-red-200"
        >
          {error}
        </div>
      ) : null}

      <button
        type="button"
        onClick={handleAccept}
        disabled={submitting}
        className="w-full rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-50"
      >
        {submitting ? 'Activating faculty account...' : 'Accept invitation & activate account'}
      </button>
    </div>
  );
}
