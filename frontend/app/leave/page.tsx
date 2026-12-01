'use client';

import { LEAVE_TYPES, type AccountView, type LeaveView } from '@haas/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/dialog';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { LeaveStatusBadge, leaveTypeLabel, leaveWhen } from '@/components/leave-parts';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, Field, Select, Spinner, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime, toLocalInput } from '@/lib/format';
import { useUserLive } from '@/lib/live';

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** The approved request, shown big enough to hold up at the gate. */
function GatePass({ leave }: { leave: LeaveView }) {
  const out = leave.status === 'out';
  return (
    <div className="relative overflow-hidden rounded-3xl bg-band p-6 text-white shadow-[0_24px_48px_-24px_rgb(22_32_58/0.7)] sm:p-7">
      <div className="spectrum absolute inset-x-0 top-0 h-1" aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">Gate pass</p>
          <p className="mt-1 text-lg font-bold">{leave.student.name}</p>
          <p className="text-sm text-white/70">
            {leave.student.rollNo} · {leave.hostel.name}
            {leave.roomNumber ? ` · room ${leave.roomNumber}` : ''}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${leave.overdue ? 'bg-danger text-white' : out ? 'bg-bmu-sky/20 text-bmu-sky' : 'bg-bmu-mint/20 text-bmu-mint'}`}>
          {leave.overdue ? 'Overdue: return now' : out ? 'Out of hostel' : 'Approved'}
        </span>
      </div>
      <p className="mt-6 font-mono text-4xl font-bold tracking-[0.3em] sm:text-5xl" aria-label={`Pass code ${leave.passCode.split('').join(' ')}`}>
        {leave.passCode}
      </p>
      <dl className="mt-6 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-white/55">{leaveTypeLabel(leave.type)}</dt>
          <dd className="font-medium">{leaveWhen(leave)}</dd>
        </div>
        <div>
          <dt className="text-white/55">Going to</dt>
          <dd className="font-medium">{leave.destination}</dd>
        </div>
        {leave.decidedBy && (
          <div>
            <dt className="text-white/55">Approved by</dt>
            <dd className="font-medium">{leave.decidedBy}</dd>
          </div>
        )}
        {leave.checkedOutAt && (
          <div>
            <dt className="text-white/55">Left at</dt>
            <dd className="font-medium">{formatDateTime(leave.checkedOutAt)}</dd>
          </div>
        )}
      </dl>
      <p className="mt-5 text-xs text-white/55">Show this code to the warden or guard when you leave and when you come back.</p>
    </div>
  );
}

function LeaveForm({ phone, onDone }: { phone: string; onDone: () => void }) {
  const [type, setType] = useState<(typeof LEAVE_TYPES)[number]['value']>('day_out');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [start] = useState(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setMinutes(0, 0, 0);
    return d;
  });
  const end = new Date(start.getTime() + (type === 'day_out' ? 5 : type === 'night_out' ? 24 : 72) * 3_600_000);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('/leave', {
        method: 'POST',
        body: {
          type,
          destination: f.get('destination'),
          reason: f.get('reason'),
          contactPhone: f.get('contactPhone'),
          fromAt: new Date(String(f.get('fromAt'))).toISOString(),
          toAt: new Date(String(f.get('toAt'))).toISOString(),
        },
      });
      onDone();
    } catch (err) {
      setError(errorText(err, 'Could not send the request'));
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-lg font-bold">Ask for leave</h2>
      <div role="radiogroup" aria-label="Type of leave" className="grid grid-cols-3 gap-1 rounded-2xl bg-ink/[0.06] p-1">
        {LEAVE_TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={type === t.value}
            onClick={() => setType(t.value)}
            className={`rounded-xl px-2 py-2 text-sm font-medium leading-snug transition duration-200 ${type === t.value ? 'bg-surface text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]' : 'text-ink-soft hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-soft">{LEAVE_TYPES.find((t) => t.value === type)?.hint}.</p>
      {error && <Alert>{error}</Alert>}
      {/* key: new sensible default times when the type changes */}
      <div key={type} className="grid gap-4 sm:grid-cols-2">
        <Field label="Leaving at" name="fromAt" type="datetime-local" required defaultValue={toLocalInput(start)} min={toLocalInput(new Date())} />
        <Field label="Back by" name="toAt" type="datetime-local" required defaultValue={toLocalInput(end)} min={toLocalInput(new Date())} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Going to" name="destination" required minLength={2} maxLength={120} placeholder="Gurugram, Sector 14" />
        <Field label="Phone you can be reached on" name="contactPhone" type="tel" required defaultValue={phone} placeholder="98765 43210" />
      </div>
      <Textarea label="Reason" name="reason" required minLength={5} maxLength={500} placeholder="Why do you need to go?" />
      <p className="text-xs text-ink-soft">Your warden decides. Once approved, you get a gate pass code here and by email.</p>
      <Button type="submit" disabled={busy}>
        {busy ? 'Sending…' : 'Send request'}
      </Button>
    </form>
  );
}

function LeavePage() {
  const [leaves, setLeaves] = useState<LeaveView[] | null>(null);
  const [phone, setPhone] = useState('');
  const [hasRoom, setHasRoom] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<LeaveView[]>('/leave/mine')
        .then(setLeaves)
        .catch((e) => setError(errorText(e, 'Could not load your leave requests'))),
    [],
  );
  useEffect(() => {
    load();
    api<AccountView>('/account').then((a) => setPhone(a.phone ?? '')).catch(() => undefined);
    api<{ allocation: unknown }>('/allocations/me').then((a) => setHasRoom(!!a.allocation)).catch(() => undefined);
  }, [load]);
  useUserLive(true, () => {
    load();
  });

  async function cancel(l: LeaveView) {
    if (!(await askConfirm({ title: 'Cancel this leave request?', message: leaveWhen(l), confirmLabel: 'Cancel request', cancelLabel: 'Keep it', tone: 'danger' }))) return;
    try {
      await api(`/leave/${l.id}/cancel`, { method: 'POST' });
      load();
    } catch (e) {
      setError(errorText(e, 'Could not cancel'));
    }
  }

  if (!leaves && !error) return <Spinner />;
  const pass = leaves?.find((l) => l.status === 'approved' || l.status === 'out');
  const pending = leaves?.filter((l) => l.status === 'pending') ?? [];
  const past = leaves?.filter((l) => l !== pass && l.status !== 'pending') ?? [];

  return (
    <Page>
      <PageHeader title="Leave & gate pass" subtitle="Ask your warden before you go out. An approved request is your gate pass." />
      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="grid items-start gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          {pass && (
            <div className="space-y-3">
              <GatePass leave={pass} />
              {pass.status === 'approved' && (
                <Button variant="danger" size="sm" onClick={() => cancel(pass)}>
                  I&apos;m not going: cancel this pass
                </Button>
              )}
            </div>
          )}
          {hasRoom ? (
            <LeaveForm phone={phone} onDone={load} />
          ) : (
            <Alert tone="warning">
              You can ask for leave once you have a room.{' '}
              <Link href="/dashboard" className="font-semibold underline">
                Go to your dashboard
              </Link>
            </Alert>
          )}
        </div>
        <div className="space-y-10">
          {pending.length > 0 && (
            <Section title="Waiting for your warden">
              <div className="space-y-3">
                {pending.map((l) => (
                  <LeaveRow key={l.id} leave={l}>
                    <Button variant="danger" size="sm" onClick={() => cancel(l)}>
                      Cancel
                    </Button>
                  </LeaveRow>
                ))}
              </div>
            </Section>
          )}
          <Section title="Earlier requests">
            {past.length ? <div className="space-y-3">{past.map((l) => <LeaveRow key={l.id} leave={l} />)}</div> : <EmptyState>Nothing yet.</EmptyState>}
          </Section>
        </div>
      </div>
    </Page>
  );
}

function LeaveRow({ leave, children }: { leave: LeaveView; children?: React.ReactNode }) {
  return (
    <div className={`${CARD} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">
            {leaveTypeLabel(leave.type)} · {leave.destination}
          </p>
          <p className="mt-0.5 text-sm text-ink-soft">{leaveWhen(leave)}</p>
        </div>
        <LeaveStatusBadge leave={leave} />
      </div>
      {leave.remarks && (
        <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-sm">
          <span className="text-ink-soft">{leave.decidedBy ?? 'Warden'}:</span> {leave.remarks}
        </p>
      )}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

export default function LeaveRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <LeavePage />
      </RequireAuth>
    </AppShell>
  );
}
