import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import type { Gender } from '@prisma/client';
import { login, prismaOf } from './helpers';

/**
 * A throwaway hostel (no rooms, no rules) with its own warden, so tests that change rules,
 * rooms or windows never disturb the seeded hostels other suites depend on.
 */
export async function hostelWithWarden(app: INestApplication, gender: Gender = 'male') {
  const prisma = prismaOf(app);
  const tag = randomUUID().slice(0, 8).toUpperCase();
  const hostel = await prisma.hostel.create({ data: { code: `T${tag}`, name: `Test Hostel ${tag}`, gender } });
  const email = `warden-${tag.toLowerCase()}@test.bmu.edu.in`;
  const password = 'Warden@12345';
  await prisma.user.create({
    data: {
      email,
      name: `Test Warden ${tag}`,
      passwordHash: await hash(password),
      role: 'warden',
      status: 'active',
      wardenProfile: { create: { assignedHostelIds: [hostel.id] } },
    },
  });
  const warden = await login(app, { email, password });
  return { hostel, warden };
}

const MINUTE = 60_000;

/** An allocation window that is open right now. */
export function openWindow(app: INestApplication, hostelId: string) {
  return prismaOf(app).allocationWindow.create({
    data: { hostelId, status: 'open', startAt: new Date(Date.now() - MINUTE), endAt: new Date(Date.now() + 60 * MINUTE) },
  });
}

/** A room created directly in the DB (no audit/broadcast), for test setup. */
export function room(app: INestApplication, hostelId: string, type: 'single' | 'double' | 'triple', roomNumber = randomUUID().slice(0, 6).toUpperCase()) {
  const capacity = { single: 1, double: 2, triple: 3 }[type];
  return prismaOf(app).room.create({ data: { hostelId, floor: 1, roomNumber, type, capacity } });
}

/**
 * Active, registered students created straight in the DB with signed access tokens.
 * Much faster than the HTTP registration flow, which matters when a test needs 50 of them.
 */
export async function students(app: INestApplication, n: number, gender: Gender = 'male', year = 2) {
  const prisma = prismaOf(app);
  const jwt = app.get(require('@nestjs/jwt').JwtService);
  return Promise.all(
    Array.from({ length: n }, async () => {
      const tag = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
      const user = await prisma.user.create({
        data: {
          email: `s-${tag.toLowerCase()}@test.bmu.edu.in`,
          name: `Student ${tag.slice(0, 4)}`,
          passwordHash: 'not-used',
          role: 'student',
          status: 'active',
          gender,
          studentProfile: {
            create: { rollNo: `C${tag}`, batch: '2023-2027', year, stream: 'B.Tech CSE', antiRaggingAck: true, antiRaggingAckAt: new Date() },
          },
        },
      });
      return { id: user.id, rollNo: `C${tag}`, token: jwt.sign({ sub: user.id }) as string };
    }),
  );
}

/**
 * The core safety property: for every room in the hostel, the stored occupancy equals the
 * number of active allocations, never exceeds capacity, and the status matches.
 */
export async function assertNoOverbooking(app: INestApplication, hostelId: string) {
  const prisma = prismaOf(app);
  const rooms = await prisma.room.findMany({
    where: { hostelId },
    include: { _count: { select: { allocations: { where: { status: 'active' } } } } },
  });
  for (const r of rooms) {
    const label = `room ${r.roomNumber}`;
    expect({ label, occupancy: r.currentOccupancy }).toEqual({ label, occupancy: r._count.allocations });
    expect(r.currentOccupancy).toBeLessThanOrEqual(r.capacity);
    if (r.status !== 'maintenance') {
      expect(r.status).toBe(r.currentOccupancy === 0 ? 'available' : r.currentOccupancy >= r.capacity ? 'full' : 'partial');
    }
  }
  const dupes = await prisma.$queryRaw<{ studentId: string }[]>`
    SELECT "studentId" FROM allocations WHERE status = 'active' GROUP BY "studentId" HAVING COUNT(*) > 1`;
  expect(dupes).toEqual([]);
}

/** Starts the app on a random port so requests run truly in parallel over real HTTP. */
export async function listen(app: INestApplication) {
  await app.listen(0);
  return (await app.getUrl()).replace('[::1]', 'localhost');
}

export async function post(url: string, token: string) {
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/**
 * A valid PNG of any size, built in memory (all-black pixels compress to almost nothing).
 * `pad` appends junk bytes after the image to test size limits.
 */
export function png(width: number, height: number, pad = 0): Buffer {
  const { deflateSync, crc32 } = require('node:zlib') as typeof import('node:zlib');
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height); // one filter byte per row, then black pixels
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
    Buffer.alloc(pad),
  ]);
}
