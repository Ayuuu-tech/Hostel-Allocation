'use client';

import { OTP_LENGTH, PASSWORD_RULES, type AccountView, type TotpSetup } from '@haas/shared';
import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm, askPrompt } from '@/components/dialog';
import { AppShell, Card, Page, PageHeader } from '@/components/layout';
import { OtpInput } from '@/components/otp';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, Field, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/format';

const ROLE_LABEL = { student: 'Student', warden: 'Warden', admin: 'Administrator' } as const;
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function CardTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      {hint && <p className="mt-1 text-sm leading-relaxed text-ink-soft">{hint}</p>}
    </div>
  );
}

function Profile({ account, onSaved }: { account: AccountView; onSaved: (a: AccountView) => void }) {
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '').trim();
    setBusy(true);
    setMsg(null);
    try {
      const saved = await api<AccountView>('/account', {
        method: 'PATCH',
        body: { name: text('name'), phone: text('phone'), ...(account.student && { guardianName: text('guardianName'), guardianPhone: text('guardianPhone') }) },
      });
      onSaved(saved);
      if (user) setUser({ ...user, name: saved.name });
      setMsg({ tone: 'info', text: 'Saved.' });
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err, 'Could not save') });
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardTitle title="Profile" hint="Your phone number is shown to your warden, for example on a gate pass." />
      <form onSubmit={save} className="space-y-4">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" name="name" defaultValue={account.name} required minLength={2} maxLength={100} autoComplete="name" />
          <Field label="Phone" name="phone" type="tel" defaultValue={account.phone ?? ''} placeholder="98765 43210" autoComplete="tel" />
          {account.student && (
            <>
              <Field label="Parent / guardian name" name="guardianName" defaultValue={account.student.guardianName ?? ''} maxLength={100} />
              <Field label="Parent / guardian phone" name="guardianPhone" type="tel" defaultValue={account.student.guardianPhone ?? ''} placeholder="98765 43210" />
            </>
          )}
        </div>
        <dl className="grid gap-x-6 gap-y-3 rounded-2xl bg-canvas p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-soft">Email</dt>
            <dd className="break-all font-medium">{account.email}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Account</dt>
            <dd className="font-medium">
              {ROLE_LABEL[account.role]} · since {new Date(account.createdAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
            </dd>
          </div>
          {account.student && (
            <>
              <div>
                <dt className="text-ink-soft">Roll number</dt>
                <dd className="font-medium">{account.student.rollNo}</dd>
              </div>
              <div>
                <dt className="text-ink-soft">Programme</dt>
                <dd className="font-medium">
                  {account.student.stream} · year {account.student.year} · {account.student.batch}
                </dd>
              </div>
            </>
          )}
        </dl>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </form>
    </Card>
  );
}

function Password({ onChanged }: { onChanged: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const ok = PASSWORD_RULES.every((r) => r.test(password));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<{ message: string }>('/account/password', { method: 'POST', body: { currentPassword: new FormData(form).get('current'), password } });
      setMsg({ tone: 'info', text: res.message });
      setPassword('');
      form.reset();
      onChanged();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorText(err, 'Could not change the password') });
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardTitle title="Password" hint="Changing it signs you out on your other devices. This one stays signed in." />
      <form onSubmit={submit} className="space-y-4">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
        <div>
          <Field label="New password" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <ul className="mt-2 grid grid-cols-2 gap-1 text-xs">
            {PASSWORD_RULES.map((r) => (
              <li key={r.label} className={r.test(password) ? 'text-success' : 'text-ink-soft'}>
                {r.test(password) ? '✓' : '○'} {r.label}
              </li>
            ))}
          </ul>
        </div>
        <Button type="submit" disabled={busy || !ok}>
          {busy ? 'Changing…' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}

