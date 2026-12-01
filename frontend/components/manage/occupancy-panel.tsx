'use client';

import type { OccupancyReport, RoomHarmony } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { LiveDot, useHostelLive } from '@/lib/live';
import { Alert, Button, Spinner } from '../ui';
import { askPrompt } from '@/components/dialog';
import { MatchBadge } from '@/components/roommates/match';

function Stat({ label, value, sub, accent }: { label: string; value: number; sub?: string; accent: string }) {
  return (
    <div className={`surface-card accent-top p-4 sm:p-5 ${accent}`}>
      <p className="text-sm text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
      {sub && <p className="mt-1 text-xs text-ink-soft">{sub}</p>}
    </div>
  );
}

/** One horizontal meter: occupied beds on a neutral track, value labelled in text. */
function Meter({ label, occupied, beds }: { label: string; occupied: number; beds: number }) {
  const pct = beds ? (occupied / beds) * 100 : 0;
  return (
    <li className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-3 text-sm" title={`${label}: ${occupied} of ${beds} beds taken (${Math.round(pct)}%)`}>
      <span className="text-ink-soft">{label}</span>
      <span className="h-2 rounded-full bg-line">
        <span className="block h-full rounded-full bg-bmu-orange" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-right tabular-nums">
        {occupied} / {beds}
      </span>
    </li>
  );
}

export function OccupancyPanel({ hostelId }: { hostelId: string }) {
  const [report, setReport] = useState<OccupancyReport | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<OccupancyReport>(`/manage/hostels/${hostelId}/occupancy`)
        .then((r) => {
          setReport(r);
          setError('');
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load occupancy')),
    [hostelId],
  );

  // Live: every booking or room change in this hostel triggers a refresh.
  // A slow poll remains as a fallback if the socket drops.
  const live = useHostelLive(hostelId, { onRoom: () => load() });
  useEffect(() => {
    load();
    const t = setInterval(load, 120_000);
    return () => clearInterval(t);
  }, [load]);

  async function vacate(r: OccupancyReport['residents'][number]) {
    const reason = await askPrompt({
      title: `Vacate ${r.name} from room ${r.roomNumber}?`,
      message: 'Their bed becomes free immediately.',
      label: 'Reason (optional)',
      confirmLabel: 'Vacate',
      tone: 'danger',
    });
    if (reason === null) return;
    try {
      await api(`/manage/allocations/${r.allocationId}/vacate`, { method: 'POST', body: reason ? { reason } : {} });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not vacate');
    }
  }

  if (error) return <Alert>{error}</Alert>;
  if (!report) return <Spinner />;
  const t = report.totals;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Total beds" value={t.beds} sub={`${t.rooms} rooms`} accent="border-t-bmu-blue" />
        <Stat label="Occupied" value={t.occupied} sub={t.beds ? `${Math.round((t.occupied / t.beds) * 100)}% full` : undefined} accent="border-t-bmu-orange" />
        <Stat label="Free to allocate" value={t.free} accent="border-t-bmu-mint" />
        <Stat label="Under maintenance" value={t.maintenanceRooms} sub={`${t.maintenanceBeds} free beds blocked`} accent="border-t-ink-soft" />
      </div>

      <section className="grid gap-8 lg:grid-cols-2">
        <div>
          <h3 className="mb-3 text-base font-bold sm:text-lg">Beds taken by floor</h3>
          <ul className="space-y-2.5">
            {report.byFloor.map((f) => (
              <Meter key={f.floor} label={`Floor ${f.floor}`} occupied={f.occupied} beds={f.beds} />
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-base font-bold sm:text-lg">Beds taken by room type</h3>
          <ul className="space-y-2.5">
            {report.byType.map((b) => (
              <Meter key={b.type} label={b.type[0].toUpperCase() + b.type.slice(1)} occupied={b.occupied} beds={b.beds} />
            ))}
          </ul>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-3 font-bold">
            Residents ({report.residents.length}) <LiveDot state={live} />
          </h3>
          <Button variant="secondary" size="sm" onClick={load}>
            Refresh
          </Button>
        </div>
        {report.residents.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-ink/15 p-6 text-center text-sm text-ink-soft">No students allocated yet.</p>
        ) : (
          <>
          <ul className="space-y-2 md:hidden">
            {report.residents.map((r) => (
              <li key={r.allocationId} className="flex items-center justify-between gap-3 surface-card p-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {r.roomNumber} · {r.name}
                  </p>
                  <p className="text-xs text-ink-soft">
                    {r.rollNo ?? '—'} · {formatDateTime(r.allocatedAt)}
                  </p>
                </div>
                <Button variant="danger" size="sm" className="shrink-0" onClick={() => vacate(r)}>
                  Vacate
                </Button>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto surface-card md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-canvas text-xs text-ink-soft">
                <tr>
                  <th className="px-4 py-3 font-semibold">Room</th>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Roll no.</th>
                  <th className="px-4 py-3 font-semibold">Allocated</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.residents.map((r) => (
                  <tr key={r.allocationId}>
                    <td className="px-4 py-3 font-semibold">{r.roomNumber}</td>
                    <td className="px-4 py-3">{r.name}</td>
                    <td className="px-4 py-3 text-ink-soft">{r.rollNo ?? '—'}</td>
                    <td className="px-4 py-3 text-ink-soft">{formatDateTime(r.allocatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="danger" size="sm" onClick={() => vacate(r)}>
                        Vacate
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <Harmony rooms={report.harmony} />
    </div>
  );
}

/** Shared rooms, worst fit first: match between residents (scores only) and their own ratings. */
function Harmony({ rooms }: { rooms: RoomHarmony[] }) {
  if (!rooms.length) return null;
  const flagged = rooms.filter((r) => r.notAMatch || (r.score !== null && r.score < 50) || (r.rating !== null && r.rating <= 2)).length;
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-bold sm:text-lg">Roommate harmony</h3>
          <p className="text-sm text-ink-soft">
            How well people sharing a room match, from their lifestyle preferences (you never see their answers), and their own ratings after a few weeks.
            {flagged ? ` ${flagged} room${flagged === 1 ? '' : 's'} may need a look.` : ''}
          </p>
        </div>
      </div>
      <ul className="surface-card divide-y divide-black/[0.06] overflow-hidden">
        {rooms.map((h) => {
          const risky = h.notAMatch || (h.score !== null && h.score < 50) || (h.rating !== null && h.rating <= 2);
          return (
            <li key={h.roomId} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-5">
              <span className="w-16 font-bold">{h.roomNumber}</span>
              <span className="min-w-0 flex-1 text-sm text-ink-soft">
                {h.occupants} sharing · {h.profiled} with preferences
                {h.comments.length > 0 && <span className="mt-1 block truncate text-ink">“{h.comments[0]}”</span>}
              </span>
              {h.score === null && !h.notAMatch ? <span className="text-xs text-ink-soft">Not enough preferences</span> : <MatchBadge score={h.score} notAMatch={h.notAMatch} />}
              <span className="w-24 text-right text-sm tabular-nums text-ink-soft">{h.rating !== null ? `★ ${h.rating} (${h.ratings})` : 'No ratings'}</span>
              {risky && <span className="rounded-full bg-danger/10 px-2 py-0.5 text-xs font-semibold text-danger">Check in</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
