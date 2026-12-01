import { INestApplication } from '@nestjs/common';
import type { RoomUpdatedEvent, SwapUpdatedEvent, WindowUpdatedEvent } from '@haas/shared';
import type { Hostel } from '@prisma/client';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, listen, openWindow, room, students } from './fixtures';
import { createApp, login, prismaOf, register, SEED } from './helpers';

describe('room selection rules + live updates (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let base: string;
  let hostel: Hostel; // male, open window
  let closedHostel: Hostel; // male, no window
  let girls: Hostel; // female, open window
  let wardenToken: string;
  const http = () => request(app.getHttpServer());
  const select = (roomId: string, token: string) => http().post(`/api/rooms/${roomId}/select`).set('Authorization', `Bearer ${token}`);
  const sockets: Socket[] = [];

  function connect(token?: string) {
    const s = io(`${base}/live`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    return s;
  }
  const subscribe = (s: Socket, hostelId: string) => s.emitWithAck('hostel:subscribe', hostelId);
  const next = <T>(s: Socket, event: string) => new Promise<T>((resolve) => s.once(event, resolve));

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    base = await listen(app);
    ({ hostel, warden: { token: wardenToken } } = await hostelWithWarden(app, 'male'));
    ({ hostel: closedHostel } = await hostelWithWarden(app, 'male'));
    ({ hostel: girls } = await hostelWithWarden(app, 'female'));
    await openWindow(app, hostel.id);
    await openWindow(app, girls.id);
  });
  afterEach(() => assertNoOverbooking(app, hostel.id));
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.close();
  });

  describe('happy path', () => {
    it('books a bed, updates the room, audits it, and shows in /allocations/me', async () => {
      const r = await room(app, hostel.id, 'double');
      const [s] = await students(app, 1);

      const res = await select(r.id, s.token).expect(201);
      expect(res.body).toMatchObject({ status: 'active', room: { id: r.id, currentOccupancy: 1 }, hostel: { id: hostel.id } });
      expect(await prisma.room.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ currentOccupancy: 1, status: 'partial' });

      const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'allocation.create', entityId: res.body.id } });
      expect(log).toMatchObject({
        actorId: s.id,
        beforeState: { roomId: r.id, currentOccupancy: 0, status: 'available' },
        afterState: { roomId: r.id, currentOccupancy: 1, status: 'partial', studentId: s.id },
      });

      const me = await http().get('/api/allocations/me').set('Authorization', `Bearer ${s.token}`).expect(200);
      expect(me.body.allocation).toMatchObject({ id: res.body.id, room: { roomNumber: r.roomNumber } });
    });

    it('/allocations/me is null before selecting', async () => {
      const [s] = await students(app, 1);
      const me = await http().get('/api/allocations/me').set('Authorization', `Bearer ${s.token}`).expect(200);
      expect(me.body.allocation).toBeNull();
    });
  });

  describe('refusals (and nothing changes)', () => {
    it('ROOM_FULL when no bed is left', async () => {
      const r = await room(app, hostel.id, 'single');
      const [a, b] = await students(app, 2);
      await select(r.id, a.token).expect(201);
      const res = await select(r.id, b.token).expect(409);
      expect(res.body).toMatchObject({ code: 'ROOM_FULL', message: expect.stringMatching(/just got taken/) });
    });

    it('ALREADY_ALLOCATED for a second room', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [s] = await students(app, 1);
      await select(r1.id, s.token).expect(201);
      expect((await select(r2.id, s.token).expect(409)).body.code).toBe('ALREADY_ALLOCATED');
      expect((await prisma.room.findUniqueOrThrow({ where: { id: r2.id } })).currentOccupancy).toBe(0);
    });

    it('ROOM_MAINTENANCE for a flagged room', async () => {
      const r = await room(app, hostel.id, 'double');
      await prisma.room.update({ where: { id: r.id }, data: { status: 'maintenance' } });
      const [s] = await students(app, 1);
      expect((await select(r.id, s.token).expect(409)).body.code).toBe('ROOM_MAINTENANCE');
    });

    it('WINDOW_CLOSED (403) when the hostel has no open window', async () => {
      const r = await room(app, closedHostel.id, 'double');
      const [s] = await students(app, 1);
      expect((await select(r.id, s.token).expect(403)).body.code).toBe('WINDOW_CLOSED');
      expect(await prisma.allocation.count({ where: { roomId: r.id } })).toBe(0);
    });
  });

  describe('server-side access control', () => {
    it('403 for an opposite-gender room, even with the window open', async () => {
      const r = await room(app, girls.id, 'triple');
      const [boy] = await students(app, 1, 'male');
      const res = await select(r.id, boy.token).expect(403);
      expect(res.body.message).toMatch(/gender-segregated/);
      expect(await prisma.allocation.count({ where: { roomId: r.id } })).toBe(0);
    });

    it('403 for a same-gender hostel the student is not eligible for', async () => {
      const { hostel: seniors } = await hostelWithWarden(app, 'male');
      await openWindow(app, seniors.id);
      const admin = await prisma.user.findFirstOrThrow({ where: { role: 'admin' } });
      await prisma.eligibilityRule.create({ data: { hostelId: seniors.id, year: 4, createdById: admin.id } });
      const r = await room(app, seniors.id, 'double');
      const [second] = await students(app, 1, 'male', 2);
      expect((await select(r.id, second.token).expect(403)).body.message).toMatch(/not eligible/);
      const [fourth] = await students(app, 1, 'male', 4);
      await select(r.id, fourth.token).expect(201);
    });

    it('403 for pending students, wardens and admins; 404 for an unknown room', async () => {
      const r = await room(app, hostel.id, 'triple');
      const pending = await register(app);
      await select(r.id, pending.token).expect(403);
      await select(r.id, (await login(app, SEED.warden)).token).expect(403);
      await select(r.id, (await login(app, SEED.admin)).token).expect(403);
      const [s] = await students(app, 1);
      await select('00000000-0000-0000-0000-000000000000', s.token).expect(404);
    });
  });

  describe('Socket.io live updates', () => {
    it('rejects connections without a valid token', async () => {
      for (const token of [undefined, 'not.a.token']) {
        const s = connect(token);
        expect((await next<Error>(s, 'connect_error')).message).toBe('Unauthorized');
        expect(s.connected).toBe(false);
      }
    });

    it('applies the gender filter to subscriptions', async () => {
      const [boy] = await students(app, 1, 'male');
      const s = connect(boy.token);
      await next(s, 'connect');
      expect(await subscribe(s, girls.id)).toEqual({ ok: false, error: expect.stringMatching(/gender-segregated/) });
      expect(await subscribe(s, 'nonsense')).toEqual({ ok: false, error: 'Invalid hostel id' });
      expect(await subscribe(s, hostel.id)).toEqual({ ok: true });
    });

    it("pushes a room update to other students' screens when someone books", async () => {
      const r = await room(app, hostel.id, 'triple');
      const [watcher, booker] = await students(app, 2);
      const s = connect(watcher.token);
      await next(s, 'connect');
      await subscribe(s, hostel.id);

      const update = next<RoomUpdatedEvent>(s, 'room:updated');
      await select(r.id, booker.token).expect(201);
      const e = await update;
      expect(e).toMatchObject({ hostelId: hostel.id, roomId: r.id, room: { currentOccupancy: 1, status: 'partial' } });
      expect(e.bedsAvailable).toEqual(expect.any(Number));
    });

    it('does not leak updates to a student subscribed only to another hostel', async () => {
      const r = await room(app, girls.id, 'double');
      const [boy] = await students(app, 1, 'male');
      const [girl] = await students(app, 1, 'female');
      const s = connect(boy.token);
      await next(s, 'connect');
      await subscribe(s, hostel.id);
      const received: unknown[] = [];
      s.on('room:updated', (e) => received.push(e));

      await select(r.id, girl.token).expect(201);
      await new Promise((res) => setTimeout(res, 300));
      expect(received).toEqual([]);
    });

    it('sends swap decisions privately to the students involved and to admins, nobody else', async () => {
      const [r1, r2] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const [requester, bystander] = await students(app, 2);
      await select(r1.id, requester.token).expect(201);
      const admin = await login(app, SEED.admin);
      const [rs, bs, as] = [connect(requester.token), connect(bystander.token), connect(admin.token)];
      await Promise.all([next(rs, 'connect'), next(bs, 'connect'), next(as, 'connect')]);
      const leaked: unknown[] = [];
      bs.on('swap:updated', (e) => leaked.push(e));
      await new Promise((r) => setTimeout(r, 100)); // let the private channel joins settle

      const adminSees = next<SwapUpdatedEvent>(as, 'swap:updated');
      const swap = (await http().post('/api/swaps').set('Authorization', `Bearer ${requester.token}`).send({ targetRoomId: r2.id, reason: 'socket notification test' }).expect(201)).body;
      expect(await adminSees).toEqual({ swapId: swap.id, status: 'pending' });

      const requesterSees = next<SwapUpdatedEvent>(rs, 'swap:updated');
      await http().post(`/api/manage/swaps/${swap.id}/approve`).set('Authorization', `Bearer ${admin.token}`).send({}).expect(200);
      expect(await requesterSees).toEqual({ swapId: swap.id, status: 'applied' });

      await new Promise((r) => setTimeout(r, 200));
      expect(leaked).toEqual([]);
    });

    it('tells a student privately when a preference run gives them a room', async () => {
      const { hostel: h } = await hostelWithWarden(app, 'male');
      await room(app, h.id, 'single');
      const [s] = await students(app, 1);
      await http().put('/api/preferences/me').set('Authorization', `Bearer ${s.token}`).send({ rankedHostelIds: [h.id] }).expect(200);
      const sock = connect(s.token);
      await next(sock, 'connect');
      await new Promise((r) => setTimeout(r, 100));
      const got = next<{ source: string }>(sock, 'allocation:updated');
      const admin = await login(app, SEED.admin);
      await http().post('/api/admin/allocation-runs').set('Authorization', `Bearer ${admin.token}`).send({}).expect(201);
      expect(await got).toEqual({ source: 'preference_batch' });
    });

    it('pushes window changes and warden room changes', async () => {
      const [viewer] = await students(app, 1);
      const s = connect(viewer.token);
      await next(s, 'connect');
      await subscribe(s, hostel.id);

      const r = await room(app, hostel.id, 'double');
      const roomEvent = next<RoomUpdatedEvent>(s, 'room:updated');
      await http().patch(`/api/manage/rooms/${r.id}/maintenance`).set('Authorization', `Bearer ${wardenToken}`).send({ maintenance: true }).expect(200);
      expect((await roomEvent).room?.status).toBe('maintenance');

      const w = await prisma.allocationWindow.findFirstOrThrow({ where: { hostelId: hostel.id, status: 'open' } });
      const windowEvent = next<WindowUpdatedEvent>(s, 'window:updated');
      await http().post(`/api/manage/hostels/${hostel.id}/windows/${w.id}/close`).set('Authorization', `Bearer ${wardenToken}`).expect(200);
      expect((await windowEvent).window.effectiveStatus).toBe('closed');
      await openWindow(app, hostel.id);
    });
  });
});
