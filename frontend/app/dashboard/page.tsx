'use client';

import { ActionCard } from '@/components/action-card';
import { AnalyticsPanel } from '@/components/analytics';
import { HostelGrid, useHostels } from '@/components/hostel-grid';
import { OverviewStats } from '@/components/overview-stats';
import { AppShell, Page, PageHeader, Section } from '@/components/layout';
import { MyRoom } from '@/components/my-room';
import { NoticesStrip } from '@/components/notices-strip';
import { PendingSwapsCard } from '@/components/pending-swaps-card';
import { ComplaintsCard, PreferencesCard, RunsCard } from '@/components/preference-cards';
import { RequireAuth } from '@/components/require-auth';
import { StudentProgress } from '@/components/student-progress';
import { Alert, ButtonLink, StatusBadge } from '@/components/ui';
import { useAuth } from '@/lib/auth-context';

const ROLE_INTRO = {
  student: 'Pick a room when selection opens, and manage your room and requests.',
  warden: 'Occupancy, rooms, eligibility and allocation windows for your hostels.',
  admin: 'Every hostel, swap request, account and change across the system.',
} as const;

const HOSTELS_HEADING = { student: 'Hostels you are eligible for', warden: 'Your hostels', admin: 'All hostels' } as const;
const HOSTELS_EMPTY = {
  student: 'No hostel currently matches your academic details. Contact the hostel office.',
  warden: 'No hostels are assigned to you yet.',
  admin: 'No hostels have been created yet.',
} as const;

/** "Aarav Mehta" → "Aarav"; keeps names like "HAAS Administrator" whole. */
const greetingName = (name: string) => {
  const first = name.split(' ')[0];
  return first === first.toUpperCase() && first.length > 1 ? name : first;
};

function Dashboard() {
  const { user } = useAuth();
  const active = user?.status === 'active';
  const { hostels, error } = useHostels(active); // pending students can't list hostels
  if (!user) return null;
  const staff = user.role !== 'student';
  const firstToSchedule = hostels?.find((h) => !h.window) ?? hostels?.[0];
  const openCount = hostels?.filter((h) => h.window?.status === 'open').length ?? 0;

  return (
    <Page>
      <PageHeader title={`Hello, ${greetingName(user.name)}`} badge={<StatusBadge status={user.status} />} subtitle={ROLE_INTRO[user.role]} />

      {active && <NoticesStrip />}

      {user.status === 'pending_verification' && (
        <div className="max-w-2xl">
          <Alert tone="warning">
            <p className="font-semibold">Finish your registration</p>
            <p className="mt-1">Add your academic details and accept the anti-ragging undertaking to see your eligible hostels.</p>
          </Alert>
          <ButtonLink href="/onboarding" className="mt-4">
            Continue registration
          </ButtonLink>
        </div>
      )}

      {active && user.role === 'student' && <StudentProgress hostels={hostels} />}
      {active && user.role === 'student' && <MyRoom />}
      {active && user.role === 'student' && <PreferencesCard />}


      {active && staff && hostels && hostels.length > 0 && <OverviewStats hostels={hostels} />}

      {active && staff && (
        <div className={`mt-6 grid gap-4 sm:grid-cols-2 ${user.role === 'admin' ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
          <PendingSwapsCard />
          <ComplaintsCard />
          {user.role === 'warden' && firstToSchedule && (
            <ActionCard
              title="Allocation windows"
              text={
                openCount === hostels!.length
                  ? 'Room selection is open in all your hostels.'
                  : `Open in ${openCount} of ${hostels!.length} hostels. Schedule or open a window so students can pick rooms.`
              }
              href={`/manage/hostels/${firstToSchedule.id}`}
              cta={`Manage ${firstToSchedule.name}`}
              accent="border-t-bmu-teal"
            />
          )}
          {user.role === 'admin' && (
            <>
              <RunsCard />
              <ActionCard title="User accounts" text="Activate, suspend or deactivate student and staff accounts." href="/admin/users" cta="Manage users" accent="border-t-bmu-blue" />
            </>
          )}
        </div>
      )}

      {active && (
        <Section title={HOSTELS_HEADING[user.role]}>
          <HostelGrid hostels={hostels} error={error} empty={HOSTELS_EMPTY[user.role]} manage={staff} />
        </Section>
      )}

      {active && staff && <AnalyticsPanel />}
    </Page>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      <RequireAuth>
        <Dashboard />
      </RequireAuth>
    </AppShell>
  );
}
