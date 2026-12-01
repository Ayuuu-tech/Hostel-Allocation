import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, lastCode, outboxOf, register, SEED, verifyOtp } from './helpers';

describe('login with password + emailed code (integration)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp({ LOGIN_OTP_REQUIRED: 'true' });
  });
  afterAll(() => app.close());

  it('a correct password gets a login code, not a session', async () => {
    const res = await http().post('/api/auth/login').send(SEED.student).expect(200);
    expect(res.body).toMatchObject({ otpRequired: true, challenge: { purpose: 'login', sentTo: 'aa•••@bmu.edu.in' } });
    expect(res.body.accessToken).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(outboxOf(app).at(-1)).toMatchObject({ event: 'otp.login', to: SEED.student.email, subject: 'Your BMU Hostels sign-in code' });
  });

  it('password + code signs in with a session cookie', async () => {
    const started = await http().post('/api/auth/login').send(SEED.warden).expect(200);
    const res = await verifyOtp(app, SEED.warden.email, started.body.challenge.challengeId);
    expect(res.body.user).toMatchObject({ email: SEED.warden.email, role: 'warden' });
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(([] as string[]).concat(res.headers['set-cookie']).some((c) => c.startsWith('haas_rt='))).toBe(true);
  });

  it('a wrong password sends no code', async () => {
    const before = outboxOf(app).length;
    await http().post('/api/auth/login').send({ ...SEED.admin, password: 'Wrong1234' }).expect(401);
    expect(outboxOf(app).length).toBe(before);
  });

  it('a wrong code gives no session', async () => {
    const started = await http().post('/api/auth/login').send(SEED.admin).expect(200);
    const code = lastCode(app, SEED.admin.email);
    const res = await http()
      .post('/api/auth/otp/verify')
      .send({ challengeId: started.body.challenge.challengeId, code: code === '999999' ? '888888' : '999999' })
      .expect(400);
    expect(res.body.accessToken).toBeUndefined();
  });

  it('a login code from one account cannot be used with another challenge', async () => {
    const a = await http().post('/api/auth/login').send(SEED.student).expect(200);
    const codeA = lastCode(app, SEED.student.email);
    const b = await http().post('/api/auth/login').send(SEED.warden).expect(200);
    const codeB = lastCode(app, SEED.warden.email);
    if (codeA !== codeB) await http().post('/api/auth/otp/verify').send({ challengeId: b.body.challenge.challengeId, code: codeA }).expect(400);
    await http().post('/api/auth/otp/verify').send({ challengeId: a.body.challenge.challengeId, code: codeA }).expect(200);
  });

  it('refuses the session if the account was suspended while the code was in the inbox', async () => {
    const s = await register(app);
    const started = await http().post('/api/auth/login').send({ email: s.email, password: 'Str0ngPass!' }).expect(200);
    const prisma = app.get(require('../src/prisma/prisma.service').PrismaService);
    await prisma.user.update({ where: { id: s.id }, data: { status: 'suspended' } });
    const res = await http()
      .post('/api/auth/otp/verify')
      .send({ challengeId: started.body.challenge.challengeId, code: lastCode(app, s.email) })
      .expect(403);
    expect(res.body.message).toBe('Your account is suspended. Contact the hostel office.');
  });

  it('session refresh does not ask for a code again', async () => {
    const started = await http().post('/api/auth/login').send(SEED.student).expect(200);
    const res = await verifyOtp(app, SEED.student.email, started.body.challenge.challengeId);
    const cookie = ([] as string[]).concat(res.headers['set-cookie']).find((c) => c.startsWith('haas_rt='))!.split(';')[0];
    const refreshed = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));
  });

  describe('with LOGIN_OTP_REQUIRED=false', () => {
    let plain: INestApplication;
    beforeAll(async () => {
      plain = await createApp({ LOGIN_OTP_REQUIRED: 'false' });
    });
    afterAll(() => plain.close());

    it('signs in with the password alone', async () => {
      const res = await request(plain.getHttpServer()).post('/api/auth/login').send(SEED.student).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
    });
  });
});
