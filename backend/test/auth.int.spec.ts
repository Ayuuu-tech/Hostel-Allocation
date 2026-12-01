import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, login, PASSWORD, prismaOf, refreshCookie, register, SEED, uniqueEmail, verifyOtp } from './helpers';

describe('auth (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  describe('register', () => {
    it('creates a pending student with an argon2 hash and audit entry, and emails a code instead of a session', async () => {
      const email = uniqueEmail();
      const res = await http()
        .post('/api/auth/register')
        .send({ name: 'Riya Singh', email: email.toUpperCase(), password: PASSWORD })
        .expect(201);

      expect(res.body).toMatchObject({ otpRequired: true, challenge: { purpose: 'signup' } });
      expect(res.body.accessToken).toBeUndefined();
      expect(res.headers['set-cookie']).toBeUndefined();

      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.emailVerifiedAt).toBeNull();
      const audit = await prisma.auditLog.findFirst({ where: { entityId: user.id, action: 'user.register' } });
      expect(audit?.afterState).toMatchObject({ email, role: 'student' });

      const done = await verifyOtp(app, email, res.body.challenge.challengeId);
      expect(done.body.user).toMatchObject({ email, role: 'student', status: 'pending_verification' });
      expect(done.body.user.passwordHash).toBeUndefined();
      expect(done.body.accessToken).toEqual(expect.any(String));
      const cookie = ([] as string[]).concat(done.headers['set-cookie']).find((c) => c.startsWith('haas_rt='))!;
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Path=\/api\/auth/);
      expect(cookie).toMatch(/SameSite=Lax/);
    });

    it('rejects a duplicate email with 409', async () => {
      const { email } = await register(app);
      await http().post('/api/auth/register').send({ name: 'Dup', email, password: PASSWORD }).expect(409);
    });

    it.each([
      ['short', 'Ab1'],
      ['no digit', 'Abcdefgh'],
      ['no uppercase', 'abcdefg1'],
      ['no lowercase', 'ABCDEFG1'],
    ])('rejects a weak password (%s) with 400', async (_, password) => {
      await http().post('/api/auth/register').send({ name: 'Weak', email: uniqueEmail(), password }).expect(400);
    });

    it('rejects attempts to self-assign role or status (privilege escalation)', async () => {
      const email = uniqueEmail();
      await http()
        .post('/api/auth/register')
        .send({ name: 'Sneaky', email, password: PASSWORD, role: 'admin', status: 'active' })
        .expect(400);
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });
  });

  describe('login', () => {
    it('signs in seeded users of every role (password, then the emailed code)', async () => {
      for (const creds of Object.values(SEED)) {
        const { token } = await login(app, creds);
        expect(token).toEqual(expect.any(String));
      }
    });

    it('returns the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await http().post('/api/auth/login').send({ ...SEED.student, password: 'Wrong1234' }).expect(401);
      const unknown = await http().post('/api/auth/login').send({ email: uniqueEmail(), password: PASSWORD }).expect(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('blocks suspended and deactivated accounts with 403 (only after a correct password)', async () => {
      for (const status of ['suspended', 'deactivated'] as const) {
        const { email } = await register(app);
        await prisma.user.update({ where: { email }, data: { status } });
        await http().post('/api/auth/login').send({ email, password: 'Wrong1234' }).expect(401);
        await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(403);
      }
    });
  });

  describe('access tokens', () => {
    it('GET /me requires a valid bearer token', async () => {
      await http().get('/api/auth/me').expect(401);
      await http().get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt').expect(401);
    });

    it('lets a pending student read /me', async () => {
      const { token, email } = await register(app);
      const res = await http().get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
      expect(res.body).toMatchObject({ email, status: 'pending_verification' });
    });

    it('rejects a token signed with a different secret', async () => {
      const jwt = require('@nestjs/jwt');
      const forged = new jwt.JwtService({ secret: 'x'.repeat(40) }).sign(
        { sub: (await register(app)).id },
        { issuer: 'haas' },
      );
      await http().get('/api/auth/me').set('Authorization', `Bearer ${forged}`).expect(401);
    });
  });

  describe('refresh token rotation', () => {
    it('rotates: the new cookie works and the old one is dead', async () => {
      const { cookie } = await register(app);
      const res = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
      const next = refreshCookie(res);
      expect(next).not.toBe(cookie);
      await http().post('/api/auth/refresh').set('Cookie', next).expect(200);
    });

    it('treats reuse of a rotated token as theft and revokes the whole family', async () => {
      const { cookie: first } = await register(app);
      const second = refreshCookie(await http().post('/api/auth/refresh').set('Cookie', first).expect(200));
      await http().post('/api/auth/refresh').set('Cookie', first).expect(401); // replayed
      await http().post('/api/auth/refresh').set('Cookie', second).expect(401); // family revoked
    });

    it('lets exactly one of several concurrent refreshes with the same token succeed', async () => {
      const { cookie } = await register(app);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => http().post('/api/auth/refresh').set('Cookie', cookie)),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });

    it('rejects a missing or unknown refresh token', async () => {
      await http().post('/api/auth/refresh').expect(401);
      await http().post('/api/auth/refresh').set('Cookie', 'haas_rt=bogus').expect(401);
    });

    it('logout revokes the session', async () => {
      const { cookie } = await login(app, SEED.student);
      await http().post('/api/auth/logout').set('Cookie', cookie).expect(204);
      await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    });
  });
});
