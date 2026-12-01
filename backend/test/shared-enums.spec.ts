import * as Prisma from '@prisma/client';
import * as Shared from '@haas/shared';

// The frontend uses @haas/shared and never sees Prisma, so the two must stay identical.
const pairs: [string, readonly string[], Record<string, string>][] = [
  ['Role', Shared.ROLES, Prisma.Role],
  ['Gender', Shared.GENDERS, Prisma.Gender],
  ['UserStatus', Shared.USER_STATUSES, Prisma.UserStatus],
  ['RoomType', Shared.ROOM_TYPES, Prisma.RoomType],
  ['RoomStatus', Shared.ROOM_STATUSES, Prisma.RoomStatus],
  ['AllocationStatus', Shared.ALLOCATION_STATUSES, Prisma.AllocationStatus],
  ['SwapStatus', Shared.SWAP_STATUSES, Prisma.SwapStatus],
  ['WindowStatus', Shared.WINDOW_STATUSES, Prisma.WindowStatus],
  ['ComplaintStatus', Shared.COMPLAINT_STATUSES, Prisma.ComplaintStatus],
  ['PreferenceOutcome', Shared.PREFERENCE_OUTCOMES, Prisma.PreferenceOutcome],
  ['RunStatus', Shared.RUN_STATUSES, Prisma.RunStatus],
];

describe('shared enums mirror the Prisma schema', () => {
  it.each(pairs)('%s', (_name, shared, prisma) => {
    expect([...shared].sort()).toEqual(Object.values(prisma).sort());
  });
});
