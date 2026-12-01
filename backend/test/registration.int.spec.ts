import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { academic, activeStudent, createApp, login, prismaOf, register, SEED, uniqueRollNo } from './helpers';

describe('student registration steps 2–3 (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  it('walks a new student through academic → consent and activates the account', async () => {
    const s = await register(app);
    expect((await http().get('/api/registration').set(as(s.token)).expect(200)).body).toEqual({ step: 'academic', profile: null });

    const rollNo = uniqueRollNo();
    const details = academic({ gender: 'female', rollNo: ` ${rollNo.toLowerCase()} `, stream: 'BBA', category: 'OBC' });
    const saved = await http().put('/api/registration/academic').set(as(s.token)).send(details).expect(200);
    expect(saved.body.step).toBe('consent');
    expect(saved.body.profile).toMatchObject({ gender: 'female', rollNo, stream: 'BBA', antiRaggingAck: false });

    // still pending: active-only routes stay closed
    await http().get('/api/hostels').set(as(s.token)).expect(403);

    const done = await http().post('/api/registration/consent').set(as(s.token)).send({ accepted: true }).expect(200);
    expect(done.body.user).toMatchObject({ status: 'active', gender: 'female' });
    expect(done.body.registration.step).toBe('complete');
    expect(done.body.registration.profile.antiRaggingAckAt).toEqual(expect.any(String));

    await http().get('/api/hostels').set(as(s.token)).expect(200);

    const actions = (await prisma.auditLog.findMany({ where: { entityId: s.id }, orderBy: { createdAt: 'asc' } })).map(
      (l) => l.action,
    );
    expect(actions).toEqual(['user.register', 'user.email_verified', 'registration.academic', 'registration.consent', 'user.status_change']);
  });

  it('allows editing academic details (including gender) before consent', async () => {
    const s = await register(app);
    await http().put('/api/registration/academic').set(as(s.token)).send(academic({ gender: 'male' })).expect(200);
    const res = await http().put('/api/registration/academic').set(as(s.token)).send(academic({ gender: 'female' })).expect(200);
    expect(res.body.profile.gender).toBe('female');
  });

  it('locks academic details and gender once registration is complete', async () => {
    const s = await activeStudent(app, { gender: 'male' });
    await http().put('/api/registration/academic').set(as(s.token)).send(academic({ gender: 'female' })).expect(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: s.id } })).gender).toBe('male');
    await http().post('/api/registration/consent').set(as(s.token)).send({ accepted: true }).expect(409);
  });

  it('requires academic details before consent', async () => {
    const s = await register(app);
    await http().post('/api/registration/consent').set(as(s.token)).send({ accepted: true }).expect(400);
  });

  it.each([{ accepted: false }, {}, { accepted: 'yes' }])('rejects consent body %j', async (body) => {
    const s = await register(app);
    await http().put('/api/registration/academic').set(as(s.token)).send(academic()).expect(200);
    await http().post('/api/registration/consent').set(as(s.token)).send(body).expect(400);
  });

  it.each([
    ['unknown gender', { gender: 'other' }],
    ['bad roll number', { rollNo: 'ab' }],
    ['bad batch format', { batch: '24-28' }],
    ['batch ends before it starts', { batch: '2028-2024' }],
    ['year out of range', { year: 0 }],
    ['year beyond batch length', { batch: '2024-2026', year: 3 }],
    ['unknown stream', { stream: 'Astrology' }],
    ['unknown category', { category: 'VIP' }],
    ['extra field', { status: 'active' }],
  ])('rejects academic details: %s', async (_, override) => {
    const s = await register(app);
    await http().put('/api/registration/academic').set(as(s.token)).send(academic(override)).expect(400);
  });

  it('rejects a roll number that is already registered (409)', async () => {
    const a = await register(app);
    const b = await register(app);
    const details = academic();
    await http().put('/api/registration/academic').set(as(a.token)).send(details).expect(200);
    await http().put('/api/registration/academic').set(as(b.token)).send(details).expect(409);
  });

  it('is student-only: wardens and admins get 403', async () => {
    for (const creds of [SEED.warden, SEED.admin]) {
      const { token } = await login(app, creds);
      await http().get('/api/registration').set(as(token)).expect(403);
      await http().put('/api/registration/academic').set(as(token)).send(academic()).expect(403);
    }
  });
});
