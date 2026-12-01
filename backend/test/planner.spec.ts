import { CandidateRoom, orderCandidates, PlanInput, planAllocations } from '../src/preferences/planner';

const room = (id: string, hostelId: string, capacity: number, currentOccupancy = 0, extra: Partial<CandidateRoom> = {}): CandidateRoom => ({
  id,
  hostelId,
  floor: 1,
  roomNumber: id,
  capacity,
  currentOccupancy,
  status: currentOccupancy === 0 ? 'available' : currentOccupancy >= capacity ? 'full' : 'partial',
  ...extra,
});
const pref = (studentId: string, ranked: string[], extra: Partial<PlanInput> = {}): PlanInput => ({
  preferenceId: `p-${studentId}`,
  studentId,
  rankedHostelIds: ranked,
  active: true,
  hasRoom: false,
  eligibleHostelIds: ['A', 'B', 'C'],
  ...extra,
});

describe('room ordering', () => {
  it('offers partly-filled rooms first, then by floor and number; never full or maintenance', () => {
    const rooms = [
      room('103', 'A', 2),
      room('101', 'A', 2, 2), // full
      room('102', 'A', 3, 1), // partial
      room('201', 'A', 2, 0, { floor: 2 }),
      room('104', 'A', 2, 0, { status: 'maintenance' }),
      room('110', 'A', 2),
    ];
    expect(orderCandidates(rooms).map((r) => r.id)).toEqual(['102', '103', '110', '201']);
  });
});

describe('planAllocations', () => {
  it('gives each student their highest-ranked hostel with a free bed', () => {
    const plan = planAllocations([pref('s1', ['B', 'A'])], [room('a1', 'A', 2), room('b1', 'B', 2)]);
    expect(plan[0]).toMatchObject({ outcome: 'allocated', hostelId: 'B', roomId: 'b1', rank: 1 });
  });

  it('is first come, first served: when beds run out, later submitters fall to lower ranks or none', () => {
    const plan = planAllocations(
      [pref('early', ['A']), pref('middle', ['A', 'B']), pref('late', ['A'])],
      [room('a1', 'A', 1), room('b1', 'B', 1)],
    );
    expect(plan.map((p) => [p.studentId, p.outcome, p.hostelId, p.rank])).toEqual([
      ['early', 'allocated', 'A', 1],
      ['middle', 'allocated', 'B', 2],
      ['late', 'no_capacity', null, null],
    ]);
  });

  it('never exceeds any room’s capacity', () => {
    const rooms = [room('a1', 'A', 3), room('a2', 'A', 2, 1)];
    const plan = planAllocations(Array.from({ length: 10 }, (_, i) => pref(`s${i}`, ['A'])), rooms);
    const perRoom = new Map<string, number>();
    plan.forEach((p) => p.roomId && perRoom.set(p.roomId, (perRoom.get(p.roomId) ?? 0) + 1));
    expect(perRoom.get('a1')).toBe(3);
    expect(perRoom.get('a2')).toBe(1); // one bed was already taken
    expect(plan.filter((p) => p.outcome === 'allocated')).toHaveLength(4);
  });

  it('skips hostels the student is no longer eligible for (gender or rules changed)', () => {
    const plan = planAllocations([pref('s', ['A', 'B'], { eligibleHostelIds: ['B'] })], [room('a1', 'A', 2), room('b1', 'B', 2)]);
    expect(plan[0]).toMatchObject({ outcome: 'allocated', hostelId: 'B', rank: 2 });
    expect(planAllocations([pref('s', ['A'], { eligibleHostelIds: ['C'] })], [room('a1', 'A', 2)])[0].outcome).toBe('not_eligible');
  });

  it('skips students who already have a room or are not active, without using a bed', () => {
    const plan = planAllocations(
      [pref('roomed', ['A'], { hasRoom: true }), pref('suspended', ['A'], { active: false }), pref('next', ['A'])],
      [room('a1', 'A', 1)],
    );
    expect(plan.map((p) => p.outcome)).toEqual(['already_allocated', 'inactive', 'allocated']);
  });

  it('does not modify the rooms passed in', () => {
    const rooms = [room('a1', 'A', 2)];
    planAllocations([pref('s', ['A'])], rooms);
    expect(rooms[0].currentOccupancy).toBe(0);
  });
});
