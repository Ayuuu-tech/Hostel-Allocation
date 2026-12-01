/**
 * CONCURRENCY SUITE: proves room selection never double-books.
 *
 * Every test fires requests in parallel over real HTTP against a running app, then checks
 * the invariant with assertNoOverbooking: occupancy == active allocations ≤ capacity for every
 * room, and no student holds two active allocations.
 *
 * Run alone with:  npm run test:concurrency
 */
import { INestApplication } from '@nestjs/common';
import type { Hostel } from '@prisma/client';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, listen, openWindow, post, room, students } from './fixtures';
import { createApp, login, prismaOf, SEED } from './helpers';

jest.setTimeout(60_000);

describe('room selection under concurrency', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let base: string;
  let hostel: Hostel;
  let wardenToken: string;
  const select = (roomId: string, token: string) => post(`${base}/api/rooms/${roomId}/select`, token);
  const tally = (results: { status: number; body: { code?: string } }[]) => ({
    ok: results.filter((r) => r.status === 201).length,
    codes: results.filter((r) => r.status !== 201).map((r) => `${r.status} ${r.body.code}`),
  });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    base = await listen(app);
    const fx = await hostelWithWarden(app);
    hostel = fx.hostel;
    wardenToken = fx.warden.token;
    await openWindow(app, hostel.id);
  });
  afterEach(() => assertNoOverbooking(app, hostel.id));
  afterAll(() => app.close());

  it('40 students race for a triple: exactly 3 get a bed, 37 are told it was taken', async () => {
    const r = await room(app, hostel.id, 'triple');
    const crowd = await students(app, 40);

    const { ok, codes } = tally(await Promise.all(crowd.map((s) => select(r.id, s.token))));

    expect(ok).toBe(3);
    expect(codes).toHaveLength(37);
    expect(new Set(codes)).toEqual(new Set(['409 ROOM_FULL']));
    const after = await prisma.room.findUniqueOrThrow({ where: { id: r.id } });
    expect(after).toMatchObject({ currentOccupancy: 3, status: 'full' });
  });

  it('30 students race for the LAST bed of a double: exactly 1 wins', async () => {
    const r = await room(app, hostel.id, 'double');
    const [first, ...crowd] = await students(app, 31);
    expect((await select(r.id, first.token)).status).toBe(201); // one bed left now

    const { ok, codes } = tally(await Promise.all(crowd.map((s) => select(r.id, s.token))));

    expect(ok).toBe(1);
    expect(codes.every((c) => c === '409 ROOM_FULL')).toBe(true);
    expect((await prisma.room.findUniqueOrThrow({ where: { id: r.id } })).currentOccupancy).toBe(2);
  });

  it('is stable across repeated rounds: 10 rounds × 20 students on a single → 1 winner each', async () => {
    for (let round = 0; round < 10; round++) {
      const r = await room(app, hostel.id, 'single');
      const crowd = await students(app, 20);
      const { ok } = tally(await Promise.all(crowd.map((s) => select(r.id, s.token))));
      expect({ round, ok }).toEqual({ round, ok: 1 });
    }
  });

  it('60 students scattered across 5 rooms (11 beds): exactly 11 allocations, no room over capacity', async () => {
    const rooms = await Promise.all((['single', 'double', 'double', 'triple', 'triple'] as const).map((t) => room(app, hostel.id, t)));
    const crowd = await students(app, 60);
    // Each student tries rooms in their own random order until one works, like a real rush.
    const attempt = async (s: { token: string }) => {
      for (const r of [...rooms].sort(() => Math.random() - 0.5)) {
        const res = await select(r.id, s.token);
        if (res.status === 201) return true;
        expect(res.body.code).toBe('ROOM_FULL');
      }
      return false;
    };

    const won = (await Promise.all(crowd.map(attempt))).filter(Boolean).length;

    expect(won).toBe(11);
    const totals = await prisma.room.aggregate({ where: { id: { in: rooms.map((r) => r.id) } }, _sum: { currentOccupancy: true } });
    expect(totals._sum.currentOccupancy).toBe(11);
  });

  it('one student firing at 6 rooms at once gets exactly one; the others roll back cleanly', async () => {
    const rooms = await Promise.all(Array.from({ length: 6 }, () => room(app, hostel.id, 'triple')));
    const [s] = await students(app, 1);

    const { ok, codes } = tally(await Promise.all(rooms.map((r) => select(r.id, s.token))));

    expect(ok).toBe(1);
    expect(codes.every((c) => c === '409 ALREADY_ALLOCATED')).toBe(true);
    const total = await prisma.room.aggregate({ where: { id: { in: rooms.map((r) => r.id) } }, _sum: { currentOccupancy: true } });
    expect(total._sum.currentOccupancy).toBe(1); // losing transactions' increments were rolled back
  });

  it('a warden flagging maintenance mid-rush: nobody gets in after the flag, counts stay consistent', async () => {
    const r = await room(app, hostel.id, 'triple');
    const crowd = await students(app, 20);
    const flag = () =>
      fetch(`${base}/api/manage/rooms/${r.id}/maintenance`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${wardenToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ maintenance: true }),
      });

    const [results, flagRes] = await Promise.all([Promise.all(crowd.map((s) => select(r.id, s.token))), flag()]);

    expect(flagRes.status).toBe(200);
    const { ok, codes } = tally(results);
    expect(ok).toBeLessThanOrEqual(3);
    expect(codes.every((c) => c === '409 ROOM_FULL' || c === '409 ROOM_MAINTENANCE')).toBe(true);
    const [late] = await students(app, 1);
    expect((await select(r.id, late.token)).body.code).toBe('ROOM_MAINTENANCE');
  });

  it('the window closing mid-rush: selections after the close are refused, counts stay consistent', async () => {
    const r = await room(app, hostel.id, 'triple');
    const crowd = await students(app, 20);
    const live = await prisma.allocationWindow.findFirstOrThrow({ where: { hostelId: hostel.id, status: 'open' } });
    const close = () =>
      fetch(`${base}/api/manage/hostels/${hostel.id}/windows/${live.id}/close`, { method: 'POST', headers: { Authorization: `Bearer ${wardenToken}` } });

    const [results, closeRes] = await Promise.all([Promise.all(crowd.map((s) => select(r.id, s.token))), close()]);

    expect(closeRes.status).toBe(200);
    const { ok, codes } = tally(results);
    expect(ok).toBeLessThanOrEqual(3);
    expect(codes.every((c) => c === '409 ROOM_FULL' || c === '403 WINDOW_CLOSED')).toBe(true);
    const [late] = await students(app, 1);
    expect((await select(r.id, late.token)).body.code).toBe('WINDOW_CLOSED');
    await openWindow(app, hostel.id); // leave the hostel open for any later test
  });

  describe('swaps', () => {
    let adminToken: string;
    const json = (method: string, path: string, token: string, body: object) =>
      fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(
        async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }),
      );
    const requestSwap = (token: string, body: object) => json('POST', '/api/swaps', token, { reason: 'concurrency test swap', ...body });
    const approve = (id: string) => json('POST', `/api/manage/swaps/${id}/approve`, adminToken, {});
    beforeAll(async () => {
      adminToken = (await login(app, SEED.admin)).token;
    });

    it('10 simultaneous approvals of the same swap apply it exactly once', async () => {
      const [from, to] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [s] = await students(app, 1);
      await select(from.id, s.token);
      const swap = (await requestSwap(s.token, { targetRoomId: to.id })).body;

      const results = await Promise.all(Array.from({ length: 10 }, () => approve(swap.id)));

      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(9);
      expect(await prisma.allocation.count({ where: { studentId: s.id } })).toBe(2); // one swapped_out + one active, not more
    });

    it('a move swap into the last bed racing 20 students: exactly one occupant gets it', async () => {
      const [from, last] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'single')]);
      const [mover, ...crowd] = await students(app, 21);
      await select(from.id, mover.token);
      const swap = (await requestSwap(mover.token, { targetRoomId: last.id })).body;
      expect(swap.status).toBe('pending');

      const [approval, ...picks] = await Promise.all([approve(swap.id), ...crowd.map((c) => select(last.id, c.token))]);

      const winners = picks.filter((p) => p.status === 201).length + (approval.status === 200 ? 1 : 0);
      expect(winners).toBe(1);
      expect((await prisma.room.findUniqueOrThrow({ where: { id: last.id } })).currentOccupancy).toBe(1);
    });

    it('two exchanges with the same partner approved at once: one applies, the other is refused (no deadlock)', async () => {
      const [ra, rb, rc] = await Promise.all([room(app, hostel.id, 'single'), room(app, hostel.id, 'single'), room(app, hostel.id, 'single')]);
      const [a, b, c] = await students(app, 3);
      await select(ra.id, a.token);
      await select(rb.id, b.token);
      await select(rc.id, c.token);
      const s1 = (await requestSwap(a.token, { targetRollNo: b.rollNo })).body;
      const s2 = (await requestSwap(c.token, { targetRollNo: b.rollNo })).body;

      const results = await Promise.all([approve(s1.id), approve(s2.id)]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const rooms = await prisma.room.findMany({ where: { id: { in: [ra.id, rb.id, rc.id] } } });
      expect(rooms.every((r) => r.currentOccupancy === 1)).toBe(true); // three students, three singles, still one each
    });
  });

  describe('preference batch runs', () => {
    let adminToken: string;
    const put = (path: string, token: string, body: object) =>
      fetch(`${base}${path}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const runNow = () => fetch(`${base}/api/admin/allocation-runs`, { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` } }).then((r) => r.status);
    beforeAll(async () => {
      adminToken = (await login(app, SEED.admin)).token;
    });

    it('5 runs triggered at once: exactly one proceeds, the rest get 409', async () => {
      const statuses = await Promise.all(Array.from({ length: 5 }, runNow));
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(4);
      expect(await prisma.allocationRun.count({ where: { status: 'running' } })).toBe(0);
    });

    it('a run racing 20 students live-booking the same last bed: exactly one occupant', async () => {
      const last = await room(app, hostel.id, 'single');
      const [batchStudent, ...crowd] = await students(app, 21);
      expect((await put('/api/preferences/me', batchStudent.token, { rankedHostelIds: [hostel.id] })).status).toBe(200);
      // Only this room may be free for the batch student, so fill every other room in the hostel first.
      const others = await prisma.room.findMany({ where: { hostelId: hostel.id, id: { not: last.id }, status: { in: ['available', 'partial'] } } });
      for (const o of others) await prisma.room.update({ where: { id: o.id }, data: { status: 'maintenance' } });

      const [runStatus, ...picks] = await Promise.all([runNow(), ...crowd.map((c) => select(last.id, c.token))]);

      expect(runStatus).toBe(201);
      const pref = await prisma.preference.findFirstOrThrow({ where: { studentId: batchStudent.id } });
      const winners = picks.filter((p) => p.status === 201).length + (pref.outcome === 'allocated' ? 1 : 0);
      expect(winners).toBe(1);
      expect((await prisma.room.findUniqueOrThrow({ where: { id: last.id } })).currentOccupancy).toBe(1);
      for (const o of others) await prisma.room.update({ where: { id: o.id }, data: { status: o.status } });
    });

    it('withdrawing while a run processes you: either withdrawn or allocated, never both', async () => {
      const crowd = await students(app, 15);
      await Promise.all(Array.from({ length: 15 }, () => room(app, hostel.id, 'single')));
      for (const c of crowd) expect((await put('/api/preferences/me', c.token, { rankedHostelIds: [hostel.id] })).status).toBe(200);

      const withdraws = crowd.map((c) => fetch(`${base}/api/preferences/me`, { method: 'DELETE', headers: { Authorization: `Bearer ${c.token}` } }));
      await Promise.all([runNow(), ...withdraws]);

      for (const c of crowd) {
        const p = await prisma.preference.findFirstOrThrow({ where: { studentId: c.id }, orderBy: { submittedAt: 'desc' } });
        const has = await prisma.allocation.count({ where: { studentId: c.id, status: 'active' } });
        expect([p.outcome, has]).toEqual(p.outcome === 'allocated' ? ['allocated', 1] : ['withdrawn', 0]);
      }
    });
  });
});
