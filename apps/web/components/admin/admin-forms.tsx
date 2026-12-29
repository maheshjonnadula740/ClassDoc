'use client';

import { useState, type FormEvent } from 'react';
import { assignCrSchema, provisionFacultySchema } from '@classhub/shared';

export function AdminProvisionForms() {
  // Provision Faculty state
  const [facEmail, setFacEmail] = useState('');
  const [facName, setFacName] = useState('');
  const [facCode, setFacCode] = useState('');
  const [facTtl, setFacTtl] = useState(72);
  const [facStatus, setFacStatus] = useState<'pending' | 'active'>('pending');
  const [facFeedback, setFacFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [facBusy, setFacBusy] = useState(false);

  // Assign CR Admin state
  const [crUserId, setCrUserId] = useState('');
  const [crSectionId, setCrSectionId] = useState('');
  const [crFeedback, setCrFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [crBusy, setCrBusy] = useState(false);

  async function handleProvisionFaculty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFacFeedback(null);

    const parsed = provisionFacultySchema.safeParse({
      email: facEmail,
      display_name: facName,
      employee_code: facCode,
      invite_ttl_hours: Number(facTtl),
      initial_status: facStatus,
    });
    if (!parsed.success) {
      setFacFeedback({ ok: false, text: parsed.error.issues[0]?.message ?? 'Invalid faculty input.' });
      return;
    }

    setFacBusy(true);
    try {
      const res = await fetch('/api/admin/faculty/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json().catch(() => ({}))) as {
        faculty_profile_id?: string;
        user_id?: string;
        error?: string;
      };
      if (!res.ok || !json.faculty_profile_id) {
        setFacFeedback({ ok: false, text: json.error ?? 'Failed to provision faculty.' });
        return;
      }
      setFacFeedback({
        ok: true,
        text: `Provisioned faculty (${json.faculty_profile_id}) for user ${json.user_id}.`,
      });
      setFacEmail('');
      setFacName('');
      setFacCode('');
    } catch {
      setFacFeedback({ ok: false, text: 'Request failed. Please try again.' });
    } finally {
      setFacBusy(false);
    }
  }

  async function handleAssignCr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCrFeedback(null);

    const parsed = assignCrSchema.safeParse({
      target_user_id: crUserId,
      section_id: crSectionId,
    });
    if (!parsed.success) {
      setCrFeedback({ ok: false, text: parsed.error.issues[0]?.message ?? 'Invalid CR assignment input.' });
      return;
    }

    setCrBusy(true);
    try {
      const res = await fetch('/api/admin/cr/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json().catch(() => ({}))) as { role_id?: string; error?: string };
      if (!res.ok || !json.role_id) {
        setCrFeedback({ ok: false, text: json.error ?? 'Failed to assign CR Admin.' });
        return;
      }
      setCrFeedback({ ok: true, text: `Assigned CR Admin role (${json.role_id}).` });
      setCrUserId('');
      setCrSectionId('');
    } catch {
      setCrFeedback({ ok: false, text: 'Request failed. Please try again.' });
    } finally {
      setCrBusy(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold text-neutral-100">Provision Faculty</h2>
        <p className="mt-1 text-xs text-neutral-400">
          Creates a faculty Auth user, profile, and invitation via <code>/api/admin/faculty/provision</code>.
        </p>

        <form onSubmit={handleProvisionFaculty} className="mt-4 space-y-3">
          {facFeedback ? (
            <div
              role="status"
              className={`rounded-md border px-3 py-2 text-xs ${
                facFeedback.ok
                  ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                  : 'border-red-800/70 bg-red-950/50 text-red-200'
              }`}
            >
              {facFeedback.text}
            </div>
          ) : null}

          <div>
            <label htmlFor="fac-email" className="block text-xs font-medium text-neutral-300">
              Email
            </label>
            <input
              id="fac-email"
              type="email"
              required
              value={facEmail}
              onChange={(e) => setFacEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
            />
          </div>

          <div>
            <label htmlFor="fac-name" className="block text-xs font-medium text-neutral-300">
              Display name
            </label>
            <input
              id="fac-name"
              type="text"
              required
              value={facName}
              onChange={(e) => setFacName(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fac-code" className="block text-xs font-medium text-neutral-300">
                Employee code
              </label>
              <input
                id="fac-code"
                type="text"
                required
                value={facCode}
                onChange={(e) => setFacCode(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
              />
            </div>

            <div>
              <label htmlFor="fac-ttl" className="block text-xs font-medium text-neutral-300">
                Invite TTL (hours)
              </label>
              <input
                id="fac-ttl"
                type="number"
                min={1}
                max={720}
                value={facTtl}
                onChange={(e) => setFacTtl(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fac-status" className="block text-xs font-medium text-neutral-300">
              Initial status
            </label>
            <select
              id="fac-status"
              value={facStatus}
              onChange={(e) => setFacStatus(e.target.value as 'pending' | 'active')}
              className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
            >
              <option value="pending">Pending (requires invite acceptance)</option>
              <option value="active">Active immediately</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={facBusy}
            className="w-full rounded-md bg-neutral-100 px-3 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-50"
          >
            {facBusy ? 'Provisioning...' : 'Provision faculty'}
          </button>
        </form>
      </section>

      <section className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold text-neutral-100">Assign CR Admin</h2>
        <p className="mt-1 text-xs text-neutral-400">
          Promotes an actively enrolled student to section CR Admin via <code>/api/admin/cr/assign</code>.
        </p>

        <form onSubmit={handleAssignCr} className="mt-4 space-y-3">
          {crFeedback ? (
            <div
              role="status"
              className={`rounded-md border px-3 py-2 text-xs ${
                crFeedback.ok
                  ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                  : 'border-red-800/70 bg-red-950/50 text-red-200'
              }`}
            >
              {crFeedback.text}
            </div>
          ) : null}

          <div>
            <label htmlFor="cr-user-id" className="block text-xs font-medium text-neutral-300">
              Target student user ID (UUID)
            </label>
            <input
              id="cr-user-id"
              type="text"
              required
              value={crUserId}
              onChange={(e) => setCrUserId(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 font-mono text-xs text-neutral-100"
            />
          </div>

          <div>
            <label htmlFor="cr-section-id" className="block text-xs font-medium text-neutral-300">
              Section ID (UUID)
            </label>
            <input
              id="cr-section-id"
              type="text"
              required
              value={crSectionId}
              onChange={(e) => setCrSectionId(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="mt-1 w-full rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 font-mono text-xs text-neutral-100"
            />
          </div>

          <button
            type="submit"
            disabled={crBusy}
            className="w-full rounded-md bg-neutral-100 px-3 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-50"
          >
            {crBusy ? 'Assigning...' : 'Assign CR Admin'}
          </button>
        </form>
      </section>
    </div>
  );
}
