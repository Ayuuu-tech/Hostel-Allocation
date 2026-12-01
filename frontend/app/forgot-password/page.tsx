'use client';

import { OTP_LENGTH, PASSWORD_RULES, type ForgotPasswordResponse, type ResetPasswordResponse } from '@haas/shared';
import Link from 'next/link';
import { useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { OtpInput, useSecondsUntil } from '@/components/otp';
import { Alert, Button, ButtonLink, Field } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type Step = { at: 'email' } | { at: 'reset'; email: string; resendAvailableAt: string } | { at: 'done'; result: ResetPasswordResponse };

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>({ at: 'email' });
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const wait = useSecondsUntil(step.at === 'reset' ? step.resendAvailableAt : null);
  const passwordOk = PASSWORD_RULES.every((r) => r.test(password));

  const sendCode = (email: string) => api<ForgotPasswordResponse>('/auth/password/forgot', { method: 'POST', body: { email } });

  async function requestCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setBusy(true);
    setError('');
    try {
      const res = await sendCode(email);
      setStep({ at: 'reset', email, resendAvailableAt: res.resendAvailableAt });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the code');
    }
    setBusy(false);
  }

  async function resend() {
    if (step.at !== 'reset') return;
    setError('');
    try {
      const res = await sendCode(step.email);
      setStep({ ...step, resendAvailableAt: res.resendAvailableAt });
      setCode('');
      setNotice('If the account exists, a new code is on its way. The old one no longer works.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the code');
    }
  }

  async function resetPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step.at !== 'reset') return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api<ResetPasswordResponse>('/auth/password/reset', { method: 'POST', body: { email: step.email, code, password } });
      setStep({ at: 'done', result });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset the password');
      if (err instanceof ApiError && err.code?.startsWith('OTP_')) setCode('');
    }
    setBusy(false);
  }

  if (step.at === 'done') {
    return (
      <AuthShell title="Password changed" subtitle="You've been signed out on every device.">
        <div className="space-y-5">
          <Alert tone={step.result.locked ? 'warning' : 'info'}>{step.result.message}</Alert>
          <ButtonLink href="/login" className="w-full">
            Go to sign in
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }

  if (step.at === 'reset') {
    return (
      <AuthShell title="Set a new password" subtitle={`Enter the code sent to ${step.email} and choose a new password.`}>
        <form onSubmit={resetPassword} className="space-y-5">
          {error && <Alert>{error}</Alert>}
          {notice && <Alert tone="info">{notice}</Alert>}
          <div>
            <span className="mb-1.5 block text-sm font-medium">6-digit code</span>
            <OtpInput value={code} onChange={setCode} disabled={busy} />
          </div>
          <div>
            <Field
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <ul className="mt-2 grid grid-cols-2 gap-1 text-xs">
              {PASSWORD_RULES.map((r) => (
                <li key={r.label} className={r.test(password) ? 'text-success' : 'text-ink-soft'}>
                  {r.test(password) ? '✓' : '○'} {r.label}
                </li>
              ))}
            </ul>
          </div>
          <Button type="submit" disabled={busy || code.length !== OTP_LENGTH || !passwordOk} className="w-full">
            {busy ? 'Saving…' : 'Change password'}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <button
              type="button"
              onClick={() => {
                setStep({ at: 'email' });
                setError('');
                setNotice('');
                setCode('');
              }}
              className="font-medium text-ink-soft hover:text-ink"
            >
              ← Use a different email
            </button>
            <button type="button" onClick={resend} disabled={wait > 0} className="font-semibold text-primary hover:underline disabled:cursor-default disabled:font-medium disabled:text-ink-soft disabled:no-underline">
              {wait > 0 ? `Resend code in ${wait} s` : 'Resend code'}
            </button>
          </div>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Forgot your password?" subtitle="We'll email you a code to set a new one.">
      <form onSubmit={requestCode} className="space-y-5">
        {error && <Alert>{error}</Alert>}
        <Field label="University email" name="email" type="email" autoComplete="email" required placeholder="you@bmu.edu.in" />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Sending…' : 'Send code'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-soft">
        Remembered it?{' '}
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
