'use client';

import type { AllocationView, PreferenceView } from '@haas/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useUserLive } from '@/lib/live';
import { ActionCard } from './action-card';

/** Student dashboard: only shown while the student has no room. */
export function PreferencesCard() {
  const [state, setState] = useState<{ pref: PreferenceView | null; room: AllocationView | null } | null>(null);
  useEffect(() => {
    Promise.all([api<{ preference: PreferenceView | null }>('/preferences/me'), api<{ allocation: AllocationView | null }>('/allocations/me')])
      .then(([p, a]) => setState({ pref: p.preference, room: a.allocation }))
      .catch(() => undefined);
  }, []);
  if (!state || state.room) return null;
  const pending = state.pref && !state.pref.processed;
  return (
    <div className="mb-8 max-w-3xl">
      <ActionCard
        title="Hostel preferences"
        text={
          pending
            ? `Submitted ${formatDateTime(state.pref!.submittedAt)}: ${state.pref!.rankedHostels.map((h) => h.code).join(' › ')}. Waiting for the next allocation run.`
            : "Can't pick a room live? Rank the hostels you want and you'll be placed in the next allocation run."
        }
        href="/preferences"
        cta={pending ? 'Edit ranking' : 'Rank hostels'}
        accent="border-t-bmu-plum"
        primary={!pending}
      />
    </div>
  );
}

/** Admin dashboard. */
export function RunsCard() {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    api<{ pendingCount: number }>('/admin/allocation-runs')
      .then((r) => setPending(r.pendingCount))
      .catch(() => undefined);
  }, []);
  return (
    <ActionCard
      title="Allocation runs"
      text={pending === null ? 'Loading…' : pending === 0 ? 'No pending preferences.' : `${pending} students waiting to be placed from their preferences.`}
      href="/admin/allocation-runs"
      cta="Open allocation runs"
      accent="border-t-bmu-plum"
      primary={!!pending}
    />
  );
}

/** Staff dashboard: tickets that need attention in the viewer's hostels. Updates live. */
export function ComplaintsCard() {
  const [count, setCount] = useState<number | null>(null);
  const load = () =>
    Promise.all(['open', 'reopened'].map((s) => api<{ total: number }>(`/manage/complaints?status=${s}&pageSize=1`)))
      .then((r) => setCount(r.reduce((n, x) => n + x.total, 0)))
      .catch(() => undefined);
  useEffect(() => {
    load();
  }, []);
  useUserLive(true, load);
  return (
    <ActionCard
      title="Complaints"
      text={count === null ? 'Loading…' : count === 0 ? 'No new or reopened complaints.' : `${count} new or reopened ${count === 1 ? 'complaint needs' : 'complaints need'} a response.`}
      href="/manage/complaints"
      cta="Open complaints"
      accent="border-t-bmu-flame"
      primary={!!count}
    />
  );
}
