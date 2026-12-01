import type { SwapStatus, SwapView } from '@haas/shared';
import { formatDateTime } from '@/lib/format';

export const SWAP_BADGE: Record<SwapStatus, string> = {
  pending: 'bg-bmu-amber/20 text-bmu-bark',
  approved: 'bg-bmu-sky/15 text-bmu-blue',
  applied: 'bg-bmu-mint/15 text-success',
  rejected: 'bg-bmu-flame/10 text-danger',
  cancelled: 'bg-ink/10 text-ink-soft',
};

const room = (r: { roomNumber: string; hostel: { name: string } } | null) => (r ? `${r.hostel.name} ${r.roomNumber}` : '—');

/** One swap request, described the same way for students and admins. */
export function SwapSummary({ swap, children }: { swap: SwapView; children?: React.ReactNode }) {
  return (
    <div className="surface-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${SWAP_BADGE[swap.status]}`}>{swap.status}</span>
        <span className="text-xs text-ink-soft">{formatDateTime(swap.createdAt)}</span>
      </div>
      <p className="mt-2 font-semibold leading-snug">
        {swap.kind === 'move'
          ? `${swap.requester.name}: ${room(swap.requesterRoom)} → ${room(swap.targetRoom)}`
          : `${swap.requester.name} (${room(swap.requesterRoom)}) ⇄ ${swap.targetStudent?.name} (${room(swap.targetStudent?.room ?? null)})`}
      </p>
      <p className="mt-1 text-sm text-ink-soft">“{swap.reason}”</p>
      {swap.adminRemarks && (
        <p className="mt-2 text-sm">
          <span className="font-medium">{swap.admin?.name ?? 'Admin'}:</span> {swap.adminRemarks}
        </p>
      )}
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
