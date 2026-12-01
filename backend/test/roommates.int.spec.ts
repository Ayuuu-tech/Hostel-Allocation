import { INestApplication } from '@nestjs/common';
import type { HostelMatches, LifestyleInput } from '@haas/shared';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, openWindow, room, students } from './fixtures';
import { createApp, prismaOf } from './helpers';

const EARLY = { sleep: 'before_10', wake: 'before_6', lights: 'dark', noise: 'quiet', tidy: 'very', guests: 'rarely' };
const OWL = { sleep: 'after_12', wake: 'after_8', lights: 'dim', noise: 'loud', tidy: 'relaxed', guests: 'often' };

describe('roommate matching: preferences and room scores (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const save = (token: string, body: Partial<LifestyleInput> & { discoverable?: boolean }) =>
    http().put('/api/lifestyle/me').set(auth(token)).send({ dealbreakers: [], languages: [], ...body });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  it('saves and returns the student’s own preferences', async () => {
    const [s] = await students(app, 1);
    expect((await http().get('/api/lifestyle/me').set(auth(s.token)).expect(200)).body).toEqual({ profile: null });
    await save(s.token, { answers: EARLY, dealbreakers: ['lights'], languages: ['Hindi'] }).expect(200);
    const res = await http().get('/api/lifestyle/me').set(auth(s.token)).expect(200);
    expect(res.body.profile).toMatchObject({ answers: EARLY, dealbreakers: ['lights'], languages: ['Hindi'], discoverable: true });
  });

  it.each([
    [{ answers: { mood: 'happy' } }, 'Unknown question "mood"'],
    [{ answers: { sleep: 'noon' } }, '"noon" is not an answer to "When do you usually sleep?"'],
    [{ answers: {} }, 'Answer at least one question'],
    [{ answers: EARLY, dealbreakers: ['sleep', 'lights', 'noise'] }, 'Pick at most 2 must-haves'],
    [{ answers: { sleep: 'before_10' }, dealbreakers: ['lights'] }, 'A must-have needs an answer'],
    [{ answers: EARLY, languages: ['Klingon'] }, 'Unknown language'],
  ])('rejects bad input (%#)', async (body, message) => {
    const [s] = await students(app, 1);
    const res = await save(s.token, body as Partial<LifestyleInput>).expect(400);
    expect(res.body.message).toBe(message);
  });

  it('never writes the answers into the audit log', async () => {
    const [s] = await students(app, 1);
    await save(s.token, { answers: EARLY }).expect(200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: s.id, action: 'lifestyle.update' } });
    expect(JSON.stringify(log.afterState)).not.toContain('before_10');
    expect(log.afterState).toEqual({ answered: 6, discoverable: true });
  });

  it('scores every occupied room against its occupants, without revealing their answers', async () => {
    const { hostel } = await hostelWithWarden(app, 'male');
    const [quietRoom, loudRoom, emptyRoom] = await Promise.all([room(app, hostel.id, 'double', '101'), room(app, hostel.id, 'double', '102'), room(app, hostel.id, 'double', '103')]);
    const [me, early, owl, silent] = await students(app, 4);
    await save(me.token, { answers: EARLY }).expect(200);
    await save(early.token, { answers: EARLY }).expect(200);
    await save(owl.token, { answers: OWL }).expect(200);
    // silent has no preferences: counted as an occupant, not in the score
    for (const [s, r] of [[early, quietRoom], [owl, loudRoom], [silent, loudRoom]] as const) {
      await prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: hostel.id } });
    }

    const res = await http().get(`/api/hostels/${hostel.id}/matches`).set(auth(me.token)).expect(200);
    const body: HostelMatches = res.body;
    expect(body.hasProfile).toBe(true);
    const byRoom = new Map(body.rooms.map((r) => [r.roomId, r]));
    expect(byRoom.get(quietRoom.id)).toMatchObject({ score: 100, notAMatch: false, occupants: 1, profiled: 1 });
    expect(byRoom.get(loudRoom.id)).toMatchObject({ occupants: 2, profiled: 1 });
    expect(byRoom.get(loudRoom.id)!.score!).toBeLessThan(20);
    expect(byRoom.has(emptyRoom.id)).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/after_12|before_10|"answers"/);
  });

  it('without preferences there is nothing to score', async () => {
    const { hostel } = await hostelWithWarden(app, 'male');
    const [me] = await students(app, 1);
    expect((await http().get(`/api/hostels/${hostel.id}/matches`).set(auth(me.token)).expect(200)).body).toEqual({ hasProfile: false, rooms: [] });
  });

  it('keeps the gender rule: no scores for a hostel the student cannot access', async () => {
    const { hostel } = await hostelWithWarden(app, 'female');
    const [me] = await students(app, 1, 'male');
    await save(me.token, { answers: EARLY }).expect(200);
    await http().get(`/api/hostels/${hostel.id}/matches`).set(auth(me.token)).expect(403);
  });

  it('deleting preferences removes them', async () => {
    const [s] = await students(app, 1);
    await save(s.token, { answers: EARLY }).expect(200);
    await http().delete('/api/lifestyle/me').set(auth(s.token)).expect(204);
    expect((await http().get('/api/lifestyle/me').set(auth(s.token)).expect(200)).body.profile).toBeNull();
  });
});

