import type { HostelSummary } from '@haas/shared';
import { formatDateTime } from '@/lib/format';

/** Allocation window state for a hostel: open now, upcoming, or none. */
export function WindowBadge({ window: w }: { window: HostelSummary['window'] }) {
  if (!w) return <p className="inline-flex rounded-full bg-ink/5 px-2.5 py-1 text-xs font-medium text-ink-soft">No window scheduled</p>;
  if (w.status === 'open') {
    return (
      <p className="inline-flex items-center gap-1.5 rounded-full bg-bmu-mint/15 px-2.5 py-1 text-xs font-semibold text-success">
        <span className="size-1.5 rounded-full bg-success" aria-hidden /> Open until {formatDateTime(w.endAt)}
      </p>
    );
  }
  return (
    <p className="inline-flex rounded-full bg-bmu-amber/15 px-2.5 py-1 text-xs font-semibold text-bmu-bark">
      Opens {formatDateTime(w.startAt)}
    </p>
  );
}
