'use client';

import { PASSWORD_RULES, type OtpChallengeView } from '@haas/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { OtpStep } from '@/components/otp';
import { Stepper } from '@/components/stepper';
import { Alert, Button, Field } from '@/components/ui';
import { useAuth } from '@/lib/auth-context';

export default function RegisterPage() {
  const { register, verifyOtp, resendOtp } = useAuth();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<OtpChallengeView | null>(null);
  const passwordOk = PASSWORD_RULES.every((r) => r.test(password));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const started = await register({ name: String(form.get('name')), email: String(form.get('email')), password });
      setChallenge(started.challenge);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    }
    setBusy(false);
  }

  if (challenge) {
    return (
      <AuthShell title="Check your email" subtitle="One more step to confirm the email is yours.">
        <Stepper current={0} />
        <OtpStep
          challenge={challenge}
          onVerify={async (id, code) => {
            await verifyOtp(id, code);
            router.push('/onboarding');
          }}
          onResend={resendOtp}
          onBack={() => setChallenge(null)}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create your account" subtitle="Students only. Wardens and admins are set up by the hostel office.">
      <Stepper current={0} />
      <form onSubmit={onSubmit} className="space-y-5">
        {error && <Alert>{error}</Alert>}
        <Field label="Full name" name="name" autoComplete="name" required minLength={2} maxLength={100} />
        <Field label="University email" name="email" type="email" autoComplete="email" required placeholder="you@bmu.edu.in" />
        <div>
          <Field
            label="Password"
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
        <Button type="submit" disabled={busy || !passwordOk} className="w-full">
          {busy ? 'Creating account…' : 'Continue'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-soft">
        Already registered?{' '}
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