describe('roommate matching: suggestions, requests, groups, booking together (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const save = (token: string, answers: Record<string, string>, extra: Record<string, unknown> = {}) =>
    http().put('/api/lifestyle/me').set(auth(token)).send({ answers, dealbreakers: [], languages: [], ...extra }).expect(200);
  const send = (from: { token: string }, to: { id: string }) => http().post('/api/roommates/requests').set(auth(from.token)).send({ toId: to.id });
  const incomingId = async (s: { token: string }) => (await http().get('/api/roommates').set(auth(s.token)).expect(200)).body.incoming[0].id as string;
  const accept = async (s: { token: string }) => http().post(`/api/roommates/requests/${await incomingId(s)}/accept`).set(auth(s.token)).expect(200);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  /** Students with preferences who could share the seeded boys' hostels. */
  async function people(n: number, answers = EARLY, gender: 'male' | 'female' = 'male') {
    const list = await students(app, n, gender);
    for (const s of list) await save(s.token, answers);
    return list;
  }

  it('suggests the best matches first, and only sensible ones', async () => {
    const FULL = { ...EARLY, study: 'morning', temperature: 'warm', food: 'no', social: 'chatty' };
    const [me, twin, owl, hidden, housed] = await people(5, FULL);
    await save(owl.token, OWL);
    await save(hidden.token, FULL, { discoverable: false });
    const [girl] = await people(1, FULL, 'female');
    const [picky] = await people(1, { ...EARLY, lights: 'dim' });
    await save(picky.token, { ...EARLY, lights: 'dim' }, { dealbreakers: ['lights'] });
    const someRoom = await prisma.room.findFirstOrThrow({ where: { hostel: { code: 'BSH' }, status: { not: 'maintenance' } } });
    await prisma.allocation.create({ data: { studentId: housed.id, roomId: someRoom.id, hostelId: someRoom.hostelId } });

    const res = await http().get('/api/roommates/suggestions').set(auth(me.token)).expect(200);
    const ids: string[] = res.body.suggestions.map((s: { userId: string }) => s.userId);
    expect(ids).toContain(twin.id);
    expect(ids.indexOf(twin.id)).toBeLessThan(ids.includes(owl.id) ? ids.indexOf(owl.id) : Infinity);
    for (const excluded of [me, hidden, housed, girl, picky]) expect(ids).not.toContain(excluded.id);
    const twinRow = res.body.suggestions.find((s: { userId: string }) => s.userId === twin.id);
    expect(twinRow).toMatchObject({ score: 100, reasons: ['Same bedtime', 'Same lights at night'], groupSize: 1, requestId: null });
    expect(JSON.stringify(res.body)).not.toMatch(/"answers"|before_10/);
  });

  it('without preferences there are no suggestions', async () => {
    const [s] = await students(app, 1);
    expect((await http().get('/api/roommates/suggestions').set(auth(s.token)).expect(200)).body).toEqual({ hasProfile: false, suggestions: [] });
  });

  it('request → accept makes a group; emails and the overview follow', async () => {
    const [a, b] = await people(2);
    await send(a, b).expect(201);
    const bEmail = (await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).email;
    const outbox = app.get(require('../src/notifications/notifications.service').NotificationsService).outbox;
    expect(outbox.find((m: { to: string; event: string }) => m.to === bEmail && m.event === 'roommate.request')?.subject).toMatch(/wants to be your roommate$/);

    await send(a, b).expect(409); // already sent
    const reverse = await send(b, a).expect(409);
    expect(reverse.body.message).toMatch(/already sent you a request: accept it instead$/);

    const res = await accept(b);
    expect(res.body.group.members).toHaveLength(1);
    expect(res.body.group.members[0]).toMatchObject({ userId: a.id, score: 100 });
    const aView = (await http().get('/api/roommates').set(auth(a.token)).expect(200)).body;
    expect(aView.group.id).toBe(res.body.group.id);
    expect(aView.outgoing).toHaveLength(0);
  });

  it('groups grow to 3 at most', async () => {
    const [a, b, c, d] = await people(4);
    await send(a, b).expect(201);
    await accept(b);
    await send(c, a).expect(201);
    await accept(a);
    expect((await http().get('/api/roommates').set(auth(c.token)).expect(200)).body.group.members).toHaveLength(2);
    const full = await send(d, a).expect(409);
    expect(full.body.message).toBe("Together you'd be more than 3: a room holds at most 3");
  });

  it('decline, cancel and leave', async () => {
    const [a, b, c] = await people(3);
    await send(a, b).expect(201);
    await http().post(`/api/roommates/requests/${await incomingId(b)}/decline`).set(auth(b.token)).expect(200);
    await send(a, c).expect(201);
    const outgoing = (await http().get('/api/roommates').set(auth(a.token))).body.outgoing[0].id;
    await http().post(`/api/roommates/requests/${outgoing}/cancel`).set(auth(a.token)).expect(200);
    expect((await http().get('/api/roommates').set(auth(c.token))).body.incoming).toHaveLength(0);

    await send(a, b).expect(201);
    await accept(b);
    await http().post('/api/roommates/leave').set(auth(a.token)).expect(200);
    expect((await http().get('/api/roommates').set(auth(b.token))).body.group).toBeNull(); // a group of one dissolves
  });

  it('refuses requests across genders and to students who are not looking', async () => {
    const [a] = await people(1);
    const [girl] = await people(1, EARLY, 'female');
    expect((await send(a, girl).expect(403)).body.message).toBe('Roommates must be in the same hostels: same gender only');
    const [shy] = await people(1);
    await save(shy.token, EARLY, { discoverable: false });
    expect((await send(a, shy).expect(400)).body.message).toBe("This student isn't looking for a roommate");
  });

  describe('booking a room together', () => {
    async function groupInHostel(n: number) {
      const { hostel } = await hostelWithWarden(app, 'male');
      await openWindow(app, hostel.id);
      const members = await people(n);
      for (const m of members.slice(1)) {
        await send(members[0], m).expect(201);
        await accept(m);
      }
      return { hostel, members };
    }
    const book = (s: { token: string }, roomId: string, withGroup = true) => http().post(`/api/rooms/${roomId}/select`).set(auth(s.token)).send({ withGroup });

    it('one member books a bed for everyone in the group', async () => {
      const { hostel, members } = await groupInHostel(2);
      const r = await room(app, hostel.id, 'double', '101');
      await book(members[0], r.id).expect(201);
      expect(await prisma.allocation.count({ where: { roomId: r.id, status: 'active' } })).toBe(2);
      await assertNoOverbooking(app, hostel.id);
      const log = await prisma.auditLog.findFirst({ where: { action: 'allocation.create', afterState: { path: ['studentId'], equals: members[1].id } } });
      expect(log?.afterState).toMatchObject({ source: 'group_booking' });
    });

    it('refuses a room without enough free beds, booking nobody', async () => {
      const { hostel, members } = await groupInHostel(3);
      const r = await room(app, hostel.id, 'double', '101');
      const res = await book(members[0], r.id).expect(409);
      expect(res.body).toMatchObject({ code: 'ROOM_FULL', message: 'This room has 2 free beds; your group needs 3. Please pick another.' });
      expect(await prisma.allocation.count({ where: { roomId: r.id } })).toBe(0);
    });

    it('refuses when a member is not eligible for the hostel', async () => {
      const { hostel, members } = await groupInHostel(2);
      const r = await room(app, hostel.id, 'double', '101');
      await prisma.studentProfile.update({ where: { userId: members[1].id }, data: { year: 4 } });
      await prisma.eligibilityRule.create({ data: { hostelId: hostel.id, year: 2, createdById: (await prisma.user.findFirstOrThrow({ where: { role: 'admin' } })).id } });
      const res = await book(members[0], r.id).expect(403);
      expect(res.body.message).toMatch(/can't live in this hostel \(gender or eligibility rules\)\.$/);
      expect(await prisma.allocation.count({ where: { roomId: r.id } })).toBe(0);
    });

    it('without withGroup, books just the student', async () => {
      const { hostel, members } = await groupInHostel(2);
      const r = await room(app, hostel.id, 'double', '101');
      await book(members[0], r.id, false).expect(201);
      expect(await prisma.allocation.count({ where: { roomId: r.id, status: 'active' } })).toBe(1);
    });

    it('two groups racing for one triple never overbook it', async () => {
      const g1 = await groupInHostel(2);
      const r = await room(app, g1.hostel.id, 'triple', '101');
      const g2 = await people(2);
      await send(g2[0], g2[1]).expect(201);
      await accept(g2[1]);
      const results = await Promise.all([book(g1.members[0], r.id), book(g2[0], r.id)]);
      expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
      await assertNoOverbooking(app, g1.hostel.id);
      expect(await prisma.allocation.count({ where: { roomId: r.id, status: 'active' } })).toBe(2);
    });
  });
});

