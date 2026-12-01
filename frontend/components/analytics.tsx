'use client';

import { COMPLAINT_STATUS_LABEL, COMPLAINT_STATUSES, type Analytics } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { categoryLabel } from './complaint-parts';
import { CARD, Section } from './layout';
import { Alert, Spinner } from './ui';

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

function Kpi({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent: string }) {
  return (
    <div className={`${CARD} accent-top p-4 sm:p-5 ${accent}`}>
      <p className="text-sm text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
      {sub && <p className="mt-1 text-xs text-ink-soft">{sub}</p>}
    </div>
  );
}

const SEGMENTS = [
  { key: 'occupied', label: 'Occupied', color: 'bg-bmu-orange' },
  { key: 'free', label: 'Free', color: 'bg-bmu-mint' },
  { key: 'blocked', label: 'Blocked (maintenance)', color: 'bg-ink-soft/50' },
] as const;

/** Stacked bar per hostel: occupied | free | blocked, with the numbers written out. */
function OccupancyChart({ data }: { data: Analytics['occupancy'] }) {
  return (
    <div className={`${CARD} p-5 sm:p-6`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-bold sm:text-lg">Beds by hostel</h3>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft" aria-label="Legend">
          {SEGMENTS.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className={`size-2.5 rounded-sm ${s.color}`} aria-hidden /> {s.label}
            </li>
          ))}
        </ul>
      </div>
      <ul className="space-y-3">
        {data.map((h) => (
          <li key={h.hostelId} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[11rem_1fr_auto]">
            <span className="truncate" title={h.name}>
              {h.name}
            </span>
            <span className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-line" role="img" aria-label={`${h.name}: ${h.occupied} occupied, ${h.free} free, ${h.blocked} blocked of ${h.beds} beds`}>
              {SEGMENTS.map((s) =>
                h[s.key] > 0 ? (
                  <span key={s.key} className={`h-full first:rounded-l-full last:rounded-r-full ${s.color}`} style={{ width: `${(h[s.key] / Math.max(h.beds, 1)) * 100}%` }} title={`${s.label}: ${h[s.key]}`} />
                ) : null,
              )}
            </span>
            <span className="text-right tabular-nums text-ink-soft">
              <span className="font-semibold text-ink">{h.occupied}</span>/{h.beds}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** New allocations per day (single series, one hue). */
function DailyBars({ data }: { data: Analytics['allocationsByDay'] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((n, d) => n + d.count, 0);
  const fmt = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <div className={`${CARD} p-5 sm:p-6`}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="text-base font-bold sm:text-lg">New allocations, last 14 days</h3>
        <span className="text-sm tabular-nums text-ink-soft">{total} total</span>
      </div>
      <div className="flex h-40 items-end gap-1 border-b border-line sm:gap-1.5" role="img" aria-label={`New allocations per day, ${total} in 14 days`}>
        {data.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${fmt(d.day)}: ${d.count}`}>
            {d.count > 0 && <span className="mb-1 text-center text-[10px] tabular-nums text-ink-soft">{d.count}</span>}
            <span className="block rounded-t bg-bmu-blue transition-opacity group-hover:opacity-80" style={{ height: `${(d.count / max) * 80}%`, minHeight: d.count ? 4 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-soft">
        <span>{fmt(data[0].day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

/** Horizontal meters for a short list of counts (one hue). */
function CountList({ title, rows, note }: { title: string; rows: { label: string; count: number }[]; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className={`${CARD} p-5 sm:p-6`}>
      <h3 className="mb-4 text-base font-bold sm:text-lg">{title}</h3>
      {rows.every((r) => r.count === 0) ? (
        <p className="text-sm text-ink-soft">Nothing yet.</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-sm">
              <span className="truncate text-ink-soft">{r.label}</span>
              <span className="h-2 rounded-full bg-line">
                <span className="block h-full rounded-full bg-bmu-plum" style={{ width: `${(r.count / max) * 100}%` }} title={`${r.label}: ${r.count}`} />
              </span>
              <span className="text-right tabular-nums">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-4 text-xs text-ink-soft">{note}</p>}
    </div>
  );
}

/** Dashboard analytics for admins (all hostels) and wardens (their hostels). */
export function AnalyticsPanel() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<Analytics>('/manage/analytics').then(setData), []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const t = data.totals;
  const c = data.complaints;
  const openComplaints = c.byStatus.open + c.byStatus.reopened + c.byStatus.in_progress;

  return (
    <Section title="Analytics" hint={data.scope ? 'Your hostels' : 'All hostels'}>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {data.students ? (
          <>
            <Kpi label="Students registered" value={data.students.registered} sub={`${data.students.completedRegistration} completed registration`} accent="border-t-bmu-blue" />
            <Kpi label="With a room" value={data.students.allocated} sub={`${pct(data.students.allocated, data.students.completedRegistration)}% of registered students`} accent="border-t-bmu-mint" />
          </>
        ) : (
          <>
            <Kpi label="Beds occupied" value={`${pct(t.occupied, t.beds)}%`} sub={`${t.occupied} of ${t.beds}`} accent="border-t-bmu-orange" />
            <Kpi label="Beds free" value={t.free} sub={t.blocked ? `${t.blocked} more blocked by maintenance` : 'none blocked'} accent="border-t-bmu-mint" />
          </>
        )}
        <Kpi label="Open complaints" value={openComplaints} sub={c.medianHoursToResolve === null ? 'no resolutions yet' : `median ${c.medianHoursToResolve} h to resolve`} accent="border-t-bmu-flame" />
        <Kpi label={data.students ? 'Pending preferences' : 'Swaps pending'} value={data.students ? data.students.pendingPreferences : data.swaps.pending} sub={`${data.swaps.applied} swaps applied so far`} accent="border-t-bmu-plum" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <OccupancyChart data={data.occupancy} />
        <DailyBars data={data.allocationsByDay} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <CountList title="Complaints by status" rows={COMPLAINT_STATUSES.map((s) => ({ label: COMPLAINT_STATUS_LABEL[s], count: c.byStatus[s] }))} />
        <CountList
          title="Complaints by category"
          rows={c.byCategory.map((r) => ({ label: categoryLabel(r.category), count: r.count }))}
          note={c.byCategory.length ? 'Shows what breaks most often, for maintenance planning.' : undefined}
        />
      </div>
    </Section>
  );
}
