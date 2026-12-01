import { LEAVE_STATUS_LABEL, LEAVE_TYPES, type LeaveStatus, type LeaveView } from '@haas/shared';

const STATUS_STYLE: Record<LeaveStatus, string> = {
  pending: 'bg-bmu-amber/20 text-bmu-bark',
  approved: 'bg-bmu-mint/15 text-success',
  rejected: 'bg-bmu-flame/10 text-danger',
  cancelled: 'bg-ink/10 text-ink-soft',
  out: 'bg-bmu-blue/10 text-bmu-blue',
  returned: 'bg-ink/[0.06] text-ink-soft',
};

export function LeaveStatusBadge({ leave }: { leave: Pick<LeaveView, 'status' | 'overdue'> }) {
  if (leave.overdue) return <span className="inline-flex rounded-full bg-danger px-2.5 py-0.5 text-xs font-semibold text-white">Overdue</span>;
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[leave.status]}`}>{LEAVE_STATUS_LABEL[leave.status]}</span>;
}

export const leaveTypeLabel = (t: LeaveView['type']) => LEAVE_TYPES.find((x) => x.value === t)?.label ?? t;

const DAY = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** "Sat, 21 Nov, 5:00 pm → Sun, 22 Nov, 8:00 pm" (the date is said once for a same-day leave). */
export function leaveWhen(l: Pick<LeaveView, 'fromAt' | 'toAt'>) {
  const from = new Date(l.fromAt);
  const to = new Date(l.toAt);
  const sameDay = from.toDateString() === to.toDateString();
  return `${DAY.format(from)}, ${TIME.format(from)} → ${sameDay ? '' : `${DAY.format(to)}, `}${TIME.format(to)}`;
}
