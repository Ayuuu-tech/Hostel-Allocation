import { INestApplication } from '@nestjs/common';
import type { BulkResult } from '@haas/shared';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { assertNoOverbooking, hostelWithWarden, openWindow, room, students } from './fixtures';
import { createApp, login, outboxOf, prismaOf, register, SEED } from './helpers';

describe('bulk allocation from CSV (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  /** A fresh boys' hostel with rooms 101 (triple) and 102 (double), its warden, and n students. */
  async function setup(n: number) {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    const r101 = await room(app, hostel.id, 'triple', '101');
    const r102 = await room(app, hostel.id, 'double', '102');
    const list = await students(app, n);
    const users = await prisma.user.findMany({ where: { id: { in: list.map((s) => s.id) } }, select: { id: true, email: true } });
    const emails = list.map((s) => users.find((u) => u.id === s.id)!.email);
    return { hostel, warden, r101, r102, list, emails };
  }
  const preview = (token: string, csv: string) => http().post('/api/manage/bulk-allocations/preview').set(auth(token)).send({ csv });
  const upload = (token: string, csv: string, fileName = 'students.csv') => http().post('/api/manage/bulk-allocations').set(auth(token)).send({ csv, fileName });

  it('preview shows the plan and writes nothing', async () => {
    const { hostel, warden, emails, list } = await setup(3);
    const res = await preview(warden.token, `email\n${emails.join('\n')}`).expect(200);
    const body: BulkResult = res.body;
    expect(body).toMatchObject({ dryRun: true, batch: null, counts: { total: 3, allocated: 3, errors: 0 } });
    expect(body.rows.map((r) => [r.hostel?.id, r.roomNumber])).toEqual([
      [hostel.id, '101'],
      [hostel.id, '101'],
      [hostel.id, '101'],
    ]);
    expect(await prisma.allocation.count({ where: { studentId: { in: list.map((s) => s.id) } } })).toBe(0);
  });

  it('upload allocates, fills partly-filled rooms first, records the batch, audits and emails', async () => {
    const { hostel, warden, emails, list } = await setup(4);
    const res = await upload(warden.token, `email,name\n${emails.map((e, i) => `${e},Student ${i}`).join('\n')}`).expect(201);
    const body: BulkResult = res.body;
    expect(body.counts).toMatchObject({ total: 4, allocated: 4, errors: 0 });
    expect(body.rows.map((r) => r.roomNumber)).toEqual(['101', '101', '101', '102']);
    expect(body.batch).toMatchObject({ fileName: 'students.csv', total: 4, allocated: 4, errors: 0, activeAllocations: 4, undoneAt: null });

    const allocations = await prisma.allocation.findMany({ where: { studentId: { in: list.map((s) => s.id) }, status: 'active' } });
    expect(allocations).toHaveLength(4);
    expect(new Set(allocations.map((a) => a.batchId))).toEqual(new Set([body.batch!.id]));
    await assertNoOverbooking(app, hostel.id);

    expect(await prisma.auditLog.count({ where: { action: 'allocation_batch.create', entityId: body.batch!.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'allocation.create', entityId: { in: allocations.map((a) => a.id) } } })).toBe(4);
    const mail = outboxOf(app).find((m) => m.to === emails[3] && m.event === 'allocation.assigned');
    expect(mail?.subject).toBe(`Your hostel room: ${hostel.name}, room 102`);
  });

  it('reports every problem per row, and still allocates the good rows', async () => {
    const { warden, emails, list } = await setup(4);
    const [girl] = await students(app, 1, 'female');
    const girlEmail = (await prisma.user.findUniqueOrThrow({ where: { id: girl.id } })).email;
    const other = await hostelWithWarden(app, 'male'); // a hostel this warden doesn't manage
    // emails[1] already has a room
    const taken = await room(app, other.hostel.id, 'single', '900');
    await prisma.allocation.create({ data: { studentId: list[1].id, roomId: taken.id, hostelId: other.hostel.id } });

    const csv = [
      'email,roll_no,hostel',
      `${emails[0]},,`, // fine
      `nobody-here@test.bmu.edu.in,,`, // no account
      `,${list[0].rollNo},`, // same student as line 2, by roll number
      `${emails[1]},,`, // already has a room
      `${girlEmail},,`, // girl → boys' hostels only
      `${emails[2]},,XYZ`, // unknown hostel
      `${emails[2].replace('@', '+x@')},,`, // no account
      `${emails[3]},,${other.hostel.code}`, // not this warden's hostel
    ].join('\n');
    const body: BulkResult = (await upload(warden.token, csv).expect(201)).body;
    const codes = body.rows.map((r) => r.error?.code ?? r.outcome);
    expect(codes).toEqual(['allocated', 'no_account', 'duplicate_row', 'already_allocated', 'not_eligible', 'unknown_hostel', 'no_account', 'hostel_not_managed']);
    expect(body.rows[2].error?.message).toBe('Same student as line 2.');
    expect(body.rows[3].error?.message).toMatch(/^Already has a room: Test Hostel .+, room 900\.$/);
    expect(body.counts).toMatchObject({ total: 8, allocated: 1, errors: 7 });
  });

  it('a row with no email or roll number is an error, not a crash', async () => {
    const { warden, emails } = await setup(1);
    const body: BulkResult = (await upload(warden.token, `email,name\n,Nameless\n${emails[0]},Ok`).expect(201)).body;
    expect(body.rows.map((r) => r.error?.code ?? 'ok')).toEqual(['missing_identifier', 'ok']);
  });

  it('puts a group in one room', async () => {
    const { warden, emails } = await setup(4);
    const csv = `email,group\n${emails[0]},\n${emails[1]},friends\n${emails[2]},\n${emails[3]},friends`;
    const body: BulkResult = (await upload(warden.token, csv).expect(201)).body;
    const room = (i: number) => body.rows[i].roomNumber;
    expect(room(1)).toBe(room(3)); // the two friends together
    expect(body.rows.every((r) => r.outcome === 'allocated')).toBe(true);
  });

  it('honours a hostel and room given in the file', async () => {
    const { hostel, warden, emails } = await setup(1);
    const body: BulkResult = (await upload(warden.token, `email,hostel,room\n${emails[0]},${hostel.code},102`).expect(201)).body;
    expect(body.rows[0]).toMatchObject({ outcome: 'allocated', roomNumber: '102', hostel: { code: hostel.code } });
  });

  it('only wardens and admins can upload; wardens only see their own uploads', async () => {
    const { warden, emails } = await setup(1);
    const student = await register(app);
    await upload(student.token, `email\n${emails[0]}`).expect(403);

    const mine: BulkResult = (await upload(warden.token, `email\n${emails[0]}`).expect(201)).body;
    const other = await hostelWithWarden(app);
    await http().get(`/api/manage/bulk-allocations/${mine.batch!.id}`).set(auth(other.warden.token)).expect(403);
    const otherList = await http().get('/api/manage/bulk-allocations').set(auth(other.warden.token)).expect(200);
    expect(otherList.body.map((b: { id: string }) => b.id)).not.toContain(mine.batch!.id);

    const admin = await login(app, SEED.admin);
    const detail = await http().get(`/api/manage/bulk-allocations/${mine.batch!.id}`).set(auth(admin.token)).expect(200);
    expect(detail.body.rows[0]).toMatchObject({ outcome: 'allocated' });
  });

  it('never overbooks when a bulk upload and live selection race for the same rooms', async () => {
    const { hostel, warden, r101, r102, emails } = await setup(5);
    await openWindow(app, hostel.id);
    const live = await students(app, 5);
    const results = await Promise.all([
      upload(warden.token, `email\n${emails.join('\n')}`),
      ...live.map((s, i) => http().post(`/api/rooms/${i % 2 ? r102.id : r101.id}/select`).set(auth(s.token))),
    ]);
    expect(results[0].status).toBe(201);
    await assertNoOverbooking(app, hostel.id); // 5 beds, 10 students: never more than 5 placed
    const placed = await prisma.allocation.count({ where: { hostelId: hostel.id, status: 'active' } });
    expect(placed).toBe(5);
  });

  it('accepts a full 500-row file (bigger than the default 100 KB body limit)', async () => {
    const { warden } = await setup(0);
    const csv = 'email,name\n' + Array.from({ length: 500 }, (_, i) => `nobody${i}@test.bmu.edu.in,${'Long Name '.repeat(20)}${i}`).join('\n');
    expect(csv.length).toBeGreaterThan(100_000);
    const body: BulkResult = (await preview(warden.token, csv).expect(200)).body;
    expect(body.counts).toMatchObject({ total: 500, errors: 500 });
  });

  it('rejects a file without an email or roll_no column', async () => {
    const { warden } = await setup(0);
    const res = await preview(warden.token, 'name\nAarav').expect(400);
    expect(res.body.message).toMatch(/header with an "email" or "roll_no" column/);
  });
});

