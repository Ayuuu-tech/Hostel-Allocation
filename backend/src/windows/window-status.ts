import { WindowStatus } from '@prisma/client';

interface WindowTimes {
  status: WindowStatus;
  startAt: Date;
  endAt: Date;
}

/**
 * What a window's status is right now. Stored status covers manual open/close; the clock covers
 * scheduled starts and ends, so correctness never waits for the background sync.
 */
export function effectiveStatus(w: WindowTimes, now = new Date()): WindowStatus {
  if (w.status === 'closed' || w.endAt <= now) return 'closed';
  if (w.status === 'open' || w.startAt <= now) return 'open';
  return 'scheduled';
}
