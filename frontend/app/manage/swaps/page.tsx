'use client';

import { SWAP_STATUSES, type Paged, type SwapStatus, type SwapView } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, Chips, EmptyState, Page, PageHeader } from '@/components/layout';
import { SwapSummary } from '@/components/swap-card';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useUserLive } from '@/lib/live';
import { askPrompt } from '@/components/dialog';

function SwapQueue() {
  const { user } = useAuth();
  const isWarden = user?.role === 'warden';
  const [status, setStatus] = useState<SwapStatus>('pending');
  const [data, setData] = useState<Paged<SwapView> | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => api<Paged<SwapView>>(`/manage/swaps?status=${status}&pageSize=100`).then(setData), [status]);
  useEffect(() => {
    setData(null);
    load().catch((e) => setError(e.message));
  }, [load]);

  useUserLive(true, () => load().catch(() => undefined)); // new requests appear without a reload

  async function decide(swap: SwapView, action: 'approve' | 'reject') {
    const remarks = await askPrompt(
      action === 'approve'
        ? {
            title: 'Approve and apply this swap?',
            message: 'Both rooms are updated right away.',
            label: 'Note for the student (optional)',
            confirmLabel: 'Approve & apply',
          }
        : {
            title: 'Reject this request?',
            label: 'Reason (shown to the student)',
            placeholder: 'e.g. The room is reserved for 1st years',
            confirmLabel: 'Reject',
            tone: 'danger',
            minLength: 3,
            multiline: true,
          },
    );
    if (remarks === null) return;
    setBusyId(swap.id);
    setError('');
    try {
      await api(`/manage/swaps/${swap.id}/${action}`, { method: 'POST', body: remarks ? { remarks } : {} });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Page>
      <PageHeader
        title="Swap requests"
        subtitle={
          isWarden
            ? 'You can decide requests where every room is in your hostels; others need an admin.'
            : 'Approving re-checks both rooms and applies the change to both students at once.'
        }
      />
      <Chips
        label="Status"
        value={status}
        onChange={setStatus}
        options={SWAP_STATUSES.filter((s) => s !== 'approved').map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))}
      />
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <div className="mt-6 grid gap-3 xl:grid-cols-2">
        {!data ? (
          <div className="xl:col-span-2"><Spinner /></div>
        ) : data.items.length === 0 ? (
          <div className="xl:col-span-2"><EmptyState>No {status} requests.</EmptyState></div>
        ) : (
          data.items.map((s) => (
            <SwapSummary key={s.id} swap={s}>
              {s.status === 'pending' && s.canDecide === false && (
                <span className="rounded-full bg-ink/5 px-3 py-1.5 text-xs font-semibold text-ink-soft">Needs admin: involves a hostel you don&apos;t manage</span>
              )}
              {s.status === 'pending' && s.canDecide !== false && (
                <>
                  <Button size="sm" disabled={busyId === s.id} onClick={() => decide(s, 'approve')}>
                    Approve &amp; apply
                  </Button>
                  <Button variant="danger" size="sm" disabled={busyId === s.id} onClick={() => decide(s, 'reject')}>
                    Reject
                  </Button>
                </>
              )}
            </SwapSummary>
          ))
        )}
      </div>
    </Page>
  );
}

export default function SwapsRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['admin', 'warden']}>
        <SwapQueue />
      </RequireAuth>
    </AppShell>
  );
}
