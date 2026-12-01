import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, lastCode, login, outboxOf, PASSWORD, prismaOf, register, SEED } from './helpers';

const LOCKED = 'Your account is locked after 5 wrong passwords. Contact the hostel office to unlock it.';

describe('account lockout after 5 wrong passwords (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  const http = () => request(app.getHttpServer());
  const attempt = (email: string, password = 'Wrong1234') => http().post('/api/auth/login').send({ email, password });

  beforeAll(async () => {
    app = await createApp({ LOGIN_LOCK_THRESHOLD: '5', ADMIN_ALERT_EMAIL: 'office@bmu.edu.in' });
    prisma = prismaOf(app);
    adminToken = (await login(app, SEED.admin)).token;
  });
  afterAll(() => app.close());

  const unlock = (id: string, token = adminToken) => http().post(`/api/users/${id}/unlock`).set('Authorization', `Bearer ${token}`);

  it('4 wrong passwords then the right one signs in and resets the count', async () => {
    const { email, id } = await register(app);
    const messages: string[] = [];
    for (let i = 0; i < 4; i++) messages.push((await attempt(email).expect(401)).body.message);
    expect(messages).toEqual([
      'Invalid email or password',
      'Invalid email or password',
      'Invalid email or password. 2 attempts left before your account is locked.',
      'Invalid email or password. 1 attempt left before your account is locked.',
    ]);
    await login(app, { email, password: PASSWORD });
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).failedLoginCount).toBe(0);
  });

  it('the 5th wrong password locks the account; even the right password is refused', async () => {
    const { email, id } = await register(app);
    for (let i = 0; i < 4; i++) await attempt(email).expect(401);
    const res = await attempt(email).expect(423);
    expect(res.body).toMatchObject({ code: 'ACCOUNT_LOCKED', message: LOCKED });
    await attempt(email, PASSWORD).expect(423);

    const user = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(user.lockedAt).toBeInstanceOf(Date);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: id, action: 'user.lock' } });
    expect(audit?.afterState).toMatchObject({ failedLoginCount: 5, ip: expect.any(String) });
  });

  it('emails the student and the office when an account locks', async () => {
    const { email } = await register(app);
    for (let i = 0; i < 5; i++) await attempt(email);
    expect(outboxOf(app).some((m) => m.to === email && m.event === 'account.locked')).toBe(true);
    const alert = outboxOf(app).find((m) => m.to === 'office@bmu.edu.in' && m.data.studentEmail === email);
    expect(alert).toMatchObject({ event: 'account.locked.admin', subject: `Account locked: ${email}` });
  });

  it('locking signs the user out at once (access token and refresh cookie)', async () => {
    const { email, token, cookie } = await register(app);
    for (let i = 0; i < 5; i++) await attempt(email);
    const me = await http().get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(423);
    expect(me.body.code).toBe('ACCOUNT_LOCKED');
    await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('10 parallel wrong passwords lock exactly once', async () => {
    const { email, id } = await register(app);
    const results = await Promise.all(Array.from({ length: 10 }, () => attempt(email)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(4);
    expect(results.filter((r) => r.status === 423)).toHaveLength(6);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: 'user.lock' } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).failedLoginCount).toBe(5);
  });

  it('a code already in the inbox is useless once the account locks', async () => {
    const { email } = await register(app);
    const started = await attempt(email, PASSWORD).expect(200);
    const code = lastCode(app, email);
    for (let i = 0; i < 5; i++) await attempt(email);
    const res = await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code }).expect(423);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });

  describe('admin unlock', () => {
    it('reopens the account, audits it and emails the student', async () => {
      const { email, id } = await register(app);
      for (let i = 0; i < 5; i++) await attempt(email);

      const listed = await http().get('/api/users?locked=true&pageSize=100').set('Authorization', `Bearer ${adminToken}`).expect(200);
      expect(listed.body.items.map((u: { id: string }) => u.id)).toContain(id);

      const res = await unlock(id).expect(200);
      expect(res.body).toMatchObject({ id, lockedAt: null, failedLoginCount: 0 });
      await login(app, { email, password: PASSWORD });
      expect(await prisma.auditLog.count({ where: { entityId: id, action: 'user.unlock' } })).toBe(1);
      expect(outboxOf(app).some((m) => m.to === email && m.event === 'account.unlocked')).toBe(true);
    });

    it('answers 409 for an account that is not locked', async () => {
      const { id } = await register(app);
      const res = await unlock(id).expect(409);
      expect(res.body.message).toBe('This account is not locked');
    });

    it('wardens and students cannot unlock', async () => {
      const { email, id } = await register(app);
      for (let i = 0; i < 5; i++) await attempt(email);
      const warden = await login(app, SEED.warden);
      await unlock(id, warden.token).expect(403);
      const student = await register(app);
      await unlock(id, student.token).expect(403);
    });
  });

  describe('password reset on a locked account', () => {
    it('changes the password but keeps the lock', async () => {
      const { email } = await register(app);
      for (let i = 0; i < 5; i++) await attempt(email);
      await http().post('/api/auth/password/forgot').send({ email }).expect(200);
      const res = await http()
        .post('/api/auth/password/reset')
        .send({ email, code: lastCode(app, email), password: 'N3wPassword!' })
        .expect(200);
      expect(res.body).toEqual({
        message: 'Password changed. Your account is locked, so ask the hostel office to unlock it before signing in.',
        locked: true,
      });
      await attempt(email, 'N3wPassword!').expect(423);
    });
  });
});
