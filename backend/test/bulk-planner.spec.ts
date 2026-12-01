import { planBulk, PlannerRow } from '../src/bulk/bulk-planner';
import type { CandidateRoom } from '../src/preferences/planner';

const room = (id: string, hostelId: string, roomNumber: string, capacity: number, currentOccupancy = 0, maintenance = false): CandidateRoom => ({
  id,
  hostelId,
  floor: Number(roomNumber[0]),
  roomNumber,
  capacity,
  currentOccupancy,
  status: maintenance ? 'maintenance' : currentOccupancy >= capacity ? 'full' : currentOccupancy ? 'partial' : 'available',
});

// H1: 101 double (empty), 102 triple (1 taken), 103 single (maintenance), 104 triple (empty). H2: 201 double.
const ROOMS = [room('r101', 'H1', '101', 2), room('r102', 'H1', '102', 3, 1), room('r103', 'H1', '103', 1, 0, true), room('r104', 'H1', '104', 3), room('r201', 'H2', '201', 2)];
const name = (id: string) => ({ H1: 'Bhagat Singh Hostel', H2: 'Ratan Tata Hostel' })[id] ?? id;
let n = 0;
const row = (o: Partial<PlannerRow> = {}): PlannerRow => ({ line: ++n + 1, studentId: `s${n}`, eligibleHostelIds: ['H1', 'H2'], hostelId: null, roomNumber: null, group: null, ...o });
const plan = (rows: PlannerRow[], rooms = ROOMS, allowed: string[] | null = null) => planBulk(rows, rooms, allowed, name);

describe('planBulk', () => {
  it('fills partly-filled rooms first, then empty ones in floor/number order', () => {
    const d = plan([row(), row(), row(), row()]);
    expect(d.map((x) => x.roomId)).toEqual(['r102', 'r102', 'r101', 'r101']);
    expect(d.every((x) => !x.error && !x.warning)).toBe(true);
  });

  it('puts a group in one room, preferring an exact fit', () => {
    const d = plan([row({ group: 'G1' }), row(), row({ group: 'g1 ' }), row({ group: 'G1' })]);
    // three members → the empty triple 104 (exact fit); the loner then takes the partly-filled 102
    expect(d.map((x) => x.roomId)).toEqual(['r104', 'r102', 'r104', 'r104']);
  });

  it('fills one hostel before starting the next', () => {
    const rooms = [room('a1', 'H1', '101', 1), room('b1', 'H2', '101', 1), room('a2', 'H1', '102', 1)];
    expect(plan([row(), row(), row()], rooms).map((x) => x.roomId)).toEqual(['a1', 'a2', 'b1']);
  });

  it('uses the hostel and room asked for in the file', () => {
    const d = plan([row({ hostelId: 'H2' }), row({ hostelId: 'H1', roomNumber: '104' })]);
    expect(d.map((x) => x.roomId)).toEqual(['r201', 'r104']);
  });

  it('explains why an asked-for room cannot be used', () => {
    const full = [room('r1', 'H1', '101', 1, 1)];
    expect(plan([row({ hostelId: 'H1', roomNumber: '101' })], full)[0].error).toEqual({ code: 'room_unavailable', message: 'Room 101 is full.' });
    expect(plan([row({ hostelId: 'H1', roomNumber: '103' })])[0].error).toEqual({ code: 'room_unavailable', message: 'Room 103 is closed for maintenance.' });
    expect(plan([row({ hostelId: 'H1', roomNumber: '999' })])[0].error?.code).toBe('room_not_found');
    const twoGroup = plan([row({ group: 'A', hostelId: 'H1', roomNumber: '102' }), row({ group: 'A' }), row({ group: 'A' })]);
    expect(twoGroup[0].error).toEqual({ code: 'room_unavailable', message: 'Room 102 has 2 free beds, not 3.' });
  });

  it('asks for the hostel when a room number exists in several hostels', () => {
    const rooms = [room('a', 'H1', '201', 2), room('b', 'H2', '201', 2)];
    expect(plan([row({ roomNumber: '201' })], rooms)[0].error?.message).toBe('Room 201 exists in several hostels; add the hostel column so we know which.');
  });

  it('refuses a hostel the student is not eligible for (gender or rules)', () => {
    const d = plan([row({ eligibleHostelIds: ['H2'], hostelId: 'H1' })]);
    expect(d[0]).toMatchObject({ roomId: null, error: { code: 'not_eligible', message: 'Not eligible for Bhagat Singh Hostel (gender or eligibility rules).' } });
    expect(plan([row({ eligibleHostelIds: [] })])[0].error?.code).toBe('not_eligible');
  });

  it('keeps a warden to their own hostels', () => {
    const d = plan([row(), row({ eligibleHostelIds: ['H1'] })], ROOMS, ['H2']);
    expect(d[0].roomId).toBe('r201');
    expect(d[1].error).toEqual({ code: 'not_eligible', message: 'Not eligible for any hostel you manage (gender or eligibility rules).' });
  });

  it('splits a group that fits no single room, with a warning', () => {
    const rooms = [room('d1', 'H1', '101', 2), room('d2', 'H1', '102', 2)];
    const d = plan([row({ group: 'BIG' }), row({ group: 'BIG' }), row({ group: 'BIG' })], rooms);
    expect(d.map((x) => x.roomId)).toEqual(['d1', 'd1', 'd2']);
    expect(d.every((x) => x.warning === 'Group "BIG" didn\'t fit in one room, so its members were placed separately.')).toBe(true);
  });

  it('reports when beds run out, and never overfills a room', () => {
    const rooms = [room('only', 'H1', '101', 2)];
    const h1 = { eligibleHostelIds: ['H1'] };
    const d = plan([row(h1), row(h1), row(h1)], rooms);
    expect(d.map((x) => x.roomId)).toEqual(['only', 'only', null]);
    expect(d[2].error).toEqual({ code: 'no_capacity', message: 'No free bed left in Bhagat Singh Hostel.' });
  });
});

describe('rankByFit (roommate matching)', () => {
  const { rankByFit } = require('../src/preferences/planner');
  it('good-fit partly-filled rooms first (best first), then empty, then poor fits, ruled-out last', () => {
    const rooms = [room('poor', 'H1', '101', 2, 1), room('empty', 'H1', '102', 2), room('great', 'H1', '103', 2, 1), room('good', 'H1', '104', 2, 1), room('no', 'H1', '105', 2, 1), room('unknown', 'H1', '106', 2, 1)];
    const fits: Record<string, { score: number | null; notAMatch: boolean } | null> = {
      poor: { score: 30, notAMatch: false },
      empty: null,
      great: { score: 95, notAMatch: false },
      good: { score: 70, notAMatch: false },
      no: { score: 0, notAMatch: true },
      unknown: null,
    };
    expect(rankByFit(rooms, (id: string) => fits[id]).map((r: { id: string }) => r.id)).toEqual(['great', 'good', 'unknown', 'empty', 'poor', 'no']);
  });

  it('planBulk with a fit places a student with the compatible occupant', () => {
    const rooms = [room('withOwl', 'H1', '101', 2, 1), room('withEarly', 'H1', '102', 2, 1)];
    const fit = (ids: string[], roomId: string) => ({ score: ids[0] === 'early' ? (roomId === 'withEarly' ? 95 : 20) : null, notAMatch: false });
    const d = planBulk([{ line: 2, studentId: 'early', eligibleHostelIds: ['H1'], hostelId: null, roomNumber: null, group: null }], rooms, null, name, fit);
    expect(d[0]).toMatchObject({ roomId: 'withEarly', match: { score: 95 } });
  });
});
