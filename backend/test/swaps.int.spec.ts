import { INestApplication } from '@nestjs/common';
import type { Hostel, Room } from '@prisma/client';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, openWindow, room, students } from './fixtures';
import { createApp, login, prismaOf, SEED } from './helpers';

type Student = Awaited<ReturnType<typeof students>>[number];

describe('allocations, swaps, overrides and audit log (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let hostel: Hostel; // male, window open
  let girls: Hostel;
  let wardenToken: string; // warden of `hostel`
  let otherWardenToken: string; // warden of `girls`
  let adminToken: string;
  const http = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const seat = async (r: Room, s: Student) => http().post(`/api/rooms/${r.id}/select`).set(as(s.token)).expect(201).then((x) => x.body);
  const activeRoom = async (studentId: string) => (await prisma.allocation.findFirst({ where: { studentId, status: 'active' } }))?.roomId;
  const occ = async (r: Room) => (await prisma.room.findUniqueOrThrow({ where: { id: r.id } })).currentOccupancy;
  const requestSwap = (s: Student, body: object) => http().post('/api/swaps').set(as(s.token)).send({ reason: 'Closer to my lab partners', ...body });
  const approve = (id: string, token = adminToken) => http().post(`/api/manage/swaps/${id}/approve`).set(as(token)).send({ remarks: 'ok' });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    ({ hostel, warden: { token: wardenToken } } = await hostelWithWarden(app, 'male'));
    ({ hostel: girls, warden: { token: otherWardenToken } } = await hostelWithWarden(app, 'female'));
    await openWindow(app, hostel.id);
    adminToken = (await login(app, SEED.admin)).token;
  });
  afterEach(async () => {
    await assertNoOverbooking(app, hostel.id);
    await assertNoOverbooking(app, girls.id);
  });
  afterAll(() => app.close());

  describe('move swap', () => {
    it('student requests → admin approves → moved atomically, history and audit recorded', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [a] = await students(app, 1);
      const first = await seat(r1, a);

      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      expect(swap).toMatchObject({ kind: 'move', status: 'pending', requesterRoom: { id: r1.id }, targetRoom: { id: r2.id } });

      const applied = (await approve(swap.id).expect(200)).body;
      expect(applied).toMatchObject({ status: 'applied', admin: { name: 'HAAS Administrator' }, adminRemarks: 'ok' });
      expect(await activeRoom(a.id)).toBe(r2.id);
      expect([await occ(r1), await occ(r2)]).toEqual([0, 1]);
      expect((await prisma.allocation.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('swapped_out');

      const history = (await http().get('/api/allocations/me/history').set(as(a.token)).expect(200)).body;
      expect(history.map((h: { status: string; room: { id: string } }) => [h.status, h.room.id])).toEqual([
        ['active', r2.id],
        ['swapped_out', r1.id],
      ]);

      const log = await prisma.auditLog.findMany({ where: { entityId: swap.id }, orderBy: { createdAt: 'asc' } });
      expect(log.map((l) => l.action)).toEqual(['swap.create', 'swap.approve']);
      expect(log[1]).toMatchObject({
        beforeState: { status: 'pending', from: { roomId: r1.id, currentOccupancy: 1 }, to: { roomId: r2.id, currentOccupancy: 0 } },
        afterState: { status: 'applied', from: { currentOccupancy: 0 }, to: { currentOccupancy: 1 } },
      });
    });
  });

  describe('exchange swap', () => {
    it('two students trade rooms in one transaction; the partner sees the request', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'single'), room(app, hostel.id, 'single')]);
      const [a, b] = await students(app, 2);
      await seat(r1, a);
      await seat(r2, b);

      const swap = (await requestSwap(a, { targetRollNo: b.rollNo.toLowerCase() }).expect(201)).body;
      expect(swap).toMatchObject({ kind: 'exchange', targetStudent: { id: b.id, room: { id: r2.id } } });
      const incoming = (await http().get('/api/swaps/mine').set(as(b.token)).expect(200)).body;
      expect(incoming.map((s: { id: string }) => s.id)).toContain(swap.id);

      await approve(swap.id).expect(200);
      expect([await activeRoom(a.id), await activeRoom(b.id)]).toEqual([r2.id, r1.id]);
      expect([await occ(r1), await occ(r2)]).toEqual([1, 1]); // both singles stay full, never over
    });
  });

  describe('request validation', () => {
    let a: Student;
    let r1: Room;
    beforeAll(async () => {
      r1 = await room(app, hostel.id, 'triple');
      [a] = await students(app, 1);
      await seat(r1, a);
    });

    it('needs exactly one target, a real reason, and a room of your own', async () => {
      const r2 = await room(app, hostel.id, 'double');
      const [roomless] = await students(app, 1);
      await requestSwap(roomless, { targetRoomId: r2.id }).expect(400);
      await requestSwap(a, {}).expect(400);
      await requestSwap(a, { targetRoomId: r2.id, targetRollNo: 'ABCDEF1' }).expect(400);
      await requestSwap(a, { targetRoomId: r2.id, reason: 'pls' }).expect(400);
      await requestSwap(a, { targetRoomId: r1.id }).expect(400); // already there
    });

    it('refuses full and maintenance rooms (409) and opposite-gender rooms (403)', async () => {
      const full = await room(app, hostel.id, 'single');
      await seat(full, (await students(app, 1))[0]);
      await requestSwap(a, { targetRoomId: full.id }).expect(409);

      const broken = await room(app, hostel.id, 'double');
      await prisma.room.update({ where: { id: broken.id }, data: { status: 'maintenance' } });
      await requestSwap(a, { targetRoomId: broken.id }).expect(409);

      const girlsRoom = await room(app, girls.id, 'double');
      expect((await requestSwap(a, { targetRoomId: girlsRoom.id }).expect(403)).body.message).toMatch(/gender-segregated/);
    });

    it('gives the same answer for unknown, opposite-gender, roomless and own roll numbers', async () => {
      const [girl] = await students(app, 1, 'female');
      await seat(await room(app, girls.id, 'double'), girl).catch(() => undefined); // girls hostel has no window: stays roomless either way
      const [roomless] = await students(app, 1);
      const messages = new Set<string>();
      for (const rollNo of ['ZZZZZZ999', girl.rollNo, roomless.rollNo, a.rollNo]) {
        messages.add((await requestSwap(a, { targetRollNo: rollNo }).expect(400)).body.message);
      }
      expect(messages.size).toBe(1);
    });

    it('allows one pending request at a time; cancelling frees the slot', async () => {
      const [r2, r3] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const s1 = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await requestSwap(a, { targetRoomId: r3.id }).expect(409);

      const [stranger] = await students(app, 1);
      await http().post(`/api/swaps/${s1.id}/cancel`).set(as(stranger.token)).expect(403);
      expect((await http().post(`/api/swaps/${s1.id}/cancel`).set(as(a.token)).expect(200)).body.status).toBe('cancelled');
      await http().post(`/api/swaps/${s1.id}/cancel`).set(as(a.token)).expect(409);
      await approve(s1.id).expect(409);

      const s2 = (await requestSwap(a, { targetRoomId: r3.id }).expect(201)).body;
      await http().post(`/api/swaps/${s2.id}/cancel`).set(as(a.token)).expect(200);
    });
  });

  describe('admin decisions', () => {
    it('reject needs remarks and is final', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [a] = await students(app, 1);
      await seat(r1, a);
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await http().post(`/api/manage/swaps/${swap.id}/reject`).set(as(adminToken)).send({}).expect(400);
      const res = await http().post(`/api/manage/swaps/${swap.id}/reject`).set(as(adminToken)).send({ remarks: 'Room reserved for staff' }).expect(200);
      expect(res.body).toMatchObject({ status: 'rejected', adminRemarks: 'Room reserved for staff' });
      await approve(swap.id).expect(409);
      expect(await activeRoom(a.id)).toBe(r1.id);
    });

    it('approval re-validates: if the student moved meanwhile, nothing is applied and it stays pending', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [a] = await students(app, 1);
      const alloc = await seat(r1, a);
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await http().post(`/api/manage/allocations/${alloc.id}/vacate`).set(as(wardenToken)).send({ reason: 'left campus' }).expect(200);

      expect((await approve(swap.id).expect(409)).body.message).toMatch(/no longer in room/);
      expect((await prisma.swapRequest.findUniqueOrThrow({ where: { id: swap.id } })).status).toBe('pending');
      expect(await occ(r2)).toBe(0);
    });

    it('approval re-validates capacity: a target room that filled up since the request is refused', async () => {
      const [r1, single] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'single')]);
      const [a, b] = await students(app, 2);
      await seat(r1, a);
      const swap = (await requestSwap(a, { targetRoomId: single.id }).expect(201)).body;
      await seat(single, b);
      expect((await approve(swap.id).expect(409)).body.message).toMatch(/no free bed/);
      expect(await activeRoom(a.id)).toBe(r1.id);
    });

    it('approval enforces the gender rule even for a request that somehow targets the wrong hostel', async () => {
      const [r1, girlsRoom] = await Promise.all([room(app, hostel.id, 'double'), room(app, girls.id, 'double')]);
      const [a] = await students(app, 1);
      await seat(r1, a);
      const forged = await prisma.swapRequest.create({
        data: { requesterId: a.id, requesterRoomId: r1.id, targetRoomId: girlsRoom.id, reason: 'inserted directly into the DB' },
      });
      await approve(forged.id).expect(403);
      expect(await occ(girlsRoom)).toBe(0);
    });

    it('only students request; students cannot decide', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [a] = await students(app, 1);
      await seat(r1, a);
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await approve(swap.id, a.token).expect(403);
      await http().get('/api/manage/swaps').set(as(a.token)).expect(403);
      await http().post('/api/swaps').set(as(adminToken)).send({ targetRoomId: r2.id, reason: 'admins cannot request' }).expect(403);
      await http().post('/api/swaps').set(as(wardenToken)).send({ targetRoomId: r2.id, reason: 'wardens cannot request' }).expect(403);
      const list = (await http().get('/api/manage/swaps?status=pending&pageSize=100').set(as(adminToken)).expect(200)).body;
      expect(list.items.every((s: { status: string; canDecide: boolean }) => s.status === 'pending' && s.canDecide)).toBe(true);
    });
  });

  describe('wardens in the swap queue', () => {
    let a: Student;
    let r1: Room;
    beforeEach(async () => {
      r1 = await room(app, hostel.id, 'double');
      [a] = await students(app, 1);
      await seat(r1, a);
    });

    it('a warden approves a swap entirely inside their hostels; it is audited under their name', async () => {
      const r2 = await room(app, hostel.id, 'double');
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      const queue = (await http().get('/api/manage/swaps?status=pending&pageSize=100').set(as(wardenToken)).expect(200)).body;
      expect(queue.items.find((s: { id: string }) => s.id === swap.id)).toMatchObject({ canDecide: true });

      const res = await approve(swap.id, wardenToken).expect(200);
      expect(res.body).toMatchObject({ status: 'applied', admin: { name: expect.stringContaining('Test Warden') } });
      expect(await activeRoom(a.id)).toBe(r2.id);
      const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: swap.id, action: 'swap.approve' } });
      expect(log.actorId).toBe(res.body.admin.id);
    });

    it('a warden can reject in their hostels', async () => {
      const r2 = await room(app, hostel.id, 'double');
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await http().post(`/api/manage/swaps/${swap.id}/reject`).set(as(wardenToken)).send({ remarks: 'Room is reserved' }).expect(200);
    });

    it('a swap crossing into a hostel the warden does not manage: visible, marked "needs admin", and 403 to decide', async () => {
      const { hostel: other } = await hostelWithWarden(app, 'male');
      await openWindow(app, other.id);
      const elsewhere = await room(app, other.id, 'double');
      const swap = (await requestSwap(a, { targetRoomId: elsewhere.id }).expect(201)).body;

      const queue = (await http().get('/api/manage/swaps?status=pending&pageSize=100').set(as(wardenToken)).expect(200)).body;
      expect(queue.items.find((s: { id: string }) => s.id === swap.id)).toMatchObject({ canDecide: false });
      const actionable = (await http().get('/api/manage/swaps?status=pending&actionable=true&pageSize=100').set(as(wardenToken)).expect(200)).body;
      expect(actionable.items.map((s: { id: string }) => s.id)).not.toContain(swap.id);

      expect((await approve(swap.id, wardenToken).expect(403)).body.message).toMatch(/admin must decide/);
      await http().post(`/api/manage/swaps/${swap.id}/reject`).set(as(wardenToken)).send({ remarks: 'not mine' }).expect(403);
      expect((await prisma.swapRequest.findUniqueOrThrow({ where: { id: swap.id } })).status).toBe('pending');
      await approve(swap.id).expect(200); // the admin can
    });

    it("a warden never sees swaps that don't touch their hostels", async () => {
      const r2 = await room(app, hostel.id, 'double');
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      const queue = (await http().get('/api/manage/swaps?pageSize=100').set(as(otherWardenToken)).expect(200)).body;
      expect(queue.items.map((s: { id: string }) => s.id)).not.toContain(swap.id);
      await approve(swap.id, otherWardenToken).expect(403);
      await http().post(`/api/swaps/${swap.id}/cancel`).set(as(a.token)).expect(200);
    });
  });

  describe('staff overrides', () => {
    it('warden vacates in their own hostel only; occupancy and audit follow', async () => {
      const r = await room(app, hostel.id, 'double');
      const [a] = await students(app, 1);
      const alloc = await seat(r, a);
      await http().post(`/api/manage/allocations/${alloc.id}/vacate`).set(as(otherWardenToken)).send({}).expect(403);
      await http().post(`/api/manage/allocations/${alloc.id}/vacate`).set(as(wardenToken)).send({ reason: 'graduated' }).expect(200);
      await http().post(`/api/manage/allocations/${alloc.id}/vacate`).set(as(wardenToken)).send({}).expect(409);
      expect(await occ(r)).toBe(0);
      expect(await activeRoom(a.id)).toBeUndefined();
      const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: alloc.id, action: 'allocation.vacate' } });
      expect(log.afterState).toMatchObject({ status: 'vacated', reason: 'graduated', room: { currentOccupancy: 0 } });
    });

    it('admin assign ignores the window but never the gender rule or capacity', async () => {
      const { hostel: closed } = await hostelWithWarden(app, 'male'); // no window
      const [r1, r2, single, girlsRoom] = await Promise.all([
        room(app, closed.id, 'double'),
        room(app, closed.id, 'double'),
        room(app, closed.id, 'single'),
        room(app, girls.id, 'double'),
      ]);
      const [a, b] = await students(app, 2);
      const assign = (studentId: string, roomId: string, reason = 'Medical accommodation') =>
        http().post('/api/manage/allocations/assign').set(as(adminToken)).send({ studentId, roomId, reason });

      await assign(a.id, r1.id).expect(201);
      expect(await activeRoom(a.id)).toBe(r1.id);
      const moved = (await assign(a.id, r2.id).expect(201)).body;
      expect([await activeRoom(a.id), await occ(r1), await occ(r2)]).toEqual([r2.id, 0, 1]);
      const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: moved.allocationId, action: 'allocation.override' } });
      expect(log.afterState).toMatchObject({ from: { roomId: r1.id }, to: { roomId: r2.id }, reason: 'Medical accommodation' });

      await assign(a.id, r2.id).expect(409); // already there
      await assign(a.id, girlsRoom.id).expect(403);
      await assign(b.id, single.id).expect(201);
      await assign(a.id, single.id).expect(409); // full
      await assign(a.id, r1.id, '').expect(400); // reason required
      await http().post('/api/manage/allocations/assign').set(as(wardenToken)).send({ studentId: a.id, roomId: r1.id, reason: 'warden try' }).expect(403);
      await assertNoOverbooking(app, closed.id);
    });
  });

  describe('audit log', () => {
    it('admins can browse and filter; nobody else; entries cannot be edited', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [a] = await students(app, 1);
      await seat(r1, a);
      const swap = (await requestSwap(a, { targetRoomId: r2.id }).expect(201)).body;
      await approve(swap.id).expect(200);

      const byEntity = (await http().get(`/api/admin/audit?entityId=${swap.id}`).set(as(adminToken)).expect(200)).body;
      expect(byEntity.items.map((i: { action: string }) => i.action)).toEqual(['swap.approve', 'swap.create']); // newest first
      expect(byEntity.items[0].actor).toMatchObject({ name: 'HAAS Administrator', role: 'admin' });

      const prefix = (await http().get('/api/admin/audit?action=swap.&pageSize=100').set(as(adminToken)).expect(200)).body;
      expect(prefix.items.every((i: { action: string }) => i.action.startsWith('swap.'))).toBe(true);

      await http().get('/api/admin/audit').set(as(wardenToken)).expect(403);
      await http().get('/api/admin/audit').set(as(a.token)).expect(403);
      await http().get('/api/admin/audit?from=yesterday').set(as(adminToken)).expect(400);

      const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityId: swap.id } });
      await expect(prisma.auditLog.update({ where: { id: entry.id }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/);
      await expect(prisma.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    });
  });
});
