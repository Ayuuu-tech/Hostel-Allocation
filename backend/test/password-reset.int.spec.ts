import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, lastCode, login, outboxOf, PASSWORD, prismaOf, register, uniqueEmail } from './helpers';

const ANSWER = "If an account exists for this email, we've sent a code.";
const NEW_PASSWORD = 'N3wPassword!';

describe('forgot password (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const forgot = (email: string) => http().post('/api/auth/password/forgot').send({ email });
  const reset = (email: string, code: string, password = NEW_PASSWORD) => http().post('/api/auth/password/reset').send({ email, code, password });
  const sentTo = (email: string) => outboxOf(app).filter((m) => m.to === email);

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  it('emails a reset code to a registered address', async () => {
    const { email } = await register(app);
    const res = await forgot(email).expect(200);
    expect(res.body.message).toBe(ANSWER);
    expect(sentTo(email).at(-1)).toMatchObject({ event: 'otp.reset', subject: 'Reset your BMU Hostels password' });
  });

  it('gives the same answer for an unknown email and sends nothing', async () => {
    const email = uniqueEmail();
    const res = await forgot(email).expect(200);
    expect(res.body.message).toBe(ANSWER);
    expect(Object.keys(res.body).sort()).toEqual(['message', 'resendAvailableAt']);
    expect(sentTo(email)).toHaveLength(0);
  });

  it('ignores a second request within 60 s (no second email)', async () => {
    const { email } = await register(app);
    const first = await forgot(email).expect(200);
    const second = await forgot(email).expect(200);
    expect(sentTo(email).filter((m) => m.event === 'otp.reset')).toHaveLength(1);
    expect(second.body.resendAvailableAt).toBe(first.body.resendAvailableAt);
  });

  it('resets the password, signs out every session, audits and emails a notice', async () => {
    const { email, id } = await register(app);
    const session = await login(app, { email, password: PASSWORD });
    await forgot(email).expect(200);

    const res = await reset(email, lastCode(app, email)).expect(200);
    expect(res.body).toEqual({ message: 'Password changed. Sign in with your new password.', locked: false });

    await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(401);
    await login(app, { email, password: NEW_PASSWORD });
    await http().post('/api/auth/refresh').set('Cookie', session.cookie).expect(401);
    expect(sentTo(email).some((m) => m.event === 'password.changed')).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: 'user.password_reset' } })).toBe(1);
  });

  it('a wrong code changes nothing', async () => {
    const { email } = await register(app);
    await forgot(email).expect(200);
    const code = lastCode(app, email);
    const res = await reset(email, code === '000000' ? '111111' : '000000').expect(400);
    expect(res.body).toMatchObject({ code: 'OTP_WRONG', message: 'Incorrect code. 4 tries left.' });
    await login(app, { email, password: PASSWORD });
  });

  it('a reset code works only once', async () => {
    const { email } = await register(app);
    await forgot(email).expect(200);
    const code = lastCode(app, email);
    await reset(email, code).expect(200);
    const res = await reset(email, code, 'An0therPass').expect(400);
    expect(res.body.code).toBe('OTP_INVALID');
  });

  it('applies the sign-up password rules', async () => {
    const { email } = await register(app);
    await forgot(email).expect(200);
    const res = await reset(email, lastCode(app, email), 'weakpass').expect(400);
    expect(res.body.message.join(' ')).toMatch(/^password must contain/);
  });

  it('an unknown email cannot reset anything', async () => {
    const res = await reset(uniqueEmail(), '123456').expect(400);
    expect(res.body.code).toBe('OTP_INVALID');
  });

  it('sends nothing to an account that never verified its email', async () => {
    const email = uniqueEmail();
    await http().post('/api/auth/register').send({ name: 'Never Verified', email, password: PASSWORD }).expect(201);
    await forgot(email).expect(200);
    expect(sentTo(email).filter((m) => m.event === 'otp.reset')).toHaveLength(0);
  });
});