describe('roommate matching in automatic allocation (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const save = (token: string, answers: Record<string, string>) => http().put('/api/lifestyle/me').set(auth(token)).send({ answers, dealbreakers: [], languages: [] }).expect(200);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  /** Two doubles: 101 has a night owl, 102 an early bird. */
  async function twoRooms() {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    const r101 = await room(app, hostel.id, 'double', '101');
    const r102 = await room(app, hostel.id, 'double', '102');
    const [owl, early] = await students(app, 2);
    await save(owl.token, OWL);
    await save(early.token, EARLY);
    for (const [s, r] of [[owl, r101], [early, r102]] as const) {
      await prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: hostel.id } });
      await prisma.room.update({ where: { id: r.id }, data: { currentOccupancy: 1, status: 'partial' } });
    }
    return { hostel, warden, r101, r102 };
  }
  const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email;

  it('bulk upload places each student with the roommate they match', async () => {
    const { warden } = await twoRooms();
    const [newEarly, newOwl] = await students(app, 2);
    await save(newEarly.token, EARLY);
    await save(newOwl.token, OWL);
    const csv = `email\n${await emailOf(newEarly.id)}\n${await emailOf(newOwl.id)}`;

    const plain = await http().post('/api/manage/bulk-allocations/preview').set(auth(warden.token)).send({ csv }).expect(200);
    expect(plain.body.rows.map((r: { roomNumber: string }) => r.roomNumber)).toEqual(['101', '102']); // normal order ignores lifestyles
    expect(plain.body.rows[0].match).toBeNull();

    const res = await http().post('/api/manage/bulk-allocations').set(auth(warden.token)).send({ csv, matchRoommates: true }).expect(201);
    expect(res.body.rows.map((r: { roomNumber: string }) => r.roomNumber)).toEqual(['102', '101']);
    expect(res.body.rows[0].match).toEqual({ score: 100, notAMatch: false });
  });

  it('the preference run can match roommates too', async () => {
    const { hostel } = await twoRooms();
    const [s] = await students(app, 1);
    await save(s.token, OWL);
    await http().put('/api/preferences/me').set(auth(s.token)).send({ rankedHostelIds: [hostel.id] }).expect(200);
    const admin = await require('./helpers').login(app, require('./helpers').SEED.admin);

    const preview = await http().post('/api/admin/allocation-runs/preview').set(auth(admin.token)).send({ matchRoommates: true }).expect(200);
    const planned = preview.body.items.find((i: { student: { id: string } }) => i.student.id === s.id);
    expect(planned).toMatchObject({ roomNumber: '101', match: { score: 100 } });

    const run = await http().post('/api/admin/allocation-runs').set(auth(admin.token)).send({ matchRoommates: true }).expect(201);
    const done = run.body.items.find((i: { student: { id: string } }) => i.student.id === s.id);
    expect(done).toMatchObject({ outcome: 'allocated', roomNumber: '101', match: { score: 100 } });
  });
});

