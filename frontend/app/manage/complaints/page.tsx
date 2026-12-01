'use client';

import { COMPLAINT_STATUSES, COMPLAINT_STATUS_LABEL, type ComplaintStatus, type ComplaintView, type HostelSummary, type Paged } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { ComplaintRow } from '@/components/complaint-parts';
import { AppShell, Chips, EmptyState, Page, PageHeader } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useUserLive } from '@/lib/live';

type Filter = ComplaintStatus | 'active';
const FILTERS: { value: Filter; label: string }[] = [{ value: 'active', label: 'Needs attention' }, ...COMPLAINT_STATUSES.map((s) => ({ value: s, label: COMPLAINT_STATUS_LABEL[s] }))];

function Queue() {
  const [filter, setFilter] = useState<Filter>('active');
  const [hostelId, setHostelId] = useState('');
  const [hostels, setHostels] = useState<HostelSummary[]>([]);
  const [items, setItems] = useState<ComplaintView[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<HostelSummary[]>('/hostels').then(setHostels).catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    const q = (status?: string) => {
      const p = new URLSearchParams({ pageSize: '100' });
      if (status) p.set('status', status);
      if (hostelId) p.set('hostelId', hostelId);
      return api<Paged<ComplaintView>>(`/manage/complaints?${p}`).then((r) => r.items);
    };
    // "Needs attention" = open, reopened and in progress, oldest-updated last.
    const rows = filter === 'active' ? (await Promise.all(['open', 'reopened', 'in_progress'].map(q))).flat() : await q(filter);
    setItems(rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  }, [filter, hostelId]);

  useEffect(() => {
    setItems(null);
    load().catch((e) => setError(e.message));
  }, [load]);
  useUserLive(true, () => load().catch(() => undefined)); // new complaints and replies appear live

  return (
    <Page>
      <PageHeader title="Complaints" subtitle="Tickets raised by students in your hostels. Reply, update the status, and the student sees it instantly." />
      <div className="flex flex-wrap items-center gap-3">
        <Chips label="Status" value={filter} onChange={setFilter} options={FILTERS} />
        {hostels.length > 1 && (
          <div className="ml-auto w-full sm:w-56">
            <Select label="Hostel" value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              <option value="">All hostels</option>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <div className="mt-6">
        {!items ? (
          <Spinner />
        ) : items.length === 0 ? (
          <EmptyState>No complaints here.</EmptyState>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">{items.map((c) => <ComplaintRow key={c.id} c={c} href={`/manage/complaints/${c.id}`} showStudent />)}</ul>
        )}
      </div>
    </Page>
  );
}

export default function StaffComplaintsRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['warden', 'admin']}>
        <Queue />
      </RequireAuth>
    </AppShell>
  );
}
