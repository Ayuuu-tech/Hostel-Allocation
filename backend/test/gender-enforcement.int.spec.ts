import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { activeStudent, createApp, login, prismaOf, register, SEED } from './helpers';

const BOYS = ['BSH', 'RTH', 'APTA', 'APTB', 'MAITRI'];
const GIRLS = ['GARGI', 'KCH', 'APJ'];

describe('gender segregation + eligibility, enforced by the API (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let id: Record<string, string>;
  let roomIn: Record<string, string>;
  let male2: string; // male, 2nd year: not eligible for the apartments (3rd/4th year only)
  let male3: string; // male, 3rd year
  let female: string;
  const http = () => request(app.getHttpServer());
  const get = (path: string, token: string) => http().get(path).set('Authorization', `Bearer ${token}`);
  const codes = (body: { code: string }[]) => body.map((h) => h.code);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    // Only the seeded hostels: other suites add throwaway ones (some without rooms).
    const hostels = await prisma.hostel.findMany({ where: { code: { in: [...BOYS, ...GIRLS] } }, include: { rooms: { take: 1 } } });
    id = Object.fromEntries(hostels.map((h) => [h.code, h.id]));
    roomIn = Object.fromEntries(hostels.map((h) => [h.code, h.rooms[0].id]));
    male2 = (await activeStudent(app, { gender: 'male', year: 2 })).token;
    male3 = (await activeStudent(app, { gender: 'male', year: 3, batch: '2023-2027' })).token;
    female = (await activeStudent(app, { gender: 'female', year: 1 })).token;
  });
  afterAll(() => app.close());

  describe('listing only returns hostels the student may see', () => {
    it('male 2nd year: own-gender hostels without a year restriction', async () => {
      const list = codes((await get('/api/hostels', male2).expect(200)).body);
      expect(list).toEqual(expect.arrayContaining(['BSH', 'RTH', 'MAITRI']));
      expect(list).not.toEqual(expect.arrayContaining(['APTA']));
      for (const g of GIRLS) expect(list).not.toContain(g);
    });

    it('male 3rd year: also the apartments', async () => {
      const list = codes((await get('/api/hostels', male3).expect(200)).body);
      expect(list).toEqual(expect.arrayContaining(BOYS));
      for (const g of GIRLS) expect(list).not.toContain(g);
    });

    it('female: only girls hostels', async () => {
      const list = codes((await get('/api/hostels', female).expect(200)).body);
      expect(list).toEqual(expect.arrayContaining(GIRLS));
      for (const b of BOYS) expect(list).not.toContain(b);
    });

    it('every hostel in a student listing matches their gender', async () => {
      for (const [token, gender] of [[male3, 'male'], [female, 'female']] as const) {
        const body = (await get('/api/hostels', token).expect(200)).body as { gender: string }[];
        expect(body.every((h) => h.gender === gender)).toBe(true);
      }
    });
  });

  describe('403 on direct access to an opposite-gender hostel', () => {
    it.each(GIRLS)('male student → %s hostel, rooms and room', async (code) => {
      for (const path of [`/api/hostels/${id[code]}`, `/api/hostels/${id[code]}/rooms`, `/api/rooms/${roomIn[code]}`]) {
        const res = await get(path, male3).expect(403);
        expect(res.body.message).toMatch(/gender-segregated/);
        expect(res.body).not.toHaveProperty('rooms');
      }
    });

    it.each(BOYS)('female student → %s hostel, rooms and room', async (code) => {
      for (const path of [`/api/hostels/${id[code]}`, `/api/hostels/${id[code]}/rooms`, `/api/rooms/${roomIn[code]}`]) {
        await get(path, female).expect(403);
      }
    });

    it('query filters cannot widen access', async () => {
      await get(`/api/hostels/${id.GARGI}/rooms?available=true&floor=1`, male3).expect(403);
    });
  });

  describe('403 for same-gender hostels the student is not eligible for', () => {
    it('male 2nd year → Apartment A', async () => {
      const res = await get(`/api/hostels/${id.APTA}/rooms`, male2).expect(403);
      expect(res.body.message).toMatch(/not eligible/);
      await get(`/api/rooms/${roomIn.APTA}`, male2).expect(403);
    });

    it('male 3rd year → Apartment A is allowed', async () => {
      const rooms = (await get(`/api/hostels/${id.APTA}/rooms`, male3).expect(200)).body;
      expect(rooms.length).toBeGreaterThan(0);
      expect(rooms.every((r: { hostelId: string }) => r.hostelId === id.APTA)).toBe(true);
    });
  });

  describe('other roles and states', () => {
    it('pending students cannot browse hostels at all', async () => {
      const { token } = await register(app);
      await get('/api/hostels', token).expect(403);
      await get(`/api/hostels/${id.BSH}/rooms`, token).expect(403);
    });

    it('wardens see only their assigned hostels', async () => {
      const { token } = await login(app, SEED.warden); // BSH, RTH, MAITRI
      expect(codes((await get('/api/hostels', token).expect(200)).body).sort()).toEqual(['BSH', 'MAITRI', 'RTH']);
      await get(`/api/hostels/${id.BSH}/rooms`, token).expect(200);
      await get(`/api/hostels/${id.GARGI}/rooms`, token).expect(403);
      await get(`/api/hostels/${id.APTA}`, token).expect(403);
    });

    it('admins see every hostel', async () => {
      const { token } = await login(app, SEED.admin);
      expect(codes((await get('/api/hostels', token).expect(200)).body)).toEqual(expect.arrayContaining([...BOYS, ...GIRLS]));
      await get(`/api/hostels/${id.GARGI}/rooms`, token).expect(200);
    });

    it('404 for an unknown hostel or room, 400 for a malformed id', async () => {
      const zero = '00000000-0000-0000-0000-000000000000';
      await get(`/api/hostels/${zero}`, male3).expect(404);
      await get(`/api/rooms/${zero}`, male3).expect(404);
      await get('/api/hostels/BSH', male3).expect(400);
    });
  });

  describe('room listing', () => {
    it('reports occupancy and supports filters', async () => {
      const all = (await get(`/api/hostels/${id.BSH}/rooms`, male2).expect(200)).body;
      const open = (await get(`/api/hostels/${id.BSH}/rooms?available=true`, male2).expect(200)).body;
      const floor2 = (await get(`/api/hostels/${id.BSH}/rooms?floor=2&type=double`, male2).expect(200)).body;
      expect(all[0]).toEqual(
        expect.objectContaining({ roomNumber: expect.any(String), capacity: expect.any(Number), currentOccupancy: expect.any(Number) }),
      );
      expect(open.length).toBeLessThan(all.length); // seed puts a room under maintenance
      expect(open.every((r: { status: string }) => r.status === 'available' || r.status === 'partial')).toBe(true);
      expect(floor2.every((r: { floor: number; type: string }) => r.floor === 2 && r.type === 'double')).toBe(true);
    });

    it('hostel summary counts free beds', async () => {
      const bsh = (await get(`/api/hostels/${id.BSH}`, male2).expect(200)).body;
      expect(bsh.bedsAvailable).toBeGreaterThan(0);
      expect(bsh.bedsAvailable).toBeLessThan(bsh.totalCapacity);
    });
  });
});
