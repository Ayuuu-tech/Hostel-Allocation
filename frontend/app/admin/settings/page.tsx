'use client';

import type { AppSettings, MailLog } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { AppShell, Card, Page, PageHeader } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, Field, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/format';

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const EVENT_LABEL: Record<string, string> = {
  'otp.signup': 'Sign-up code',
  'otp.login': 'Sign-in code',
  'otp.reset': 'Password reset code',
  'mail.test': 'Test email',
  'account.locked': 'Account locked',
  'account.locked.admin': 'Lock alert to admin',
  'account.unlocked': 'Account unlocked',
  'password.changed': 'Password changed',
  'notice.posted': 'Notice',
  'leave.decided': 'Leave decision',
};

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60 ${checked ? 'bg-success' : 'bg-ink/20'}`}
    >
      <span className={`absolute left-1 top-1 size-6 rounded-full bg-white shadow transition-transform duration-200 ${checked ? 'translate-x-6' : ''}`} />
    </button>
  );
}

function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [log, setLog] = useState<MailLog | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [test, setTest] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const loadLog = useCallback(() => api<MailLog>('/admin/mail-log').then(setLog).catch(() => undefined), []);
  useEffect(() => {
    api<AppSettings>('/admin/settings')
      .then((s) => {
        setSettings(s);
        setNotice(s.siteNotice);
      })
      .catch((e) => setError(errorText(e, 'Could not load settings')));
    loadLog();
  }, [loadLog]);

  async function save(patch: Partial<Pick<AppSettings, 'loginOtpRequired' | 'siteNotice'>>) {
    setSaving(true);
    setError('');
    try {
      const s = await api<AppSettings>('/admin/settings', { method: 'PATCH', body: patch });
      setSettings(s);
      setNotice(s.siteNotice);
    } catch (e) {
      setError(errorText(e, 'Could not save'));
    }
    setSaving(false);
  }

  async function sendTest(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const to = String(new FormData(e.currentTarget).get('to')).trim();
    setTesting(true);
    setTest(null);
    try {
      const r = await api<{ ok: boolean; driver: string; error?: string }>('/admin/settings/test-email', { method: 'POST', body: { to } });
      setTest(
        r.ok
          ? { tone: 'info', text: r.driver === 'log' ? 'Email is in "log" mode: nothing was really sent, it was printed in the server log.' : `Accepted by the mail service. Check the inbox (and Spam) of ${to}.` }
          : { tone: 'danger', text: `The mail service refused it: ${r.error ?? 'unknown error'}` },
      );
    } catch (err) {
      setTest({ tone: 'danger', text: errorText(err, 'Could not send the test email') });
    }
    setTesting(false);
    loadLog();
  }

  if (error && !settings) return <Page narrow><Alert>{error}</Alert></Page>;
  if (!settings) return <Spinner />;
  const failed = log?.entries.filter((e) => !e.ok).length ?? 0;

  return (
    <Page>
      <PageHeader title="Settings" subtitle="Switches that take effect straight away, with no restart." />
      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Sign-in codes</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  When on, everyone enters a 6-digit code after their password (by email or authenticator app). Turn it off if email is having a bad day; passwords and the 5-wrong-passwords lock still apply.
                </p>
              </div>
              <Switch checked={settings.loginOtpRequired} disabled={saving} onChange={(v) => save({ loginOtpRequired: v })} label="Ask for a sign-in code" />
            </div>
            <p className={`mt-4 rounded-2xl px-4 py-3 text-sm font-medium ${settings.loginOtpRequired ? 'bg-bmu-mint/10 text-success' : 'bg-bmu-amber/15 text-bmu-bark'}`}>
              {settings.loginOtpRequired ? 'On: password + code. Remembered devices skip the code for 30 days.' : 'Off: password only. New sign-ups still confirm their email with a code.'}
            </p>
          </Card>

          <Card>
            <h2 className="text-lg font-bold tracking-tight">Banner for everyone</h2>
            <p className="mt-1 text-sm text-ink-soft">One line shown at the top of every page, signed in or not. Leave it empty for no banner.</p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                save({ siteNotice: notice });
              }}
            >
              <Field label="Banner text" value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={200} placeholder="Room selection opens Monday 10 am" />
              <div className="flex gap-2">
                <Button type="submit" disabled={saving || notice.trim() === settings.siteNotice}>
                  Save banner
                </Button>
                {settings.siteNotice && (
                  <Button type="button" variant="secondary" disabled={saving} onClick={() => save({ siteNotice: '' })}>
                    Remove
                  </Button>
                )}
              </div>
            </form>
          </Card>
        </div>

        <Card>
          <h2 className="text-lg font-bold tracking-tight">Email delivery</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Sending through <span className="font-medium text-ink">{settings.mailDriver}</span> as <span className="break-all font-medium text-ink">{settings.mailFrom}</span>.
          </p>
          <form onSubmit={sendTest} className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1">
              <Field label="Send a test email to" name="to" type="email" required defaultValue={user?.email} />
            </div>
            <Button type="submit" disabled={testing}>
              {testing ? 'Sending…' : 'Send test'}
            </Button>
          </form>
          {test && (
            <div className="mt-3">
              <Alert tone={test.tone}>{test.text}</Alert>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-2 border-t border-line pt-5">
            <h3 className="font-semibold">
              Recent emails{' '}
              {failed > 0 && <span className="ml-1 rounded-full bg-danger/10 px-2 py-0.5 text-xs font-semibold text-danger">{failed} failed</span>}
            </h3>
            <Button size="sm" variant="secondary" onClick={loadLog}>
              Refresh
            </Button>
          </div>
          <p className="mt-1 text-xs text-ink-soft">Since the server last started. Codes are never shown here.</p>
          {log?.entries.length ? (
            <ul className="mt-3 max-h-96 divide-y divide-line overflow-y-auto rounded-2xl bg-canvas">
              {log.entries.map((e, i) => (
                <li key={i} className="px-4 py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`size-2 shrink-0 rounded-full ${e.ok ? 'bg-success' : 'bg-danger'}`} aria-hidden />
                      <span className="truncate font-medium">{EVENT_LABEL[e.event] ?? e.event}</span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-soft">{formatDateTime(e.at)}</span>
                  </div>
                  <p className="truncate pl-4 text-xs text-ink-soft">
                    {e.to} · {e.ok ? `accepted in ${(e.ms / 1000).toFixed(1)} s` : 'not sent'}
                  </p>
                  {e.error && <p className="pl-4 text-xs text-danger">{e.error}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-canvas px-4 py-3 text-sm text-ink-soft">No emails sent yet.</p>
          )}
          <p className="mt-4 text-xs leading-relaxed text-ink-soft">
            &ldquo;Accepted&rdquo; means the mail service took the email. If it still doesn&apos;t arrive, it is in the person&apos;s Spam folder or held by their mail provider.
          </p>
        </Card>
      </div>
    </Page>
  );
}

export default function SettingsRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['admin']}>
        <SettingsPage />
      </RequireAuth>
    </AppShell>
  );
}
