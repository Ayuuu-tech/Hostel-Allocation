import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hostelWithWarden, room, students } from './fixtures';
import { createApp, login, outboxOf, prismaOf, SEED } from './helpers';

describe('notices and leave / gate pass (integration)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  type Ctx = Awaited<ReturnType<typeof setup>>;
  let a: Ctx;
  let b: Ctx;
  let adminToken: string;

  /** A hostel with its warden and two residents. */
  async function setup() {
    const { hostel, warden } = await hostelWithWarden(app);
    const r = await room(app, hostel.id, 'double');
    const [s1, s2] = await students(app, 2);
    const prisma = prismaOf(app);
    for (const s of [s1, s2]) await prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: hostel.id, status: 'active' } });
    return { hostel, warden, s1, s2 };
  }

  beforeAll(async () => {
    app = await createApp();
    a = await setup();
    b = await setup();
    adminToken = (await login(app, SEED.admin)).token;
  });
  afterAll(() => app.close());

  describe('notices', () => {
    it('a warden posts to their hostel; only that hostel sees it', async () => {
      const posted = await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'Water supply', body: 'No water from 2 to 4 pm today.', hostelId: a.hostel.id, urgent: true }).expect(201);
      expect(posted.body).toMatchObject({ title: 'Water supply', urgent: true, canEdit: true, hostel: { id: a.hostel.id } });

      const seen = await http().get('/api/notices').set(auth(a.s1.token)).expect(200);
      expect(seen.body.map((n: { id: string }) => n.id)).toContain(posted.body.id);
      expect(seen.body.find((n: { id: string }) => n.id === posted.body.id)).toMatchObject({ read: false, canEdit: false });
      expect(seen.body[0].readCount).toBeUndefined();

      const other = await http().get('/api/notices').set(auth(b.s1.token)).expect(200);
      expect(other.body.map((n: { id: string }) => n.id)).not.toContain(posted.body.id);
      const otherWarden = await http().get('/api/notices').set(auth(b.warden.token)).expect(200);
      expect(otherWarden.body.map((n: { id: string }) => n.id)).not.toContain(posted.body.id);
    });

    it('unread count drops to zero after reading, and staff see how many read it', async () => {
      const posted = await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'Mess timing', body: 'Dinner moves to 8 pm this week.', hostelId: a.hostel.id }).expect(201);
      const before = await http().get('/api/notices/unread-count').set(auth(a.s2.token)).expect(200);
      expect(before.body.count).toBeGreaterThanOrEqual(1);
      await http().post('/api/notices/read').set(auth(a.s2.token)).expect(200);
      expect((await http().get('/api/notices/unread-count').set(auth(a.s2.token)).expect(200)).body.count).toBe(0);
      const staff = await http().get('/api/notices').set(auth(a.warden.token)).expect(200);
      expect(staff.body.find((n: { id: string }) => n.id === posted.body.id).readCount).toBe(1);
    });

    it("wardens can't post to another hostel or to everyone; admins can post to everyone", async () => {
      await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'Not mine', body: 'Should be refused.', hostelId: b.hostel.id }).expect(403);
      await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'Everyone', body: 'Should be refused.' }).expect(403);
      await http().post('/api/notices').set(auth(a.s1.token)).send({ title: 'Student', body: 'Should be refused.', hostelId: a.hostel.id }).expect(403);
      const all = await http().post('/api/notices').set(auth(adminToken)).send({ title: 'Holiday', body: 'Hostel office is closed on Friday.', pinned: true }).expect(201);
      expect(all.body.hostel).toBeNull();
      for (const t of [a.s1.token, b.s1.token]) {
        const list = await http().get('/api/notices').set(auth(t)).expect(200);
        expect(list.body[0]).toMatchObject({ id: all.body.id, pinned: true });
      }
      // A warden can read a site-wide notice but not change it.
      await http().delete(`/api/notices/${all.body.id}`).set(auth(a.warden.token)).expect(403);
      await http().delete(`/api/notices/${all.body.id}`).set(auth(adminToken)).expect(204);
    });

    it('expired notices disappear for students; edit and delete are limited to the hostel staff', async () => {
      const posted = await http()
        .post('/api/notices')
        .set(auth(a.warden.token))
        .send({ title: 'Old notice', body: 'This one is already over.', hostelId: a.hostel.id, expiresAt: new Date(Date.now() - 1000).toISOString() })
        .expect(201);
      const list = await http().get('/api/notices').set(auth(a.s1.token)).expect(200);
      expect(list.body.map((n: { id: string }) => n.id)).not.toContain(posted.body.id);
      await http().put(`/api/notices/${posted.body.id}`).set(auth(b.warden.token)).send({ title: 'Hijack', body: 'Should be refused.', hostelId: b.hostel.id }).expect(403);
      const edited = await http().put(`/api/notices/${posted.body.id}`).set(auth(a.warden.token)).send({ title: 'Fresh notice', body: 'Now it is current again.', hostelId: a.hostel.id }).expect(200);
      expect(edited.body).toMatchObject({ title: 'Fresh notice', expiresAt: null });
      await http().delete(`/api/notices/${posted.body.id}`).set(auth(b.warden.token)).expect(403);
      await http().delete(`/api/notices/${posted.body.id}`).set(auth(a.warden.token)).expect(204);
      await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'x', body: 'y', hostelId: a.hostel.id }).expect(400);
    });

    it('emails the residents when asked', async () => {
      const before = outboxOf(app).length;
      await http().post('/api/notices').set(auth(a.warden.token)).send({ title: 'Fire drill', body: 'Assemble in the courtyard at 5 pm.', hostelId: a.hostel.id, email: true }).expect(201);
      await new Promise((r) => setTimeout(r, 300));
      const mails = outboxOf(app).slice(before).filter((m) => m.event === 'notice.posted');
      expect(mails).toHaveLength(2);
      expect(mails[0].subject).toBe('Hostel notice: Fire drill');
    });
  });

  describe('leave / gate pass', () => {
    const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
    const ask = (token: string, over: Record<string, unknown> = {}) =>
      http()
        .post('/api/leave')
        .set(auth(token))
        .send({ type: 'night_out', destination: 'Gurugram', reason: 'Family function at home', contactPhone: '9876543210', fromAt: hours(2), toAt: hours(30), ...over });

    it('needs a room, sane dates and one request at a time', async () => {
      const [homeless] = await students(app, 1);
      await ask(homeless.token).expect(400);
      await ask(a.s1.token, { fromAt: hours(5), toAt: hours(4) }).expect(400);
      await ask(a.s1.token, { fromAt: hours(-5), toAt: hours(4) }).expect(400);
      await ask(a.s1.token, { type: 'day_out', fromAt: hours(2), toAt: hours(40) }).expect(400);
      await ask(a.s1.token, { toAt: hours(24 * 90) }).expect(400);
      await ask(a.s1.token, { contactPhone: 'nope' }).expect(400);
      const ok = await ask(a.s1.token).expect(201);
      expect(ok.body).toMatchObject({ status: 'pending', hostel: { id: a.hostel.id }, overdue: false });
      expect(ok.body.passCode).toMatch(/^[A-Z2-9]{6}$/);
      await ask(a.s1.token, { fromAt: hours(10), toAt: hours(20) }).expect(409);
      await http().post(`/api/leave/${ok.body.id}/cancel`).set(auth(a.s2.token)).expect(404);
      await http().post(`/api/leave/${ok.body.id}/cancel`).set(auth(a.s1.token)).expect(200);
      await http().post(`/api/leave/${ok.body.id}/cancel`).set(auth(a.s1.token)).expect(409);
    });

    it('the warden of the hostel approves; the pass goes out and comes back in', async () => {
      const req = (await ask(a.s2.token).expect(201)).body;
      await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(b.warden.token)).send({ decision: 'approved' }).expect(403);
      await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(a.s1.token)).send({ decision: 'approved' }).expect(403);
      await http().post(`/api/manage/leave/${req.id}/check-out`).set(auth(a.warden.token)).expect(409);

      const before = outboxOf(app).length;
      const approved = await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(a.warden.token)).send({ decision: 'approved', remarks: 'Be back on time' }).expect(200);
      expect(approved.body).toMatchObject({ status: 'approved', remarks: 'Be back on time' });
      expect(approved.body.decidedBy).toEqual(expect.any(String));
      expect(outboxOf(app).slice(before).find((m) => m.event === 'leave.decided')?.text).toContain(req.passCode);
      await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(a.warden.token)).send({ decision: 'rejected', remarks: 'Too late' }).expect(409);

      const found = await http().get(`/api/manage/leave/pass/${req.passCode.toLowerCase()}`).set(auth(a.warden.token)).expect(200);
      expect(found.body.id).toBe(req.id);
      await http().get(`/api/manage/leave/pass/${req.passCode}`).set(auth(b.warden.token)).expect(403);
      await http().get('/api/manage/leave/pass/ZZZZZZ').set(auth(a.warden.token)).expect(404);

      const out = await http().post(`/api/manage/leave/${req.id}/check-out`).set(auth(a.warden.token)).expect(200);
      expect(out.body).toMatchObject({ status: 'out', checkedOutAt: expect.any(String) });
      await http().post(`/api/leave/${req.id}/cancel`).set(auth(a.s2.token)).expect(409);
      expect((await http().get('/api/manage/leave/summary').set(auth(a.warden.token)).expect(200)).body).toMatchObject({ out: 1, overdue: 0 });

      // Past the return time while still out → overdue.
      await prismaOf(app).leaveRequest.update({ where: { id: req.id }, data: { toAt: new Date(Date.now() - 60_000) } });
      const overdue = await http().get('/api/manage/leave?only=overdue').set(auth(a.warden.token)).expect(200);
      expect(overdue.body).toHaveLength(1);
      expect(overdue.body[0]).toMatchObject({ id: req.id, overdue: true });

      const back = await http().post(`/api/manage/leave/${req.id}/check-in`).set(auth(a.warden.token)).expect(200);
      expect(back.body).toMatchObject({ status: 'returned', overdue: false });
      await http().post(`/api/manage/leave/${req.id}/check-in`).set(auth(a.warden.token)).expect(409);
      const mine = await http().get('/api/leave/mine').set(auth(a.s2.token)).expect(200);
      expect(mine.body[0]).toMatchObject({ id: req.id, status: 'returned' });
      const audit = await prismaOf(app).auditLog.findMany({ where: { entityId: req.id }, orderBy: { createdAt: 'asc' } });
      expect(audit.map((x) => x.action)).toEqual(['leave.request', 'leave.approve', 'leave.check_out', 'leave.check_in']);
    });

    it('a rejection needs a reason; lists are limited to the warden’s hostels', async () => {
      const req = (await ask(b.s1.token).expect(201)).body;
      await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(b.warden.token)).send({ decision: 'rejected' }).expect(400);
      const rejected = await http().post(`/api/manage/leave/${req.id}/decision`).set(auth(b.warden.token)).send({ decision: 'rejected', remarks: 'Exams this week' }).expect(200);
      expect(rejected.body.status).toBe('rejected');
      const listA = await http().get('/api/manage/leave').set(auth(a.warden.token)).expect(200);
      expect(listA.body.every((l: { hostel: { id: string } }) => l.hostel.id === a.hostel.id)).toBe(true);
      await http().get(`/api/manage/leave?hostelId=${b.hostel.id}`).set(auth(a.warden.token)).expect(403);
      const all = await http().get(`/api/manage/leave?hostelId=${b.hostel.id}`).set(auth(adminToken)).expect(200);
      expect(all.body.map((l: { id: string }) => l.id)).toContain(req.id);
      await http().get('/api/manage/leave').set(auth(a.s1.token)).expect(403);
      // After a rejection the same dates can be asked for again.
      await ask(b.s1.token).expect(201);
    });

    it('two wardens deciding at once: exactly one wins', async () => {
      const req = (await ask(b.s2.token).expect(201)).body;
      const results = await Promise.all([
        http().post(`/api/manage/leave/${req.id}/decision`).set(auth(b.warden.token)).send({ decision: 'approved' }),
        http().post(`/api/manage/leave/${req.id}/decision`).set(auth(adminToken)).send({ decision: 'rejected', remarks: 'No' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });
});
