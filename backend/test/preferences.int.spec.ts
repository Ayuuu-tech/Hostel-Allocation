import { INestApplication } from '@nestjs/common';
import type { Hostel } from '@prisma/client';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, room, students } from './fixtures';
import { createApp, login, prismaOf, register, SEED } from './helpers';

type Student = Awaited<ReturnType<typeof students>>[number];

describe('preference fallback allocation (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  const http = () => request(app.getHttpServer());
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const submit = (s: Student, rankedHostelIds: string[]) => http().put('/api/preferences/me').set(as(s.token)).send({ rankedHostelIds });
  const runNow = () => http().post('/api/admin/allocation-runs').set(as(adminToken)).send({});
  const preview = () => http().post('/api/admin/allocation-runs/preview').set(as(adminToken)).send({});
  const roomOf = async (studentId: string) =>
    (await prisma.allocation.findFirst({ where: { studentId, status: 'active' }, include: { room: true } }))?.room ?? null;

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    adminToken = (await login(app, SEED.admin)).token;
  });
  afterAll(() => app.close());

  describe('submitting preferences', () => {
    let a: Hostel;
    let b: Hostel;
    let girls: Hostel;
    beforeAll(async () => {
      ({ hostel: a } = await hostelWithWarden(app, 'male'));
      ({ hostel: b } = await hostelWithWarden(app, 'male'));
      ({ hostel: girls } = await hostelWithWarden(app, 'female'));
    });

    it('saves a ranked list, replaces it on resubmit, and audits both', async () => {
      const [s] = await students(app, 1);
      const first = (await submit(s, [a.id, b.id]).expect(200)).body;
      expect(first.rankedHostels.map((h: { id: string }) => h.id)).toEqual([a.id, b.id]);
      expect(first).toMatchObject({ processed: false, outcome: null });

      const second = (await submit(s, [b.id]).expect(200)).body;
      expect(second.id).toBe(first.id); // same open preference, replaced
      const mine = (await http().get('/api/preferences/me').set(as(s.token)).expect(200)).body.preference;
      expect(mine.rankedHostels.map((h: { id: string }) => h.id)).toEqual([b.id]);
      expect(await prisma.preference.count({ where: { studentId: s.id, processed: false } })).toBe(1);
      const actions = (await prisma.auditLog.findMany({ where: { entityId: first.id }, orderBy: { createdAt: 'asc' } })).map((l) => l.action);
      expect(actions).toEqual(['preference.submit', 'preference.submit']);
    });

    it('rejects hostels of the opposite gender (403) and unknown hostels (404)', async () => {
      const [s] = await students(app, 1);
      expect((await submit(s, [a.id, girls.id]).expect(403)).body.message).toMatch(/gender-segregated/);
      await submit(s, ['00000000-0000-4000-8000-000000000000']).expect(404);
      expect(await prisma.preference.count({ where: { studentId: s.id } })).toBe(0);
    });

    it('rejects ineligible hostels (403)', async () => {
      const { hostel: seniors } = await hostelWithWarden(app, 'male');
      const admin = await prisma.user.findFirstOrThrow({ where: { role: 'admin' } });
      await prisma.eligibilityRule.create({ data: { hostelId: seniors.id, year: 4, createdById: admin.id } });
      const [second] = await students(app, 1, 'male', 2);
      expect((await submit(second, [seniors.id]).expect(403)).body.message).toMatch(/not eligible/);
    });

    it('validates the list itself', async () => {
      const [s] = await students(app, 1);
      await submit(s, []).expect(400);
      await submit(s, [a.id, a.id]).expect(400);
      await submit(s, ['not-a-uuid']).expect(400);
      await http().put('/api/preferences/me').set(as(s.token)).send({}).expect(400);
    });

    it('is refused for students who already have a room (409), pending students and staff (403)', async () => {
      const [s] = await students(app, 1);
      const r = await room(app, a.id, 'double');
      await prisma.$transaction([
        prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: a.id } }),
        prisma.room.update({ where: { id: r.id }, data: { currentOccupancy: 1, status: 'partial' } }),
      ]);
      await submit(s, [a.id]).expect(409);
      const pending = await register(app);
      await http().put('/api/preferences/me').set(as(pending.token)).send({ rankedHostelIds: [a.id] }).expect(403);
      await http().put('/api/preferences/me').set(as(adminToken)).send({ rankedHostelIds: [a.id] }).expect(403);
    });

    it('can be withdrawn while pending, and then is not processed', async () => {
      const [s] = await students(app, 1);
      await submit(s, [a.id]).expect(200);
      const w = (await http().delete('/api/preferences/me').set(as(s.token)).expect(200)).body;
      expect(w).toMatchObject({ processed: true, outcome: 'withdrawn' });
      await http().delete('/api/preferences/me').set(as(s.token)).expect(404);
    });
  });

  describe('allocation runs', () => {
    it('preview shows exactly what the real run then does, and writes nothing', async () => {
      const { hostel: h } = await hostelWithWarden(app, 'male');
      const [r1] = await Promise.all([room(app, h.id, 'double')]);
      const crowd = await students(app, 3);
      for (const s of crowd) await submit(s, [h.id]).expect(200);

      const plan = (await preview().expect(200)).body;
      expect(plan.dryRun).toBe(true);
      const mine = plan.items.filter((i: { student: { id: string } }) => crowd.some((c) => c.id === i.student.id));
      expect(mine.map((i: { outcome: string }) => i.outcome)).toEqual(['allocated', 'allocated', 'no_capacity']);
      expect((await prisma.room.findUniqueOrThrow({ where: { id: r1.id } })).currentOccupancy).toBe(0);
      expect(await prisma.preference.count({ where: { studentId: { in: crowd.map((c) => c.id) }, processed: false } })).toBe(3);

      const real = (await runNow().expect(201)).body;
      expect(real.run).toMatchObject({ status: 'completed', triggeredBy: { name: 'HAAS Administrator' } });
      const realMine = real.items.filter((i: { student: { id: string } }) => crowd.some((c) => c.id === i.student.id));
      expect(realMine.map((i: { outcome: string; roomNumber: string | null }) => [i.outcome, i.roomNumber])).toEqual(
        mine.map((i: { outcome: string; roomNumber: string | null }) => [i.outcome, i.roomNumber]),
      );
      await assertNoOverbooking(app, h.id);
    });

    it('first come, first served across ranks; outcomes recorded on each preference; audited', async () => {
      const { hostel: first } = await hostelWithWarden(app, 'male');
      const { hostel: second } = await hostelWithWarden(app, 'male');
      await room(app, first.id, 'single');
      await room(app, second.id, 'single');
      const [early, middle, late] = await students(app, 3);
      await submit(early, [first.id, second.id]).expect(200);
      await submit(middle, [first.id, second.id]).expect(200);
      await submit(late, [first.id, second.id]).expect(200);

      const res = (await runNow().expect(201)).body;

      expect((await roomOf(early.id))?.hostelId).toBe(first.id);
      expect((await roomOf(middle.id))?.hostelId).toBe(second.id);
      expect(await roomOf(late.id)).toBeNull();
      const prefs = await prisma.preference.findMany({ where: { studentId: { in: [early.id, middle.id, late.id] } } });
      const outcome = (id: string) => prefs.find((p) => p.studentId === id)!;
      expect(outcome(early.id)).toMatchObject({ processed: true, outcome: 'allocated', runId: res.run.id });
      expect(outcome(middle.id)).toMatchObject({ outcome: 'allocated' });
      expect(outcome(late.id)).toMatchObject({ outcome: 'no_capacity', allocationId: null });

      const item = res.items.find((i: { student: { id: string } }) => i.student.id === middle.id);
      expect(item).toMatchObject({ outcome: 'allocated', rank: 2, hostel: { id: second.id } });

      const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'allocation.create', entityId: outcome(early.id).allocationId! } });
      expect(log.afterState).toMatchObject({ source: 'preference_batch', runId: res.run.id, rank: 1 });
      await prisma.auditLog.findFirstOrThrow({ where: { action: 'allocation_run.complete', entityId: res.run.id } });

      const me = (await http().get('/api/preferences/me').set(as(middle.token)).expect(200)).body.preference;
      expect(me).toMatchObject({ outcome: 'allocated', allocation: { roomNumber: expect.any(String) } });
      await assertNoOverbooking(app, first.id);
      await assertNoOverbooking(app, second.id);
    });

    it('skips students who got a room some other way, and never places anyone in maintenance rooms', async () => {
      const { hostel: h } = await hostelWithWarden(app, 'male');
      const broken = await room(app, h.id, 'triple');
      await prisma.room.update({ where: { id: broken.id }, data: { status: 'maintenance' } });
      const ok = await room(app, h.id, 'single');
      const [roomed, waiting] = await students(app, 2);
      await submit(roomed, [h.id]).expect(200);
      await submit(waiting, [h.id]).expect(200);
      await prisma.$transaction([
        prisma.allocation.create({ data: { studentId: roomed.id, roomId: ok.id, hostelId: h.id } }),
        prisma.room.update({ where: { id: ok.id }, data: { currentOccupancy: 1, status: 'full' } }),
      ]);

      await runNow().expect(201);

      const prefs = await prisma.preference.findMany({ where: { studentId: { in: [roomed.id, waiting.id] } } });
      expect(prefs.find((p) => p.studentId === roomed.id)?.outcome).toBe('already_allocated');
      expect(prefs.find((p) => p.studentId === waiting.id)?.outcome).toBe('no_capacity');
      expect((await prisma.room.findUniqueOrThrow({ where: { id: broken.id } })).currentOccupancy).toBe(0);
    });

    it('re-checks eligibility at run time', async () => {
      const { hostel: h } = await hostelWithWarden(app, 'male');
      await room(app, h.id, 'double');
      const [s] = await students(app, 1, 'male', 2);
      await submit(s, [h.id]).expect(200);
      const admin = await prisma.user.findFirstOrThrow({ where: { role: 'admin' } });
      await prisma.eligibilityRule.create({ data: { hostelId: h.id, year: 4, createdById: admin.id } }); // rules tightened after submitting

      await runNow().expect(201);
      expect((await prisma.preference.findFirstOrThrow({ where: { studentId: s.id } })).outcome).toBe('not_eligible');
      expect(await roomOf(s.id)).toBeNull();
    });

    it('is admin-only; overview lists runs and the pending count', async () => {
      const warden = await login(app, SEED.warden);
      await http().post('/api/admin/allocation-runs').set(as(warden.token)).send({}).expect(403);
      await http().post('/api/admin/allocation-runs/preview').set(as(warden.token)).send({}).expect(403);
      const ov = (await http().get('/api/admin/allocation-runs').set(as(adminToken)).expect(200)).body;
      expect(ov.pendingCount).toEqual(expect.any(Number));
      expect(ov.runs[0]).toMatchObject({ status: 'completed' });
    });
  });
});
