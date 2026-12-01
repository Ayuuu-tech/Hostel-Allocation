'use client';

import type { HostelSummary } from '@haas/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';
import { Alert, Spinner } from './ui';
import { WindowBadge } from './window-badge';

/** Hostels the signed-in user may see. The API decides which (gender, eligibility, warden assignment). */
export function useHostels(enabled = true) {
  const [hostels, setHostels] = useState<HostelSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    api<HostelSummary[]>('/hostels')
      .then(setHostels)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load hostels'));
  }, [enabled]);
  return { hostels, error };
}

// As many columns as there are hostels (up to 4), so a short list never leaves an empty slot.
const COLS: Record<number, string> = {
  1: 'sm:grid-cols-2 lg:grid-cols-3',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 lg:grid-cols-3',
};

export function HostelGrid({ hostels, error, empty, manage = false }: { hostels: HostelSummary[] | null; error: string; empty: string; manage?: boolean }) {
  if (error) return <Alert>{error}</Alert>;
  if (!hostels) return <Spinner />;
  if (hostels.length === 0) return <Alert tone="info">{empty}</Alert>;

  return (
    <ul className={`grid gap-4 ${COLS[hostels.length] ?? 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}`}>
      {hostels.map((h) => {
        const pct = h.totalCapacity ? Math.round(((h.totalCapacity - h.bedsAvailable) / h.totalCapacity) * 100) : 0;
        return (
          <li key={h.id}>
            <Link
              href={manage ? `/manage/hostels/${h.id}` : `/hostels/${h.id}`}
              className="flex h-full flex-col surface-card p-5 transition hover:border-primary/40 hover:shadow-md"
            >
              <div className="flex items-center gap-3">
                <span className={`size-10 shrink-0 rounded-full ${HOSTEL_ACCENT[h.code] ?? 'bg-bmu-blue'}`} aria-hidden />
                <div>
                  <p className="font-bold leading-tight">{h.name}</p>
                  <p className="text-xs text-ink-soft">
                    {h.code} · {h.rooms} rooms
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-success">{h.bedsAvailable}</span>
                <span className="text-xs text-ink-soft">of {h.totalCapacity} beds free</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-label={`${pct}% occupied`}>
                <div className="h-full rounded-full bg-bmu-orange" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-3">
                <WindowBadge window={h.window} />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
