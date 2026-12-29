'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { claimRollSchema, type VerificationMethod } from '@classhub/shared';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

export function ClaimRollForm() {
  const [method, setMethod] = useState<VerificationMethod>('registration_code');
  const [rollNumber, setRollNumber] = useState('');
  const [academicTermId, setAcademicTermId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registrationCode, setRegistrationCode] = useState('');

  // OTP state for email_otp verification method
  const [otpUserEmail, setOtpUserEmail] = useState<string | null>(null);
  const [otpToken, setOtpToken] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ studentId: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      const supabase = createSupabaseBrowserClient();
      supabase.auth.getUser().then(({ data }) => {
        if (active && data.user?.email) {
          setOtpUserEmail(data.user.email);
        }
      });
    } catch {
      // ignore if env not configured during static render
    }
    return () => {
      active = false;
    };
  }, []);

  async function handleSendOtp() {
    setError(null);
    if (!email.trim()) {
      setError('Enter your institutional email first to receive an OTP.');
      return;
    }
    setOtpBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
      });
      if (otpError) {
        setError('Unable to send verification code. Please check your email and try again.');
        return;
      }
      setOtpSent(true);
    } catch {
      setError('Unable to send verification code right now.');
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleVerifyOtp() {
    setError(null);
    if (!email.trim() || !otpToken.trim()) {
      setError('Enter both your email and the 6-digit OTP code.');
      return;
    }
    setOtpBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otpToken.trim(),
        type: 'email',
      });
      if (verifyError || !data.user?.email) {
        setError('Invalid or expired OTP code.');
        return;
      }
      setOtpUserEmail(data.user.email);
    } catch {
      setError('Unable to verify OTP right now.');
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const payload =
      method === 'registration_code'
        ? {
            roll_number: rollNumber,
            academic_term_id: academicTermId,
            display_name: displayName,
            verification_method: method,
            registration_code: registrationCode,
            email,
            password,
          }
        : {
            roll_number: rollNumber,
            academic_term_id: academicTermId,
            display_name: displayName,
            verification_method: method,
          };

    const parsed = claimRollSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check all required fields.');
      return;
    }

    if (method === 'email_otp' && !otpUserEmail) {
      setError('Verify your institutional email via OTP before claiming your roll number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/claim-roll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });

      if (res.status === 429) {
        const retryAfter = res.headers.get('retry-after');
        setError(
          retryAfter
            ? `Too many attempts. Please wait ${retryAfter} seconds before trying again.`
            : 'Too many attempts. Please wait before trying again.'
        );
        return;
      }

      const json = (await res.json().catch(() => ({}))) as { student_id?: string; error?: string };
      if (!res.ok || !json.student_id) {
        setError(json.error ?? 'Unable to claim roll number with the provided details.');
        return;
      }

      setSuccessInfo({ studentId: json.student_id });
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (successInfo) {
    return (
      <div className="space-y-4 rounded-lg border border-emerald-800/70 bg-emerald-950/40 p-5">
        <h2 className="text-lg font-semibold text-emerald-200">Roll number claimed</h2>
        <p className="text-sm text-neutral-300">
          Your student account has been provisioned. You can now sign in to your workspace.
        </p>
        <div className="flex gap-3">
          <Link
            href={method === 'email_otp' ? '/student' : '/login'}
            className="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200"
          >
            {method === 'email_otp' ? 'Go to Student Workspace' : 'Continue to Sign in'}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-800/70 bg-red-950/50 px-3 py-2 text-sm text-red-200"
        >
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 rounded-md border border-neutral-800 bg-neutral-900 p-1">
        <button
          type="button"
          onClick={() => {
            setMethod('registration_code');
            setError(null);
          }}
          className={`rounded px-3 py-1.5 text-xs font-medium transition ${
            method === 'registration_code'
              ? 'bg-neutral-100 text-neutral-950'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          Registration Code
        </button>
        <button
          type="button"
          onClick={() => {
            setMethod('email_otp');
            setError(null);
          }}
          className={`rounded px-3 py-1.5 text-xs font-medium transition ${
            method === 'email_otp'
              ? 'bg-neutral-100 text-neutral-950'
              : 'text-neutral-300 hover:text-neutral-100'
          }`}
        >
          Institutional Email OTP
        </button>
      </div>

      {method === 'email_otp' ? (
        <div className="space-y-3 rounded-md border border-neutral-800 bg-neutral-900/60 p-3">
          {otpUserEmail ? (
            <p className="text-xs text-emerald-300">
              Verified session active for <span className="font-semibold">{otpUserEmail}</span>.
            </p>
          ) : (
            <>
              <p className="text-xs text-neutral-400">
                Verify your institutional email via one-time code before submitting the claim.
              </p>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@college.edu"
                  className="flex-1 rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
                />
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={otpBusy}
                  className="rounded-md border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-100 hover:bg-neutral-700 disabled:opacity-50"
                >
                  {otpSent ? 'Resend OTP' : 'Send OTP'}
                </button>
              </div>
              {otpSent ? (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={otpToken}
                    onChange={(e) => setOtpToken(e.target.value)}
                    placeholder="Enter OTP code"
                    className="flex-1 rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-100"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyOtp}
                    disabled={otpBusy}
                    className="rounded-md bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-neutral-200 disabled:opacity-50"
                  >
                    Verify
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="claim-roll-number" className="block text-sm font-medium text-neutral-200">
          Roll number
        </label>
        <input
          id="claim-roll-number"
          type="text"
          required
          value={rollNumber}
          onChange={(e) => setRollNumber(e.target.value)}
          placeholder="2A-101"
          className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="claim-term-id" className="block text-sm font-medium text-neutral-200">
          Academic term ID
        </label>
        <input
          id="claim-term-id"
          type="text"
          required
          value={academicTermId}
          onChange={(e) => setAcademicTermId(e.target.value)}
          placeholder="00000000-0000-0000-0000-000000000000"
          className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 font-mono text-xs text-neutral-100"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="claim-display-name" className="block text-sm font-medium text-neutral-200">
          Full name
        </label>
        <input
          id="claim-display-name"
          type="text"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Aarav Sharma"
          className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
        />
      </div>

      {method === 'registration_code' ? (
        <>
          <div className="space-y-1.5">
            <label htmlFor="claim-email" className="block text-sm font-medium text-neutral-200">
              Institutional email
            </label>
            <input
              id="claim-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@college.edu"
              className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="claim-code" className="block text-sm font-medium text-neutral-200">
              Registration code
            </label>
            <input
              id="claim-code"
              type="text"
              required
              value={registrationCode}
              onChange={(e) => setRegistrationCode(e.target.value)}
              className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="claim-password" className="block text-sm font-medium text-neutral-200">
              Create password (min 12 characters)
            </label>
            <input
              id="claim-password"
              type="password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100"
            />
          </div>
        </>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-50"
      >
        {submitting ? 'Submitting claim...' : 'Claim roll number'}
      </button>

      <p className="pt-2 text-center text-xs text-neutral-400">
        Already claimed?{' '}
        <Link href="/login" className="font-medium text-neutral-200 underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}
