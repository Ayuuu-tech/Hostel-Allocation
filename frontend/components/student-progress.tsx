'use client';

import type { AllocationView, ComplaintView, HostelSummary, LifestyleProfileView, PreferenceView } from '@haas/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useUserLive } from '@/lib/live';
import { CARD } from './layout';

type Step = { done: boolean; title: string; detail: React.ReactNode };

/** Where the student stands: registration → room → anything still open. */
export function StudentProgress({ hostels }: { hostels: HostelSummary[] | null }) {
  const [s, setS] = useState<{ room: AllocationView | null; pref: PreferenceView | null; complaints: ComplaintView[]; lifestyle: boolean } | null>(null);
  const load = () =>
    Promise.all([
      api<{ allocation: AllocationView | null }>('/allocations/me'),
      api<{ preference: PreferenceView | null }>('/preferences/me'),
      api<ComplaintView[]>('/complaints/mine'),
      api<{ profile: LifestyleProfileView | null }>('/lifestyle/me'),
    ])
      .then(([a, p, c, l]) => setS({ room: a.allocation, pref: p.preference, complaints: c, lifestyle: !!l.profile }))
      .catch(() => undefined);
  useEffect(() => {
    load();
  }, []);
  useUserLive(true, load);
  if (!s) return null;

  const open = hostels?.find((h) => h.window?.status === 'open');
  const next = hostels?.filter((h) => h.window?.status === 'scheduled').sort((a, b) => a.window!.startAt.localeCompare(b.window!.startAt))[0];
  const pendingPref = s.pref && !s.pref.processed;
  const openComplaints = s.complaints.filter((c) => c.status !== 'closed');

  const steps: Step[] = [
    { done: true, title: 'Registration complete', detail: 'Academic details and anti-ragging undertaking recorded.' },
    s.lifestyle
      ? { done: true, title: 'Roommate preferences', detail: <Link href="/roommates" className="text-primary hover:underline">Find a roommate</Link> }
      : {
          done: false,
          title: 'Roommate preferences',
          detail: (
            <>
              <Link href="/roommates" className="text-primary hover:underline">
                Answer 10 quick questions
              </Link>{' '}
              to see who you’d get on with.
            </>
          ),
        },
    s.room
      ? { done: true, title: `Room ${s.room.room.roomNumber}, ${s.room.hostel.name}`, detail: <Link href="/my-room" className="text-primary hover:underline">View or change your room</Link> }
      : {
          done: false,
          title: 'Get a room',
          detail: open ? (
            <>
              Selection is <strong>open now</strong> in{' '}
              <Link href={`/hostels/${open.id}`} className="text-primary hover:underline">
                {open.name}
              </Link>
              .
            </>
          ) : pendingPref ? (
            'Your hostel preferences are in. You will be placed in the next allocation run.'
          ) : next ? (
            <>
              Selection opens {formatDateTime(next.window!.startAt)} in {next.name}. Or{' '}
              <Link href="/preferences" className="text-primary hover:underline">
                rank hostels now
              </Link>
              .
            </>
          ) : (
            <>
              No selection window yet.{' '}
              <Link href="/preferences" className="text-primary hover:underline">
                Rank your hostels
              </Link>{' '}
              to be placed in the next run.
            </>
          ),
        },
    {
      done: openComplaints.length === 0,
      title: openComplaints.length ? `${openComplaints.length} open complaint${openComplaints.length > 1 ? 's' : ''}` : 'No open complaints',
      detail: <Link href="/complaints" className="text-primary hover:underline">{openComplaints.length ? 'Follow the replies' : 'Report a problem'}</Link>,
    },
  ];

  return (
    <section className={`${CARD} mb-8 p-5 sm:p-6`} aria-label="Your progress">
      <h2 className="mb-4 text-base font-bold sm:text-lg">Your progress</h2>
      <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((st, i) => (
          <li key={i} className="flex gap-3">
            <span
              className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${st.done ? 'bg-bmu-mint/20 text-success' : 'bg-bmu-amber/25 text-bmu-bark'}`}
              aria-label={st.done ? 'Done' : 'To do'}
            >
              {st.done ? '✓' : i + 1}
            </span>
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{st.title}</p>
              <p className="mt-0.5 text-ink-soft">{st.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
