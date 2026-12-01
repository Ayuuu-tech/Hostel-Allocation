import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { hostelWithWarden, room, students } from './fixtures';
import { createApp, login, prismaOf, SEED } from './helpers';

describe('dashboard analytics (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  it('reports exact occupancy, today’s allocations, complaints and swaps for a warden’s hostel', async () => {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    const [r1, r2, broken] = await Promise.all([room(app, hostel.id, 'triple'), room(app, hostel.id, 'double'), room(app, hostel.id, 'single')]);
    await prisma.room.update({ where: { id: broken.id }, data: { status: 'maintenance' } });
    const [a, b] = await students(app, 2);
    await prisma.$transaction([
      prisma.allocation.create({ data: { studentId: a.id, roomId: r1.id, hostelId: hostel.id } }),
      prisma.allocation.create({ data: { studentId: b.id, roomId: r2.id, hostelId: hostel.id } }),
      prisma.room.update({ where: { id: r1.id }, data: { currentOccupancy: 1, status: 'partial' } }),
      prisma.room.update({ where: { id: r2.id }, data: { currentOccupancy: 1, status: 'partial' } }),
      prisma.complaintTicket.create({ data: { studentId: a.id, hostelId: hostel.id, category: 'plumbing', subject: 'Leak', description: 'Tap leaking badly', status: 'open' } }),
    ]);

    const res = (await http().get('/api/manage/analytics').set(as(warden.token)).expect(200)).body;
    expect(res.scope).toEqual([hostel.id]);
    expect(res.totals).toEqual({ beds: 6, occupied: 2, free: 3, blocked: 1 });
    expect(res.occupancy).toEqual([expect.objectContaining({ code: hostel.code, beds: 6, occupied: 2, free: 3, blocked: 1 })]);
    expect(res.allocationsByDay).toHaveLength(14);
    expect(res.allocationsByDay.at(-1).count).toBe(2); // today
    expect(res.complaints.byStatus).toMatchObject({ open: 1, closed: 0 });
    expect(res.complaints.byCategory).toEqual([{ category: 'plumbing', count: 1 }]);
    expect(Object.keys(res.swaps).sort()).toEqual(['applied', 'approved', 'cancelled', 'pending', 'rejected']);
    expect(res.students).toBeUndefined(); // admins only
  });

  it('wardens are scoped; admins see everything plus student numbers', async () => {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    const { hostel: other } = await hostelWithWarden(app, 'female');
    await http().get(`/api/manage/analytics?hostelId=${other.id}`).set(as(warden.token)).expect(403);
    await http().get(`/api/manage/analytics?hostelId=${hostel.id}`).set(as(warden.token)).expect(200);
    await http().get('/api/manage/analytics?hostelId=nope').set(as(warden.token)).expect(400);

    const admin = await login(app, SEED.admin);
    const all = (await http().get('/api/manage/analytics').set(as(admin.token)).expect(200)).body;
    expect(all.scope).toBeNull();
    expect(all.occupancy.map((h: { hostelId: string }) => h.hostelId)).toEqual(expect.arrayContaining([hostel.id, other.id]));
    expect(all.students).toEqual({ registered: expect.any(Number), completedRegistration: expect.any(Number), allocated: expect.any(Number), pendingPreferences: expect.any(Number) });

    const [s] = await students(app, 1);
    await http().get('/api/manage/analytics').set(as(s.token)).expect(403);
  });
});
