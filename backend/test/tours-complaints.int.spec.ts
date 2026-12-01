import { existsSync } from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import type { Hostel, Room } from '@prisma/client';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { hostelWithWarden, png, room, students } from './fixtures';
import { createApp, login, prismaOf, SEED } from './helpers';

type Student = Awaited<ReturnType<typeof students>>[number];

describe('360° tours and complaints (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let hostel: Hostel; // male, managed by `wardenToken`
  let other: Hostel; // male, another warden
  let wardenToken: string;
  let otherWardenToken: string;
  let adminToken: string;
  const http = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const fileOnDisk = (url: string) => path.join(process.env.UPLOAD_DIR!, url.split('/uploads/')[1]);
  const PANO = png(2048, 1024);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    ({ hostel, warden: { token: wardenToken } } = await hostelWithWarden(app, 'male'));
    ({ hostel: other, warden: { token: otherWardenToken } } = await hostelWithWarden(app, 'male'));
    adminToken = (await login(app, SEED.admin)).token;
  });
  afterAll(() => app.close());

  describe('360° tours', () => {
    const upload = (url: string, token: string, buf: Buffer, name = 'pano.png') => http().post(url).set(as(token)).attach('file', buf, name);

    it('a warden uploads a hostel panorama; it is stored, served with CORS, and shown to students', async () => {
      const res = await upload(`/api/manage/hostels/${hostel.id}/tour`, wardenToken, PANO).expect(201);
      const url: string = res.body.tourAssetUrl;
      expect(url).toMatch(/\/uploads\/tours\/hostels\/.+\.png$/);
      expect(existsSync(fileOnDisk(url))).toBe(true);

      // The 360° viewer loads it cross-origin, so the browser sends the site's Origin.
      const site = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';
      const served = await http().get(new URL(url).pathname).set('Origin', site).expect(200);
      expect(served.headers['access-control-allow-origin']).toBe(site);
      const outsider = await http().get(new URL(url).pathname).set('Origin', 'https://evil.example.com').expect(200);
      expect(outsider.headers['access-control-allow-origin']).toBeUndefined();
      expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(served.headers['x-content-type-options']).toBe('nosniff');

      const [s] = await students(app, 1);
      expect((await http().get(`/api/hostels/${hostel.id}`).set(as(s.token)).expect(200)).body.tourAssetUrl).toBe(url);
      await prisma.auditLog.findFirstOrThrow({ where: { entityId: hostel.id, action: 'tour.upload' } });
    });

    it('replacing a tour deletes the old file; removing it clears the URL and the file', async () => {
      const first = (await upload(`/api/manage/hostels/${hostel.id}/tour`, wardenToken, PANO).expect(201)).body.tourAssetUrl;
      const second = (await upload(`/api/manage/hostels/${hostel.id}/tour`, wardenToken, PANO).expect(201)).body.tourAssetUrl;
      expect(second).not.toBe(first);
      expect(existsSync(fileOnDisk(first))).toBe(false);

      await http().delete(`/api/manage/hostels/${hostel.id}/tour`).set(as(wardenToken)).expect(204);
      expect((await prisma.hostel.findUniqueOrThrow({ where: { id: hostel.id } })).tourAssetUrl).toBeNull();
      expect(existsSync(fileOnDisk(second))).toBe(false);
      await http().delete(`/api/manage/hostels/${hostel.id}/tour`).set(as(wardenToken)).expect(404);
    });

    it('room tours work the same way and appear in the room list', async () => {
      const r = await room(app, hostel.id, 'double');
      const res = await upload(`/api/manage/rooms/${r.id}/tour`, wardenToken, PANO).expect(201);
      expect(res.body.tourAssetUrl).toMatch(/\/uploads\/tours\/rooms\//);
      const rooms = (await http().get(`/api/hostels/${hostel.id}/rooms`).set(as(wardenToken)).expect(200)).body;
      expect(rooms.find((x: Room) => x.id === r.id).tourAssetUrl).toBe(res.body.tourAssetUrl);
      await http().delete(`/api/manage/rooms/${r.id}/tour`).set(as(wardenToken)).expect(204);
    });

    it.each([
      ['a normal (non-360°) photo', png(1600, 1200), /twice as wide/],
      ['a panorama that is too small', png(1200, 600), /at least 2000 px/],
      ['a text file renamed to .png', Buffer.from('definitely not an image'), /Only JPEG, PNG or WebP/],
    ])('rejects %s', async (_, buf, msg) => {
      const res = await upload(`/api/manage/hostels/${hostel.id}/tour`, wardenToken, buf).expect(400);
      expect(res.body.message).toMatch(msg);
    });

    it('rejects files over the size limit (413) and missing files (400)', async () => {
      await upload(`/api/manage/hostels/${hostel.id}/tour`, wardenToken, png(2048, 1024, 21 * 1024 * 1024)).expect(413);
      await http().post(`/api/manage/hostels/${hostel.id}/tour`).set(as(wardenToken)).expect(400);
    });

    it('links a Google 360° view to a hostel, and to a room plus all same-type rooms without a tour', async () => {
      const link = 'https://www.google.com/maps/@28.24,76.81,3a,75y,10h,90t/data=!3m6!1e1!3m4!1sCAoSLEFGMVFpcE43NFVoeGlZUk91NVYteFpQVTBLSmlKYWFKOW0xU2F2YjlhVmVR!2e10';
      const h = (await http().post(`/api/manage/hostels/${hostel.id}/tour-link`).set(as(wardenToken)).send({ url: link }).expect(200)).body;
      expect(h.tourAssetUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/embed\?pb=.*!1sCAoSLEFGMVFp/);

      const [d1, d2, d3] = await Promise.all([room(app, hostel.id, 'double'), room(app, hostel.id, 'double'), room(app, hostel.id, 'double')]);
      const own = (await upload(`/api/manage/rooms/${d3.id}/tour`, wardenToken, PANO).expect(201)).body.tourAssetUrl; // d3 keeps its own photo
      const res = (await http().post(`/api/manage/rooms/${d1.id}/tour-link`).set(as(wardenToken)).send({ url: link, applyToType: true }).expect(200)).body;
      expect(res.roomsUpdated).toBeGreaterThanOrEqual(2);
      const after = await prisma.room.findMany({ where: { id: { in: [d1.id, d2.id, d3.id] } } });
      expect(after.find((r) => r.id === d2.id)?.tourAssetUrl).toBe(res.tourAssetUrl);
      expect(after.find((r) => r.id === d3.id)?.tourAssetUrl).toBe(own);
      await prisma.auditLog.findFirstOrThrow({ where: { entityId: d1.id, action: 'tour.link' } });
    });

    it('rejects links that are not Google 360° views, and enforces warden scope', async () => {
      const r = await room(app, hostel.id, 'single');
      for (const url of ['https://example.com/tour', 'not a link at all', 'https://www.google.com/maps/place/BMU']) {
        expect((await http().post(`/api/manage/rooms/${r.id}/tour-link`).set(as(wardenToken)).send({ url }).expect(400)).body.message).toMatch(/supported 360|must be/);
      }
      await http().post(`/api/manage/hostels/${hostel.id}/tour-link`).set(as(otherWardenToken)).send({ url: 'CAoSLEFGMVFpcE43NFVoeGlZUk91NVYteFpQVTBLSmlKYWFKOW0xU2F2YjlhVmVR' }).expect(403);
      const et = (await http().post(`/api/manage/hostels/${hostel.id}/tour-link`).set(as(wardenToken)).send({ url: 'https://www.easytourz.com/BT-EmabedTour/all/414ae73dd0666de8' }).expect(200)).body;
      expect(et.tourAssetUrl).toBe('https://www.easytourz.com/BT-EmabedTour/all/414ae73dd0666de8');
    });

    it("only the hostel's warden or an admin can change tours", async () => {
      const [s] = await students(app, 1);
      await upload(`/api/manage/hostels/${hostel.id}/tour`, otherWardenToken, PANO).expect(403);
      await upload(`/api/manage/hostels/${hostel.id}/tour`, s.token, PANO).expect(403);
      const r = await room(app, hostel.id, 'single');
      await upload(`/api/manage/rooms/${r.id}/tour`, otherWardenToken, PANO).expect(403);
      await upload(`/api/manage/hostels/${hostel.id}/tour`, adminToken, PANO).expect(201);
    });
  });

  describe('complaints', () => {
    let s: Student;
    let r: Room;
    beforeAll(async () => {
      r = await room(app, hostel.id, 'triple');
      [s] = await students(app, 1);
      await prisma.$transaction([
        prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: hostel.id } }),
        prisma.room.update({ where: { id: r.id }, data: { currentOccupancy: 1, status: 'partial' } }),
      ]);
    });
    const raise = (token: string, fields: Record<string, string> = {}, photo?: Buffer) => {
      const req = http().post('/api/complaints').set(as(token));
      const body = { category: 'plumbing', subject: 'Leaking tap', description: 'The bathroom tap has been leaking since Monday.', ...fields };
      Object.entries(body).forEach(([k, v]) => req.field(k, v));
      if (photo) req.attach('photo', photo, 'leak.png');
      return req;
    };

    it('a student raises a complaint about their own hostel, with an optional photo', async () => {
      const res = await raise(s.token, {}, png(800, 600)).expect(201);
      expect(res.body).toMatchObject({ status: 'open', hostel: { id: hostel.id }, roomNumber: r.roomNumber, category: 'plumbing', allowedTransitions: [] });
      expect(res.body.photoUrl).toMatch(/\/uploads\/complaints\//);
      expect(existsSync(fileOnDisk(res.body.photoUrl))).toBe(true);
      await prisma.auditLog.findFirstOrThrow({ where: { entityId: res.body.id, action: 'complaint.create' } });
      const mine = (await http().get('/api/complaints/mine').set(as(s.token)).expect(200)).body;
      expect(mine.map((c: { id: string }) => c.id)).toContain(res.body.id);
    });

    it('validates input and requires a room', async () => {
      await raise(s.token, { category: 'gossip' }).expect(400);
      await raise(s.token, { subject: 'x' }).expect(400);
      await raise(s.token, { description: 'short' }).expect(400);
      await raise(s.token, {}, Buffer.from('not an image')).expect(400);
      const [roomless] = await students(app, 1);
      expect((await raise(roomless.token).expect(400)).body.message).toMatch(/once you have a room/);
    });

    it('full lifecycle: warden works it, student reopens, warden resolves, student confirms', async () => {
      const id = (await raise(s.token).expect(201)).body.id;
      const staff = (path: string, body: object, token = wardenToken) => http().post(`/api/manage/complaints/${id}/${path}`).set(as(token)).send(body);
      const student = (path: string, body: object) => http().post(`/api/complaints/${id}/${path}`).set(as(s.token)).send(body);

      expect((await staff('status', { status: 'in_progress', message: 'Plumber booked for tomorrow' }).expect(200)).body.status).toBe('in_progress');
      await student('status', { status: 'closed' }).expect(409); // students can't close an in-progress ticket
      await staff('status', { status: 'resolved' }).expect(200);
      await student('status', { status: 'reopened', message: 'Still dripping' }).expect(200);
      await staff('comments', { message: 'Sending the plumber back' }).expect(200);
      await staff('status', { status: 'resolved' }).expect(200);
      const done = (await student('status', { status: 'closed' }).expect(200)).body;

      expect(done.status).toBe('closed');
      expect(done.updates.map((u: { toStatus: string | null; message: string | null }) => u.toStatus ?? `💬 ${u.message}`)).toEqual([
        'in_progress',
        'resolved',
        'reopened',
        '💬 Sending the plumber back',
        'resolved',
        'closed',
      ]);
      await student('comments', { message: 'thanks' }).expect(409); // closed
      await staff('status', { status: 'open' }).expect(409);
      const actions = (await prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: 'asc' } })).map((l) => l.action);
      expect(actions.filter((a) => a === 'complaint.status_change')).toHaveLength(5);
      expect(actions).toContain('complaint.comment');
    });

    it('keeps tickets private: other students get 404, other wardens 403 and never see them listed', async () => {
      const id = (await raise(s.token).expect(201)).body.id;
      const [stranger] = await students(app, 1);
      await http().get(`/api/complaints/${id}`).set(as(stranger.token)).expect(404);
      await http().post(`/api/complaints/${id}/comments`).set(as(stranger.token)).send({ message: 'hi' }).expect(404);

      await http().get(`/api/manage/complaints/${id}`).set(as(otherWardenToken)).expect(403);
      await http().post(`/api/manage/complaints/${id}/status`).set(as(otherWardenToken)).send({ status: 'closed' }).expect(403);
      const theirs = (await http().get('/api/manage/complaints?pageSize=100').set(as(otherWardenToken)).expect(200)).body;
      expect(theirs.items.map((c: { id: string }) => c.id)).not.toContain(id);
      await http().get(`/api/manage/complaints?hostelId=${hostel.id}`).set(as(otherWardenToken)).expect(403);

      const ours = (await http().get(`/api/manage/complaints?status=open&pageSize=100`).set(as(wardenToken)).expect(200)).body;
      expect(ours.items.find((c: { id: string }) => c.id === id)).toMatchObject({ allowedTransitions: ['in_progress', 'resolved', 'closed'] });
      await http().get(`/api/manage/complaints/${id}`).set(as(adminToken)).expect(200);
      await http().get('/api/manage/complaints').set(as(s.token)).expect(403);
      expect(other.id).not.toBe(hostel.id);
    });
  });
});
