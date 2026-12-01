'use client';

import type { LeaveSummary, LeaveView } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm, askPrompt } from '@/components/dialog';
import { AppShell, CARD, Chips, EmptyState, Page, PageHeader } from '@/components/layout';
import { LeaveStatusBadge, leaveTypeLabel, leaveWhen } from '@/components/leave-parts';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useUserLive } from '@/lib/live';

type Filter = 'pending' | 'approved' | 'out' | 'overdue' | 'all';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'pending', label: 'To decide' },
  { value: 'approved', label: 'Approved' },
  { value: 'out', label: 'Out now' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'all', label: 'All' },
];
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function Stat({ label, value, tone = '' }: { label: string; value: number; tone?: string }) {
  return (
    <div className={`${CARD} px-5 py-4`}>
      <p className={`text-3xl font-bold tabular-nums tracking-tight ${tone}`}>{value}</p>
      <p className="mt-0.5 text-sm text-ink-soft">{label}</p>
    </div>
  );
}

function StaffLeavePage() {
  const [filter, setFilter] = useState<Filter>('pending');
  const [leaves, setLeaves] = useState<LeaveView[] | null>(null);
  const [summary, setSummary] = useState<LeaveSummary | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<LeaveView | null>(null);

  const load = useCallback(async () => {
    const query = filter === 'all' ? '' : filter === 'overdue' ? '?only=overdue' : `?status=${filter}`;
    try {
      const [list, sum] = await Promise.all([api<LeaveView[]>(`/manage/leave${query}`), api<LeaveSummary>('/manage/leave/summary')]);
      setLeaves(list);
      setSummary(sum);
      setFound((f) => (f ? (list.find((l) => l.id === f.id) ?? f) : f));
    } catch (e) {
      setError(errorText(e, 'Could not load leave requests'));
    }
  }, [filter]);
  useEffect(() => {
    load();
  }, [load]);
  useUserLive(true, () => {
    load();
  });

  async function act(l: LeaveView, path: string, body?: unknown) {
    setBusyId(l.id);
    setError('');
    try {
      const updated = await api<LeaveView>(`/manage/leave/${l.id}/${path}`, { method: 'POST', body });
      setFound((f) => (f?.id === l.id ? updated : f));
      await load();
    } catch (e) {
      setError(errorText(e, 'That did not work'));
    }
    setBusyId(null);
  }

  async function approve(l: LeaveView) {
    const remarks = await askPrompt({ title: `Approve leave for ${l.student.name}?`, message: `${leaveTypeLabel(l.type)} · ${leaveWhen(l)}`, label: 'Note for the student (optional)', confirmLabel: 'Approve' });
    if (remarks !== null) act(l, 'decision', { decision: 'approved', ...(remarks && { remarks }) });
  }
  async function reject(l: LeaveView) {
    const remarks = await askPrompt({ title: `Reject leave for ${l.student.name}?`, label: 'Reason (the student sees this)', confirmLabel: 'Reject', tone: 'danger', minLength: 3 });
    if (remarks) act(l, 'decision', { decision: 'rejected', remarks });
  }
  async function checkOut(l: LeaveView) {
    if (await askConfirm({ title: `Mark ${l.student.name} as out?`, message: `Pass ${l.passCode} · back by ${formatDateTime(l.toAt)}`, confirmLabel: 'Mark out' })) act(l, 'check-out');
  }
  async function checkIn(l: LeaveView) {
    if (await askConfirm({ title: `Mark ${l.student.name} as returned?`, confirmLabel: 'Mark returned' })) act(l, 'check-in');
  }

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFound(null);
    try {
      setFound(await api<LeaveView>(`/manage/leave/pass/${encodeURIComponent(code.trim())}`));
    } catch (err) {
      setError(errorText(err, 'No gate pass has this code'));
    }
  }

  const actions = (l: LeaveView) => (
    <div className="flex flex-wrap gap-2">
      {l.status === 'pending' && (
        <>
          <Button size="sm" disabled={busyId === l.id} onClick={() => approve(l)}>
            Approve
          </Button>
          <Button size="sm" variant="danger" disabled={busyId === l.id} onClick={() => reject(l)}>
            Reject
          </Button>
        </>
      )}
      {l.status === 'approved' && (
        <Button size="sm" disabled={busyId === l.id} onClick={() => checkOut(l)}>
          Mark out
        </Button>
      )}
      {l.status === 'out' && (
        <Button size="sm" disabled={busyId === l.id} onClick={() => checkIn(l)}>
          Mark returned
        </Button>
      )}
    </div>
  );

  const card = (l: LeaveView, highlight = false) => (
    <li key={l.id} className={`${CARD} p-4 sm:p-5 ${highlight ? 'ring-2 ring-primary/40' : ''} ${l.overdue ? 'ring-1 ring-danger/30' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">
            {l.student.name} <span className="font-normal text-ink-soft">· {l.student.rollNo ?? 'no roll no.'}</span>
          </p>
          <p className="text-sm text-ink-soft">
            {l.hostel.name}
            {l.roomNumber ? ` · room ${l.roomNumber}` : ''}
          </p>
        </div>
        <LeaveStatusBadge leave={l} />
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-ink-soft">{leaveTypeLabel(l.type)}</dt>
          <dd className="font-medium">{leaveWhen(l)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Going to</dt>
          <dd className="font-medium">{l.destination}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-ink-soft">Reason</dt>
          <dd>{l.reason}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Student phone</dt>
          <dd>
            <a href={`tel:${l.contactPhone}`} className="font-medium text-primary hover:underline">
              {l.contactPhone}
            </a>
          </dd>
        </div>
        {l.student.guardianPhone && (
          <div>
            <dt className="text-xs text-ink-soft">Parent / guardian</dt>
            <dd>
              <a href={`tel:${l.student.guardianPhone}`} className="font-medium text-primary hover:underline">
                {l.student.guardianPhone}
              </a>
            </dd>
          </div>
        )}
      </dl>
      {l.remarks && <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-sm text-ink-soft">Note: {l.remarks}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-sm font-semibold tracking-widest text-ink-soft">{l.status === 'pending' || l.status === 'rejected' || l.status === 'cancelled' ? '' : l.passCode}</span>
        {actions(l)}
      </div>
    </li>
  );

  return (
    <Page>
      <PageHeader title="Leave & gate passes" subtitle="Approve leave, then mark students out and back in with their pass code." />
      {summary && (
        <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="To decide" value={summary.pending} tone={summary.pending ? 'text-bmu-orange' : ''} />
          <Stat label="Approved, not left yet" value={summary.approved} />
          <Stat label="Out of hostel now" value={summary.out} tone="text-bmu-blue" />
          <Stat label="Overdue" value={summary.overdue} tone={summary.overdue ? 'text-danger' : ''} />
        </div>
      )}

      <form onSubmit={lookup} className={`${CARD} mb-8 flex flex-wrap items-end gap-3 p-4 sm:p-5`}>
        <label className="min-w-0 flex-1">
          <span className="mb-2 block text-sm font-medium">At the gate: check a pass code</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={6}
            placeholder="K7M2QX"
            aria-label="Gate pass code"
            className="w-full rounded-xl border border-line bg-surface px-4 py-3 font-mono text-lg uppercase tracking-[0.3em] outline-none transition placeholder:tracking-[0.3em] placeholder:text-ink-soft/40 focus:border-primary focus:ring-4 focus:ring-primary/15"
          />
        </label>
        <Button type="submit" disabled={code.trim().length !== 6}>
          Check pass
        </Button>
      </form>
      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {found && <ul className="mb-8">{card(found, true)}</ul>}

      <div className="mb-5">
        <Chips label="Filter leave requests" options={FILTERS} value={filter} onChange={setFilter} />
      </div>
      {!leaves ? (
        <Spinner />
      ) : leaves.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">{leaves.map((l) => card(l))}</ul>
      ) : (
        <EmptyState>{filter === 'pending' ? 'Nothing to decide. New requests show up here instantly.' : 'No leave requests here.'}</EmptyState>
      )}
    </Page>
  );
}

export default function StaffLeaveRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['warden', 'admin']}>
        <StaffLeavePage />
      </RequireAuth>
    </AppShell>
  );
}
