'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { OtpChallengeView } from '@haas/shared';
import { useEffect, useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { OtpStep } from '@/components/otp';
import { Alert, Button, Field } from '@/components/ui';
import { useAuth } from '@/lib/auth-context';

export default function LoginPage() {
  const { login, user, verifyOtp, resendOtp } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<OtpChallengeView | null>(null);

  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await login(String(form.get('email')), String(form.get('password')));
      if ('otpRequired' in result) {
        setChallenge(result.challenge);
        setBusy(false);
        return;
      }
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
      setBusy(false);
    }
  }

  if (challenge) {
    const signup = challenge.purpose === 'signup';
    return (
      <AuthShell
        title="Check your email"
        subtitle={signup ? 'Confirm your email to finish creating your account.' : 'We sent you a sign-in code to make sure it’s you.'}
      >
        <OtpStep
          challenge={challenge}
          onVerify={async (id, code, trust) => {
            await verifyOtp(id, code, trust);
            router.push(signup ? '/onboarding' : '/dashboard');
          }}
          onResend={resendOtp}
          onBack={() => setChallenge(null)}
          backLabel="Back to sign in"
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in with your university email.">
      <form onSubmit={onSubmit} className="space-y-5">
        {error && <Alert>{error}</Alert>}
        <Field label="Email" name="email" type="email" autoComplete="email" required placeholder="you@bmu.edu.in" />
        <div>
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          <Link href="/forgot-password" className="mt-1.5 inline-block text-sm font-medium text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-soft">
        New student?{' '}
        <Link href="/register" className="font-semibold text-primary hover:underline">
          Create your account
        </Link>
      </p>
    </AuthShell>
  );
}
