'use client';

import { OTP_LENGTH, type OtpChallengeView } from '@haas/shared';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { Alert, Button } from './ui';

/** Seconds left until `iso`, ticking once a second. */
export function useSecondsUntil(iso: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  return iso ? Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000)) : 0;
}

/** Six single-digit boxes. Typing advances, Backspace goes back, pasting a whole code fills them all. */
export function OtpInput({ value, onChange, onComplete, disabled }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value[i] ?? '');

  const set = (next: string, focus: number) => {
    const clean = next.replace(/\D/g, '').slice(0, OTP_LENGTH);
    onChange(clean);
    refs.current[Math.min(focus, OTP_LENGTH - 1)]?.focus();
    if (clean.length === OTP_LENGTH) onComplete?.(clean);
  };

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          maxLength={OTP_LENGTH}
          className="aspect-square w-full min-w-0 max-w-14 rounded-xl border border-line bg-surface text-center text-xl font-bold tabular-nums outline-none transition focus:border-primary focus:ring-3 focus:ring-primary/15 disabled:opacity-60"
          onChange={(e) => {
            const typed = e.target.value.replace(/\D/g, '');
            if (!typed) return;
            // A paste or autofill into one box carries the whole code.
            set(value.slice(0, i) + typed + value.slice(i + typed.length), i + typed.length);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace') {
              e.preventDefault();
              const at = d ? i : i - 1;
              if (at >= 0) set(value.slice(0, at) + value.slice(at + 1), at);
            } else if (e.key === 'ArrowLeft') refs.current[i - 1]?.focus();
            else if (e.key === 'ArrowRight') refs.current[i + 1]?.focus();
          }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

/** "Check your email" step shared by sign-up and login. */
export function OtpStep({
  challenge: initial,
  onVerify,
  onResend,
  onBack,
  backLabel = 'Use a different email',
}: {
  challenge: OtpChallengeView;
  onVerify: (challengeId: string, code: string, trustDevice: boolean) => Promise<unknown>;
  onResend: (challengeId: string) => Promise<OtpChallengeView>;
  onBack: () => void;
  backLabel?: string;
}) {
  const [challenge, setChallenge] = useState(initial);
  const [code, setCode] = useState('');
  const [error, setError] = useState<{ text: string; final: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [trust, setTrust] = useState(false);
  const wait = useSecondsUntil(challenge.resendAvailableAt);
  const expiresIn = useSecondsUntil(challenge.expiresAt);
  const isLogin = challenge.purpose === 'login';

  async function verify(full = code) {
    if (full.length !== OTP_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await onVerify(challenge.challengeId, full, isLogin && trust);
    } catch (e) {
      const final = e instanceof ApiError && (e.code === 'OTP_TOO_MANY' || e.code === 'OTP_INVALID');
      setError({ text: e instanceof Error ? e.message : 'Could not check the code', final });
      setCode('');
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    setNotice('');
    try {
      const next = await onResend(challenge.challengeId);
      setChallenge(next);
      setCode('');
      if (next.delivered) setNotice(`New code sent to ${challenge.sentTo}. The old one no longer works.`);
    } catch (e) {
      const final = e instanceof ApiError && (e.code === 'OTP_RESEND_LIMIT' || e.code === 'OTP_INVALID' || e.code === 'OTP_TOO_MANY');
      setError({ text: e instanceof Error ? e.message : 'Could not send a new code', final });
    }
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        verify();
      }}
    >
      <p className="text-sm text-ink-soft">
        Enter the 6-digit code we sent to <span className="font-semibold text-ink">{challenge.sentTo}</span>
        {challenge.authenticator && (
          <>
            , or the code from your <span className="font-semibold text-ink">authenticator app</span>
          </>
        )}
        .{' '}
        {expiresIn > 0 ? (
          <span className="whitespace-nowrap">
            Expires in {Math.floor(expiresIn / 60)}:{String(expiresIn % 60).padStart(2, '0')}.
          </span>
        ) : (
          <span className="font-medium text-danger">The code has expired. Tap Resend.</span>
        )}
      </p>
      {!challenge.delivered && (
        <Alert tone="warning">
          We couldn&apos;t send the email just now (the mail service didn&apos;t answer).{' '}
          {challenge.authenticator ? 'Use your authenticator app, or tap Resend in a minute.' : 'Tap Resend in a minute. If it keeps failing, ask the hostel office.'}
        </Alert>
      )}
      {error && <Alert>{error.text}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}
      {error?.final ? (
        <Button type="button" onClick={onBack} className="w-full">
          Start again
        </Button>
      ) : (
        <>
          <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} />
          {isLogin && (
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-soft">
              <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]" />
              <span>
                <span className="font-medium text-ink">Don&apos;t ask for a code on this device for 30 days.</span> Only tick this on your own phone or laptop.
              </span>
            </label>
          )}
          <Button type="submit" disabled={busy || code.length !== OTP_LENGTH} className="w-full">
            {busy ? 'Checking…' : 'Verify code'}
          </Button>
          <p className="text-xs leading-relaxed text-ink-soft">
            No email after a minute? Look in <span className="font-medium text-ink">Spam / Junk</span> for &ldquo;BMU Hostels&rdquo;, then tap Resend.
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" onClick={onBack} className="font-medium text-ink-soft hover:text-ink">
          ← {backLabel}
        </button>
        {!error?.final && (
          <button type="button" onClick={resend} disabled={wait > 0} className="font-semibold text-primary hover:underline disabled:cursor-default disabled:font-medium disabled:text-ink-soft disabled:no-underline">
            {wait > 0 ? `Resend code in ${wait} s` : 'Resend code'}
          </button>
        )}
      </div>
    </form>
  );
}