describe('room harmony and roommate feedback (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const save = (token: string, answers: Record<string, string>, extra: Record<string, unknown> = {}) =>
    http().put('/api/lifestyle/me').set(auth(token)).send({ answers, dealbreakers: [], languages: [], ...extra }).expect(200);
  const DAY = 86_400_000;

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  async function shared(answers: [Record<string, string>, Record<string, string>], roomNumber: string, hostelId: string, daysAgo = 0, extra: Record<string, unknown> = {}) {
    const r = await room(app, hostelId, 'double', roomNumber);
    const pair = await students(app, 2);
    await save(pair[0].token, answers[0], extra);
    await save(pair[1].token, answers[1]);
    for (const s of pair) await prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId, allocatedAt: new Date(Date.now() - daysAgo * DAY) } });
    await prisma.room.update({ where: { id: r.id }, data: { currentOccupancy: 2, status: 'full' } });
    return { room: r, pair };
  }

  it('lists shared rooms worst fit first, with scores only', async () => {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    await shared([EARLY, EARLY], '101', hostel.id);
    await shared([EARLY, OWL], '102', hostel.id);
    await shared([EARLY, { ...EARLY, lights: 'dim' }], '103', hostel.id, 0, { dealbreakers: ['lights'] });

    const res = await http().get(`/api/manage/hostels/${hostel.id}/occupancy`).set(auth(warden.token)).expect(200);
    const rows = res.body.harmony.map((h: { roomNumber: string; score: number; notAMatch: boolean }) => [h.roomNumber, h.notAMatch, h.score]);
    expect(rows[0]).toEqual(['103', true, 0]);
    expect(rows[1][0]).toBe('102');
    expect(rows[2]).toEqual(['101', false, 100]);
    expect(JSON.stringify(res.body.harmony)).not.toMatch(/before_10|after_12|"answers"/);
  });

  it('asks for feedback only after a few weeks together, once, and shows it to the warden', async () => {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    const fresh = await shared([EARLY, EARLY], '201', hostel.id, 1);
    expect((await http().get('/api/roommates/feedback').set(auth(fresh.pair[0].token)).expect(200)).body).toEqual({ due: false, given: null });
    await http().post('/api/roommates/feedback').set(auth(fresh.pair[0].token)).send({ rating: 5 }).expect(400);

    const settled = await shared([EARLY, OWL], '202', hostel.id, 30);
    const [a] = settled.pair;
    expect((await http().get('/api/roommates/feedback').set(auth(a.token)).expect(200)).body.due).toBe(true);
    await http().post('/api/roommates/feedback').set(auth(a.token)).send({ rating: 6 }).expect(400);
    const res = await http().post('/api/roommates/feedback').set(auth(a.token)).send({ rating: 2, comment: 'Different sleep times' }).expect(201);
    expect(res.body).toEqual({ due: false, given: { rating: 2, comment: 'Different sleep times' } });
    expect((await http().post('/api/roommates/feedback').set(auth(a.token)).send({ rating: 3 }).expect(409)).body.message).toBe('You already rated this room');

    const report = await http().get(`/api/manage/hostels/${hostel.id}/occupancy`).set(auth(warden.token)).expect(200);
    const room202 = report.body.harmony.find((h: { roomNumber: string }) => h.roomNumber === '202');
    expect(room202).toMatchObject({ rating: 2, ratings: 1, comments: ['Different sleep times'] });
  });

  it('a student alone in a room is never asked', async () => {
    const { hostel } = await hostelWithWarden(app, 'male');
    const r = await room(app, hostel.id, 'single', '301');
    const [s] = await students(app, 1);
    await prisma.allocation.create({ data: { studentId: s.id, roomId: r.id, hostelId: hostel.id, allocatedAt: new Date(Date.now() - 60 * DAY) } });
    expect((await http().get('/api/roommates/feedback').set(auth(s.token)).expect(200)).body.due).toBe(false);
  });
});
