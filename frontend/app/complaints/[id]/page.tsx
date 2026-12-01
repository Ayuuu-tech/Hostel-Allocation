'use client';

import type { ComplaintView } from '@haas/shared';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ComplaintDetail } from '@/components/complaint-parts';
import { AppShell, Page, PageHeader } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useUserLive } from '@/lib/live';

function Ticket() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = useState<ComplaintView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<ComplaintView>(`/complaints/${id}`).then(setC), [id]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  useUserLive(true, () => load().catch(() => undefined)); // warden replies appear live

  return (
    <Page>
      <PageHeader back={{ href: '/complaints', label: 'Complaints' }} title={c?.subject ?? 'Complaint'} />
      {error ? <Alert>{error}</Alert> : !c ? <Spinner /> : <ComplaintDetail c={c} apiBase="/complaints" onChange={setC} studentView />}
    </Page>
  );
}

export default function TicketRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <Ticket />
      </RequireAuth>
    </AppShell>
  );
}