describe('undoing a bulk upload (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  async function uploaded(n: number) {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    await room(app, hostel.id, 'triple', '101');
    const list = await students(app, n);
    const users = await prisma.user.findMany({ where: { id: { in: list.map((s) => s.id) } }, select: { id: true, email: true } });
    const csv = `email\n${list.map((s) => users.find((u) => u.id === s.id)!.email).join('\n')}`;
    const res = await http().post('/api/manage/bulk-allocations').set(auth(warden.token)).send({ csv }).expect(201);
    return { hostel, warden, list, batch: (res.body as BulkResult).batch!, emails: users.map((u) => u.email) };
  }

  it('takes the rooms back, frees the beds, audits and emails the students', async () => {
    const { hostel, warden, list, batch, emails } = await uploaded(3);
    const res = await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(warden.token)).expect(200);
    expect(res.body).toMatchObject({ removed: 3, skipped: 0, batch: { activeAllocations: 0, undoneBy: { id: expect.any(String) } } });
    expect(res.body.batch.undoneAt).toEqual(expect.any(String));

    expect(await prisma.allocation.count({ where: { studentId: { in: list.map((s) => s.id) }, status: 'active' } })).toBe(0);
    const r = await prisma.room.findFirstOrThrow({ where: { hostelId: hostel.id, roomNumber: '101' } });
    expect(r).toMatchObject({ currentOccupancy: 0, status: 'available' });
    await assertNoOverbooking(app, hostel.id);
    expect(await prisma.auditLog.count({ where: { action: 'allocation_batch.undo', entityId: batch.id } })).toBe(1);
    expect(outboxOf(app).some((m) => emails.includes(m.to) && m.event === 'allocation.withdrawn')).toBe(true);
  });

  it('leaves alone students who already moved, and reports them as skipped', async () => {
    const { warden, list, batch } = await uploaded(3);
    const moved = await prisma.allocation.findFirstOrThrow({ where: { studentId: list[0].id, status: 'active' } });
    await http().post(`/api/manage/allocations/${moved.id}/vacate`).set(auth(warden.token)).send({ reason: 'left the hostel' }).expect(200);

    const res = await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(warden.token)).expect(200);
    expect(res.body).toMatchObject({ removed: 2, skipped: 1 });
  });

  it('cannot be undone twice, or by another warden', async () => {
    const { warden, batch } = await uploaded(1);
    const other = await hostelWithWarden(app);
    await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(other.warden.token)).expect(403);
    await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(warden.token)).expect(200);
    const again = await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(warden.token)).expect(409);
    expect(again.body.message).toBe('This upload was already undone');
  });

  it('an admin can undo any upload', async () => {
    const { batch } = await uploaded(1);
    const admin = await login(app, SEED.admin);
    await http().post(`/api/manage/bulk-allocations/${batch.id}/undo`).set(auth(admin.token)).expect(200);
  });
});

