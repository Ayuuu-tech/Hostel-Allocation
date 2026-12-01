'use client';

import type { HostelSummary } from '@haas/shared';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { OccupancyPanel } from '@/components/manage/occupancy-panel';
import { RoomsPanel } from '@/components/manage/rooms-panel';
import { RulesPanel } from '@/components/manage/rules-panel';
import { ToursPanel } from '@/components/manage/tours-panel';
import { WindowsPanel } from '@/components/manage/windows-panel';
import { RequireAuth } from '@/components/require-auth';
import { AppShell, Page, PageHeader, Tabs } from '@/components/layout';
import { Alert, ButtonLink, Spinner } from '@/components/ui';
import { WindowBadge } from '@/components/window-badge';
import { api } from '@/lib/api';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';

const TABS = [
  { id: 'occupancy', label: 'Occupancy' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'rules', label: 'Eligibility' },
  { id: 'windows', label: 'Allocation window' },
  { id: 'tours', label: '360° tours' },
] as const;
type Tab = (typeof TABS)[number]['id'];

function ManageHostel() {
  const { id } = useParams<{ id: string }>();
  const [hostel, setHostel] = useState<HostelSummary | null>(null);
  const [tab, setTab] = useState<Tab>('occupancy');
  const [error, setError] = useState('');

  const loadHostel = useCallback(
    () =>
      api<HostelSummary>(`/hostels/${id}`)
        .then(setHostel)
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load hostel')),
    [id],
  );
  useEffect(() => {
    loadHostel();
  }, [loadHostel]);

  if (error)
    return (
      <Page>
        <PageHeader title="Manage hostel" back={{ href: '/dashboard', label: 'Dashboard' }} />
        <Alert>{error}</Alert>
      </Page>
    );
  if (!hostel) return <Spinner />;

  return (
    <Page>
      <PageHeader
        back={{ href: '/dashboard', label: 'Dashboard' }}
        icon={<span className={`size-12 shrink-0 rounded-full ${HOSTEL_ACCENT[hostel.code] ?? 'bg-bmu-blue'}`} aria-hidden />}
        title={hostel.name}
        subtitle={`${hostel.gender === 'male' ? 'Boys' : 'Girls'} hostel · ${hostel.bedsAvailable} of ${hostel.totalCapacity} beds free`}
        actions={
          <>
            <WindowBadge window={hostel.window} />
            <ButtonLink href={`/hostels/${hostel.id}`} variant="secondary" size="sm">
              Room map
            </ButtonLink>
          </>
        }
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <div className="mt-6" role="tabpanel">
        {tab === 'occupancy' && <OccupancyPanel hostelId={id} />}
        {tab === 'rooms' && <RoomsPanel hostelId={id} onChange={loadHostel} />}
        {tab === 'rules' && <RulesPanel hostelId={id} gender={hostel.gender} />}
        {tab === 'windows' && <WindowsPanel hostelId={id} onChange={loadHostel} />}
        {tab === 'tours' && <ToursPanel hostel={hostel} onChange={loadHostel} />}
      </div>
    </Page>
  );
}

export default function ManageHostelPage() {
  return (
    <AppShell>
      <RequireAuth roles={['warden', 'admin']}>
        <ManageHostel />
      </RequireAuth>
    </AppShell>
  );
}
