import { deriveRoomStatus } from '@haas/shared';
import { effectiveStatus } from '../src/windows/window-status';

const now = new Date('2026-10-10T12:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe('effective window status', () => {
  it.each([
    ['scheduled, not started', 'scheduled', 1, 2, 'scheduled'],
    ['scheduled, start passed', 'scheduled', -1, 2, 'open'],
    ['scheduled, already ended', 'scheduled', -2, -1, 'closed'],
    ['open, running', 'open', -1, 1, 'open'],
    ['open, end passed', 'open', -2, -1, 'closed'],
    ['opened early (start in future)', 'open', 1, 2, 'open'],
    ['manually closed mid-window', 'closed', -1, 1, 'closed'],
  ] as const)('%s → %s', (_, status, start, end, expected) => {
    expect(effectiveStatus({ status, startAt: at(start), endAt: at(end) }, now)).toBe(expected);
  });
});

describe('room status from occupancy', () => {
  it.each([
    [0, 2, false, 'available'],
    [1, 2, false, 'partial'],
    [2, 2, false, 'full'],
    [1, 2, true, 'maintenance'],
    [0, 1, true, 'maintenance'],
  ] as const)('%i/%i maintenance=%s → %s', (occ, cap, m, expected) => {
    expect(deriveRoomStatus(occ, cap, m)).toBe(expected);
  });
});