describe('bulk upload creating missing accounts (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const tag = () => Math.random().toString(36).slice(2, 8);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  async function wardenWithRoom() {
    const { hostel, warden } = await hostelWithWarden(app, 'male');
    await room(app, hostel.id, 'double', '101');
    return { hostel, warden };
  }
  const newStudent = () => {
    const t = tag();
    return { email: `new-${t}@test.bmu.edu.in`, roll: `NEW${t.toUpperCase()}01`, line: '' };
  };
  const csvFor = (s: { email: string; roll: string }, extra = 'male,2,B.Tech CSE,2024-2028') => `email,roll_no,name,gender,year,stream,batch\n${s.email},${s.roll},Neha Sharma,${extra}`;
  const send = (path: string, token: string, csv: string, createAccounts: boolean) => http().post(`/api/manage/bulk-allocations${path}`).set(auth(token)).send({ csv, createAccounts });

  it('without the option, unknown students are reported, not created', async () => {
    const { warden } = await wardenWithRoom();
    const s = newStudent();
    const body: BulkResult = (await send('/preview', warden.token, csvFor(s), false).expect(200)).body;
    expect(body.rows[0].error).toEqual({ code: 'no_account', message: 'No account with this email or roll number. Ask the student to sign up first, or tick "Create accounts".' });
  });

  it('preview marks new accounts and creates nothing', async () => {
    const { warden } = await wardenWithRoom();
    const s = newStudent();
    const body: BulkResult = (await send('/preview', warden.token, csvFor(s), true).expect(200)).body;
    expect(body.rows[0]).toMatchObject({ outcome: 'allocated', newAccount: true, roomNumber: '101' });
    expect(body.counts.newAccounts).toBe(1);
    expect(await prisma.user.findUnique({ where: { email: s.email } })).toBeNull();
  });

  it('upload creates a pending account with its profile, allocates it and sends an invite', async () => {
    const { hostel, warden } = await wardenWithRoom();
    const s = newStudent();
    const body: BulkResult = (await send('', warden.token, csvFor(s), true).expect(201)).body;
    expect(body.rows[0]).toMatchObject({ outcome: 'allocated', newAccount: true });
    expect(body.batch).toMatchObject({ newAccounts: 1, allocated: 1 });

    const user = await prisma.user.findUniqueOrThrow({ where: { email: s.email }, include: { studentProfile: true } });
    expect(user).toMatchObject({ role: 'student', status: 'pending_verification', gender: 'male', name: 'Neha Sharma' });
    expect(user.studentProfile).toMatchObject({ rollNo: s.roll, year: 2, stream: 'B.Tech CSE', batch: '2024-2028', antiRaggingAck: false });
    expect(await prisma.allocation.count({ where: { studentId: user.id, hostelId: hostel.id, status: 'active' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'user.bulk_create', entityId: user.id } })).toBe(1);

    const invite = outboxOf(app).find((m) => m.to === s.email && m.event === 'account.invited');
    expect(invite?.subject).toBe('Your BMU Hostels account is ready');
    expect(invite?.text).toContain('/forgot-password');
    expect(invite?.text).toContain(`${hostel.name}, room 101`);
  });

  it('lists exactly what a new account is missing', async () => {
    const { warden } = await wardenWithRoom();
    const s = newStudent();
    const body: BulkResult = (await send('/preview', warden.token, csvFor(s, 'robot,9,Basket Weaving,2024'), true).expect(200)).body;
    expect(body.rows[0].error).toEqual({
      code: 'invalid_new_account',
      message: 'To create the account, the file needs gender (male or female), batch like 2024-2028, year (1–5, within the batch), stream (a programme name such as B.Tech CSE).',
    });
  });

  it('the invited student sets a password, signs in and finishes onboarding', async () => {
    const { warden } = await wardenWithRoom();
    const s = newStudent();
    await send('', warden.token, csvFor(s), true).expect(201);

    await http().post('/api/auth/password/forgot').send({ email: s.email }).expect(200);
    const code = [...outboxOf(app)].reverse().find((m) => m.to === s.email && m.event === 'otp.reset')!.data.code!;
    await http().post('/api/auth/password/reset').send({ email: s.email, code, password: 'MyOwnPass1' }).expect(200);

    const session = await login(app, { email: s.email, password: 'MyOwnPass1' });
    await http().post('/api/registration/consent').set(auth(session.token)).send({ accepted: true }).expect(200);
    const me = await prisma.user.findUniqueOrThrow({ where: { email: s.email } });
    expect(me.status).toBe('active');
  });
});