/** Scan-and-confirm setup for an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…). */
function Authenticator({ account, onChange }: { account: AccountView; onChange: (a: AccountView) => void }) {
  const [setup, setSetup] = useState<(TotpSetup & { svg: string }) | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    setError('');
    try {
      const s = await api<TotpSetup>('/account/authenticator/setup', { method: 'POST' });
      const svg = await QRCode.toString(s.otpauthUrl, { type: 'svg', margin: 1, width: 200, color: { dark: '#16203a', light: '#ffffff' } });
      setSetup({ ...s, svg });
    } catch (e) {
      setError(errorText(e, 'Could not start the setup'));
    }
    setBusy(false);
  }

  async function confirm(full = code) {
    if (full.length !== OTP_LENGTH || busy) return;
    setBusy(true);
    setError('');
    try {
      onChange(await api<AccountView>('/account/authenticator/enable', { method: 'POST', body: { code: full } }));
      setSetup(null);
    } catch (e) {
      setError(errorText(e, 'Could not confirm the code'));
    }
    setCode('');
    setBusy(false);
  }

  async function remove() {
    const password = await askPrompt({
      title: 'Remove the authenticator app?',
      message: 'Sign-in codes will only come by email again.',
      label: 'Your password',
      confirmLabel: 'Remove',
      tone: 'danger',
      inputType: 'password',
    });
    if (!password) return;
    setError('');
    try {
      onChange(await api<AccountView>('/account/authenticator/disable', { method: 'POST', body: { password } }));
    } catch (e) {
      setError(errorText(e, 'Could not remove it'));
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            Authenticator app
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${account.authenticatorEnabled ? 'bg-bmu-mint/15 text-success' : 'bg-ink/[0.06] text-ink-soft'}`}>
              {account.authenticatorEnabled ? 'On' : 'Off'}
            </span>
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Get sign-in codes from an app on your phone. It works with no internet and no waiting for an email, so you are never stuck if a code email is late.
          </p>
        </div>
        {account.authenticatorEnabled ? (
          <Button variant="danger" size="sm" onClick={remove}>
            Remove
          </Button>
        ) : (
          !setup && (
            <Button size="sm" onClick={start} disabled={busy}>
              {busy ? 'Starting…' : 'Set up'}
            </Button>
          )
        )}
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {setup && (
        <div className="mt-4 grid gap-5 rounded-2xl bg-canvas p-4 sm:grid-cols-[auto_1fr] sm:p-5">
          <div className="mx-auto size-[200px] overflow-hidden rounded-xl bg-white p-1" aria-label="QR code to scan with your authenticator app" role="img" dangerouslySetInnerHTML={{ __html: setup.svg }} />
          <div className="min-w-0 space-y-3 text-sm">
            <ol className="list-decimal space-y-1.5 pl-5 text-ink-soft">
              <li>Open Google Authenticator, Microsoft Authenticator or a similar app.</li>
              <li>Scan this QR code. Can&apos;t scan? Type this key instead:</li>
            </ol>
            <p className="break-all rounded-lg bg-surface px-3 py-2 font-mono text-xs tracking-wider">{setup.secret.match(/.{1,4}/g)?.join(' ')}</p>
            <p className="font-medium">3. Enter the 6-digit code the app shows</p>
            <div className="max-w-xs">
              <OtpInput value={code} onChange={setCode} onComplete={confirm} disabled={busy} />
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => confirm()} disabled={busy || code.length !== OTP_LENGTH}>
                {busy ? 'Checking…' : 'Turn on'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setSetup(null)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Security({ account, onChange }: { account: AccountView; onChange: (a: AccountView) => void }) {
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<AccountView>, fallback: string) => {
    setError('');
    try {
      onChange(await fn());
    } catch (e) {
      setError(errorText(e, fallback));
    }
  };
  const others = account.sessions.filter((s) => !s.current);
  const [showAll, setShowAll] = useState(false);
  // This device first; a long list (many sign-ins this week) stays folded.
  const ordered = [...account.sessions.filter((s) => s.current), ...others];
  const shown = showAll ? ordered : ordered.slice(0, 4);

  return (
    <Card>
      <CardTitle
        title="Sign-in security"
        hint={
          account.loginOtpRequired
            ? 'After your password we ask for a 6-digit code. You can get it by email or from an authenticator app.'
            : 'Sign-in codes are switched off by the hostel office right now, so only your password is asked.'
        }
      />
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <Authenticator account={account} onChange={onChange} />

      <div className="mt-7 border-t border-line pt-6">
        <h3 className="font-semibold">Remembered devices</h3>
        <p className="mt-1 text-sm text-ink-soft">These browsers skip the code for 30 days. Your password is still needed.</p>
        {account.trustedDevices.length ? (
          <ul className="mt-3 divide-y divide-line rounded-2xl bg-canvas">
            {account.trustedDevices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{d.label}</p>
                  <p className="text-xs text-ink-soft">
                    Last used {formatDateTime(d.lastUsedAt)} · until {new Date(d.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => run(() => api<AccountView>(`/account/devices/${d.id}`, { method: 'DELETE' }), 'Could not forget the device')}>
                  Forget
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-2xl bg-canvas px-4 py-3 text-sm text-ink-soft">None. Tick &ldquo;Don&apos;t ask for a code on this device&rdquo; when you enter a sign-in code.</p>
        )}
      </div>

      <div className="mt-7 border-t border-line pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Where you&apos;re signed in</h3>
          {others.length > 0 && (
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                if (await askConfirm({ title: 'Sign out everywhere else?', message: `${others.length} other ${others.length === 1 ? 'session' : 'sessions'} will be signed out.`, confirmLabel: 'Sign out others', tone: 'danger' }))
                  run(() => api<AccountView>('/account/sessions/revoke-others', { method: 'POST' }), 'Could not sign the others out');
              }}
            >
              Sign out all others
            </Button>
          )}
        </div>
        <ul className="mt-3 divide-y divide-line rounded-2xl bg-canvas">
          {shown.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div>
                <p className="font-medium">
                  {s.device}
                  {s.current && <span className="ml-2 rounded-full bg-bmu-mint/15 px-2 py-0.5 text-xs font-semibold text-success">This device</span>}
                </p>
                <p className="text-xs text-ink-soft">
                  Active {formatDateTime(s.signedInAt)}
                  {s.ip ? ` · ${s.ip.replace(/^::ffff:/, '')}` : ''}
                </p>
              </div>
              {!s.current && (
                <Button variant="secondary" size="sm" onClick={() => run(() => api<AccountView>(`/account/sessions/${s.id}`, { method: 'DELETE' }), 'Could not sign that session out')}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
        {ordered.length > shown.length && (
          <button onClick={() => setShowAll(true)} className="mt-3 text-sm font-medium text-primary hover:underline">
            Show {ordered.length - shown.length} more
          </button>
        )}
      </div>
    </Card>
  );
}

function AccountPage() {
  const [account, setAccount] = useState<AccountView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<AccountView>('/account').then(setAccount).catch((e) => setError(errorText(e, 'Could not load your account'))), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Page narrow><Alert>{error}</Alert></Page>;
  if (!account) return <Spinner />;
  return (
    <Page>
      <PageHeader title="Your account" subtitle="Profile, password and how you sign in." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Profile account={account} onSaved={setAccount} />
          <Password onChanged={load} />
        </div>
        <Security account={account} onChange={setAccount} />
      </div>
    </Page>
  );
}

export default function AccountRoute() {
  return (
    <AppShell>
      <RequireAuth>
        <AccountPage />
      </RequireAuth>
    </AppShell>
  );
}
