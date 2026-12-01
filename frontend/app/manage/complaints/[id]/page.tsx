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

function StaffTicket() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = useState<ComplaintView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<ComplaintView>(`/manage/complaints/${id}`).then(setC), [id]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);
  useUserLive(true, () => load().catch(() => undefined)); // student replies appear live

  return (
    <Page>
      <PageHeader back={{ href: '/manage/complaints', label: 'Complaints' }} title={c?.subject ?? 'Complaint'} />
      {error ? <Alert>{error}</Alert> : !c ? <Spinner /> : <ComplaintDetail c={c} apiBase="/manage/complaints" onChange={setC} studentView={false} />}
    </Page>
  );
}

export default function StaffTicketRoute() {
  return (
    <AppShell>
      <RequireAuth roles={['warden', 'admin']}>
        <StaffTicket />
      </RequireAuth>
    </AppShell>
  );
}
