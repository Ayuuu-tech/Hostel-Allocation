'use client';

import type { AllocationView } from '@haas/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { HOSTEL_ACCENT } from '@/lib/hostel-style';

/** The student's current room, if they have one. Renders nothing otherwise. */
export function MyRoom() {
  const [a, setA] = useState<AllocationView | null>(null);

  useEffect(() => {
    api<{ allocation: AllocationView | null }>('/allocations/me')
      .then((r) => setA(r.allocation))
      .catch(() => undefined);
  }, []);

  if (!a) return null;
  return (
    <section className="grid gap-4 surface-card accent-top border-t-bmu-teal p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-5 sm:p-6">
      <div className="flex items-center gap-4 sm:contents">
        <span className={`size-12 shrink-0 rounded-full sm:size-14 ${HOSTEL_ACCENT[a.hostel.code] ?? 'bg-bmu-blue'}`} aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-success">Your room</p>
          <p className="text-xl font-bold sm:text-2xl">
            {a.hostel.name} · {a.room.roomNumber}
          </p>
          <p className="text-sm text-ink-soft">
            Floor {a.room.floor} · <span className="capitalize">{a.room.type}</span> · booked {formatDateTime(a.allocatedAt)}
          </p>
        </div>
      </div>
      <div className="flex gap-4 border-t border-line pt-3 text-sm font-semibold sm:flex-col sm:gap-1 sm:border-0 sm:pt-0">
        <Link href={`/hostels/${a.hostel.id}`} className="text-primary hover:underline">
          View hostel →
        </Link>
        <Link href="/my-room" className="text-primary hover:underline">
          Change room →
        </Link>
      </div>
    </section>
  );
}
