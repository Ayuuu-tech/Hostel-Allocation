import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { HOSTELS } from '@haas/shared';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, prismaOf } from './helpers';

describe('database schema + seed (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });

  afterAll(() => app.close());

  it('GET /api/health reports the database as up', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('seeds all 8 gender-segregated hostels, each with rooms and matching capacity', async () => {
    // Other suites add throwaway hostels, so check the seeded ones by code.
    const hostels = await prisma.hostel.findMany({ where: { code: { in: HOSTELS.map((h) => h.code) } }, include: { rooms: true } });
    expect(hostels).toHaveLength(8);
    for (const expected of HOSTELS) {
      const h = hostels.find((x) => x.code === expected.code)!;
      expect(h.gender).toBe(expected.gender);
      expect(h.rooms.length).toBeGreaterThan(0);
      expect(h.totalCapacity).toBe(h.rooms.reduce((n, r) => n + r.capacity, 0));
    }
  });

  it('rejects occupancy above capacity at the database level', async () => {
    const room = await prisma.room.findFirstOrThrow({ where: { type: 'single' } });
    await expect(
      prisma.room.update({ where: { id: room.id }, data: { currentOccupancy: room.capacity + 1 } }),
    ).rejects.toThrow(/room_occupancy_within_capacity/);
  });

  it('allows at most one active allocation per student', async () => {
    const student = await prisma.user.findFirstOrThrow({ where: { role: 'student' } });
    const room = await prisma.room.findFirstOrThrow({ where: { type: 'triple', status: 'available' } });
    const data = { studentId: student.id, roomId: room.id, hostelId: room.hostelId };
    // Rolled back via a thrown sentinel so the seed data stays untouched.
    const sentinel = new Error('rollback');
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.allocation.create({ data });
        await expect(tx.allocation.create({ data })).rejects.toThrow(/Unique constraint/);
        throw sentinel;
      }),
    ).rejects.toBe(sentinel);
  });
});
