import { INestApplication } from '@nestjs/common';
import type { Hostel } from '@prisma/client';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { WindowsService } from '../src/windows/windows.service';
import { hostelWithWarden } from './fixtures';
import { activeStudent, createApp, login, prismaOf, SEED } from './helpers';

const MIN = 60_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

describe('warden module (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let windows: WindowsService;
  let hostel: Hostel;
  let token: string; // warden assigned only to `hostel`
  let adminToken: string;
  let boysWardenToken: string;
  let gargiId: string;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const audits = (entityId: string) =>
    prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } }).then((l) => l.map((x) => x.action));
  const addRoom = (roomNumber: string, type = 'double', floor = 1) =>
    http().post(`/api/manage/hostels/${hostel.id}/rooms`).set(auth(token)).send({ floor, roomNumber, type });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    windows = app.get(require('../src/windows/windows.service').WindowsService);
    ({ hostel, warden: { token } } = await hostelWithWarden(app));
    adminToken = (await login(app, SEED.admin)).token;
    boysWardenToken = (await login(app, SEED.warden)).token;
    gargiId = (await prisma.hostel.findUniqueOrThrow({ where: { code: 'GARGI' } })).id;
  });
  afterAll(() => app.close());

  describe('scope', () => {
    it.each(['occupancy', 'rules', 'windows'])('a warden gets 403 on %s of a hostel not assigned to them', async (part) => {
      await http().get(`/api/manage/hostels/${gargiId}/${part}`).set(auth(boysWardenToken)).expect(403);
      await http().get(`/api/manage/hostels/${gargiId}/${part}`).set(auth(token)).expect(403);
    });

    it('a warden cannot change rooms, rules or windows in another hostel', async () => {
      const gargiRoom = await prisma.room.findFirstOrThrow({ where: { hostelId: gargiId } });
      await http().post(`/api/manage/hostels/${gargiId}/rules`).set(auth(token)).send({ year: 1 }).expect(403);
      await http().post(`/api/manage/hostels/${gargiId}/rooms`).set(auth(token)).send({ floor: 9, roomNumber: 'X1', type: 'single' }).expect(403);
      await http().patch(`/api/manage/rooms/${gargiRoom.id}/maintenance`).set(auth(token)).send({ maintenance: true }).expect(403);
      await http().delete(`/api/manage/rooms/${gargiRoom.id}`).set(auth(token)).expect(403);
      await http().post(`/api/manage/hostels/${gargiId}/windows`).set(auth(token)).send({ startAt: iso(MIN), endAt: iso(60 * MIN) }).expect(403);
      expect((await prisma.room.findUniqueOrThrow({ where: { id: gargiRoom.id } })).status).toBe(gargiRoom.status);
    });

    it('students get 403 on every management route', async () => {
      const s = await activeStudent(app);
      await http().get(`/api/manage/hostels/${hostel.id}/occupancy`).set(auth(s.token)).expect(403);
      await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(s.token)).send({ year: 1 }).expect(403);
    });

    it('admins can manage any hostel', async () => {
      await http().get(`/api/manage/hostels/${gargiId}/occupancy`).set(auth(adminToken)).expect(200);
      await http().get(`/api/manage/hostels/${hostel.id}/rules`).set(auth(adminToken)).expect(200);
    });
  });

  describe('eligibility rules', () => {
    it('adding a rule immediately changes which students can see the hostel; deleting it restores access', async () => {
      const second = await activeStudent(app, { gender: 'male', year: 2 });
      const see = () => http().get(`/api/hostels/${hostel.id}`).set(auth(second.token));
      await see().expect(200); // no rules → open to all male students

      const rule = await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send({ year: 3 }).expect(201);
      expect(rule.body).toMatchObject({ year: 3, stream: null, batch: null, createdBy: { name: expect.stringContaining('Test Warden') } });
      await see().expect(403);

      const third = await activeStudent(app, { gender: 'male', year: 3, batch: '2023-2027' });
      await http().get(`/api/hostels/${hostel.id}`).set(auth(third.token)).expect(200);

      await http().delete(`/api/manage/hostels/${hostel.id}/rules/${rule.body.id}`).set(auth(token)).expect(204);
      await see().expect(200);
      expect(await audits(rule.body.id)).toEqual(['eligibility_rule.create', 'eligibility_rule.delete']);
    });

    it('rejects duplicates and invalid criteria', async () => {
      const body = { stream: 'BBA', year: 1 };
      const r = await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send(body).expect(201);
      await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send(body).expect(409);
      await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send({ stream: 'Astrology' }).expect(400);
      await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send({ year: 9 }).expect(400);
      await http().post(`/api/manage/hostels/${hostel.id}/rules`).set(auth(token)).send({ batch: 'soon' }).expect(400);
      await http().delete(`/api/manage/hostels/${hostel.id}/rules/${r.body.id}`).set(auth(token)).expect(204);
      await http().delete(`/api/manage/hostels/${hostel.id}/rules/${r.body.id}`).set(auth(token)).expect(404);
    });
  });

  describe('rooms', () => {
    const capacity = () => prisma.hostel.findUniqueOrThrow({ where: { id: hostel.id } }).then((h) => h.totalCapacity);

    it('creates rooms with capacity from type and keeps hostel capacity in sync', async () => {
      const before = await capacity();
      const res = await addRoom('a101', 'triple').expect(201);
      expect(res.body).toMatchObject({ roomNumber: 'A101', capacity: 3, currentOccupancy: 0, status: 'available' });
      expect(await capacity()).toBe(before + 3);
      await addRoom('A101', 'single').expect(409);
      await addRoom('bad number!').expect(400);
      expect(await audits(res.body.id)).toEqual(['room.create']);
    });

    it('changing type updates capacity, but never below current occupancy', async () => {
      const room = (await addRoom('B101', 'double').expect(201)).body;
      const res = await http().patch(`/api/manage/rooms/${room.id}`).set(auth(token)).send({ type: 'triple' }).expect(200);
      expect(res.body.capacity).toBe(3);

      await prisma.room.update({ where: { id: room.id }, data: { currentOccupancy: 2, status: 'partial' } });
      await http().patch(`/api/manage/rooms/${room.id}`).set(auth(token)).send({ type: 'single' }).expect(409);
      const ok = await http().patch(`/api/manage/rooms/${room.id}`).set(auth(token)).send({ type: 'double' }).expect(200);
      expect(ok.body).toMatchObject({ capacity: 2, status: 'full' }); // status follows occupancy
    });

    it('maintenance blocks the room without evicting residents, and clearing it restores the real status', async () => {
      const room = (await addRoom('C101', 'triple').expect(201)).body;
      await prisma.room.update({ where: { id: room.id }, data: { currentOccupancy: 1, status: 'partial' } });

      const on = await http().patch(`/api/manage/rooms/${room.id}/maintenance`).set(auth(token)).send({ maintenance: true, reason: 'leak' }).expect(200);
      expect(on.body).toMatchObject({ status: 'maintenance', currentOccupancy: 1 });
      const summary = (await http().get(`/api/hostels/${hostel.id}`).set(auth(token)).expect(200)).body;
      const free = await prisma.room.findMany({ where: { hostelId: hostel.id, status: { in: ['available', 'partial'] } } });
      expect(summary.bedsAvailable).toBe(free.reduce((n, r) => n + r.capacity - r.currentOccupancy, 0));

      const off = await http().patch(`/api/manage/rooms/${room.id}/maintenance`).set(auth(token)).send({ maintenance: false }).expect(200);
      expect(off.body.status).toBe('partial');
      expect(await audits(room.id)).toEqual(['room.create', 'room.maintenance_on', 'room.maintenance_off']);
    });

    it('deletes only empty rooms with no allocation history', async () => {
      const empty = (await addRoom('D101', 'single').expect(201)).body;
      const before = await capacity();
      await http().delete(`/api/manage/rooms/${empty.id}`).set(auth(token)).expect(204);
      expect(await capacity()).toBe(before - 1);

      const occupied = (await addRoom('D102', 'double').expect(201)).body;
      await prisma.room.update({ where: { id: occupied.id }, data: { currentOccupancy: 1, status: 'partial' } });
      await http().delete(`/api/manage/rooms/${occupied.id}`).set(auth(token)).expect(409);

      const history = (await addRoom('D103', 'double').expect(201)).body;
      const s = await activeStudent(app);
      await prisma.allocation.create({ data: { studentId: s.id, roomId: history.id, hostelId: hostel.id, status: 'vacated', vacatedAt: new Date() } });
      await http().delete(`/api/manage/rooms/${history.id}`).set(auth(token)).expect(409);
    });
  });

  describe('occupancy', () => {
    it('reports totals, per-floor numbers and residents', async () => {
      const room = (await addRoom('E201', 'double', 2).expect(201)).body;
      const s = await activeStudent(app);
      await prisma.$transaction([
        prisma.allocation.create({ data: { studentId: s.id, roomId: room.id, hostelId: hostel.id } }),
        prisma.room.update({ where: { id: room.id }, data: { currentOccupancy: 1, status: 'partial' } }),
      ]);

      const r = (await http().get(`/api/manage/hostels/${hostel.id}/occupancy`).set(auth(token)).expect(200)).body;
      const rooms = await prisma.room.findMany({ where: { hostelId: hostel.id } });
      expect(r.totals.rooms).toBe(rooms.length);
      expect(r.totals.beds).toBe(rooms.reduce((n, x) => n + x.capacity, 0));
      expect(r.totals.occupied).toBe(rooms.reduce((n, x) => n + x.currentOccupancy, 0));
      expect(r.byFloor.find((f: { floor: number }) => f.floor === 2)).toMatchObject({ rooms: 1, beds: 2, occupied: 1 });
      expect(r.residents).toContainEqual(expect.objectContaining({ studentId: s.id, roomNumber: 'E201', name: 'Test Student' }));
    });
  });

  describe('allocation windows', () => {
    const create = (startAt: string, endAt: string, h = hostel.id) =>
      http().post(`/api/manage/hostels/${h}/windows`).set(auth(token)).send({ startAt, endAt });
    const closeAll = async () => {
      for (const w of await prisma.allocationWindow.findMany({ where: { hostelId: hostel.id, status: { not: 'closed' } } })) {
        await http().post(`/api/manage/hostels/${hostel.id}/windows/${w.id}/close`).set(auth(token)).expect(200);
      }
    };
    beforeEach(closeAll);

    it('schedule → open now → close, visible to students and audited', async () => {
      const w = (await create(iso(60 * MIN), iso(120 * MIN)).expect(201)).body;
      expect(w).toMatchObject({ status: 'scheduled', effectiveStatus: 'scheduled' });
      expect(await windows.isOpen(hostel.id)).toBe(false);

      const student = await activeStudent(app);
      const summary = async () => (await http().get(`/api/hostels/${hostel.id}`).set(auth(student.token)).expect(200)).body.window;
      expect(await summary()).toMatchObject({ status: 'scheduled' });

      const opened = (await http().post(`/api/manage/hostels/${hostel.id}/windows/${w.id}/open`).set(auth(token)).expect(200)).body;
      expect(opened.effectiveStatus).toBe('open');
      expect(new Date(opened.startAt).getTime()).toBeLessThanOrEqual(Date.now());
      expect(await windows.isOpen(hostel.id)).toBe(true);
      expect(await summary()).toMatchObject({ status: 'open' });

      await http().post(`/api/manage/hostels/${hostel.id}/windows/${w.id}/open`).set(auth(token)).expect(409);
      const closed = (await http().post(`/api/manage/hostels/${hostel.id}/windows/${w.id}/close`).set(auth(token)).expect(200)).body;
      expect(closed.status).toBe('closed');
      expect(await windows.isOpen(hostel.id)).toBe(false);
      expect(await summary()).toBeNull();
      expect(await audits(w.id)).toEqual(['window.create', 'window.open', 'window.close']);
    });

    it('validates times and rejects overlapping live windows', async () => {
      await create(iso(60 * MIN), iso(30 * MIN)).expect(400); // ends before it starts
      await create(iso(-120 * MIN), iso(-60 * MIN)).expect(400); // already over
      await create('tomorrow', iso(60 * MIN)).expect(400);
      await create(iso(60 * MIN), iso(180 * MIN)).expect(201);
      const clash = await create(iso(120 * MIN), iso(240 * MIN)).expect(409);
      expect(clash.body.message).toMatch(/Overlaps/);
      await create(iso(180 * MIN), iso(240 * MIN)).expect(201); // back-to-back is fine
    });

    it('the database itself rejects overlapping live windows', async () => {
      const data = { hostelId: hostel.id, startAt: new Date(Date.now() + 10 * MIN), endAt: new Date(Date.now() + 20 * MIN) };
      await prisma.allocationWindow.create({ data });
      await expect(prisma.allocationWindow.create({ data })).rejects.toThrow(/window_no_overlap/);
    });

    it('a scheduled window counts as open once its start time passes, and the sync job persists it', async () => {
      const w = await prisma.allocationWindow.create({
        data: { hostelId: hostel.id, startAt: new Date(Date.now() - MIN), endAt: new Date(Date.now() + 60 * MIN) },
      });
      expect(await windows.isOpen(hostel.id)).toBe(true); // correct before the sync runs

      await windows.syncScheduled();
      expect((await prisma.allocationWindow.findUniqueOrThrow({ where: { id: w.id } })).status).toBe('open');
      const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: w.id, action: 'window.auto_open' } });
      expect(log.actorId).toBeNull();

      await prisma.allocationWindow.update({ where: { id: w.id }, data: { startAt: new Date(Date.now() - 120 * MIN), endAt: new Date(Date.now() - MIN) } });
      expect(await windows.isOpen(hostel.id)).toBe(false);
      await windows.syncScheduled();
      expect((await prisma.allocationWindow.findUniqueOrThrow({ where: { id: w.id } })).status).toBe('closed');
    });
  });
});
