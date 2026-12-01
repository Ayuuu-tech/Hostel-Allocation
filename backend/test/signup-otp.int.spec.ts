import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, lastCode, outboxOf, PASSWORD, prismaOf, uniqueEmail, verifyOtp } from './helpers';

describe('sign-up with email OTP (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const signUp = (email: string, password = PASSWORD) => http().post('/api/auth/register').send({ name: 'Kabir Rao', email, password });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
  });
  afterAll(() => app.close());

  it('emails a sign-up code to the address', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(201);
    const mail = outboxOf(app).at(-1)!;
    expect(mail).toMatchObject({ event: 'otp.signup', to: email, subject: 'Verify your email for BMU Hostels' });
    expect(mail.html).toContain(lastCode(app, email));
  });

  it('verifying the code marks the email verified, audits it and starts onboarding', async () => {
    const email = uniqueEmail();
    const started = await signUp(email).expect(201);
    const res = await verifyOtp(app, email, started.body.challenge.challengeId);
    expect(res.body.user.status).toBe('pending_verification'); // academic details + consent still to do

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(await prisma.auditLog.count({ where: { entityId: user.id, action: 'user.email_verified' } })).toBe(1);
    await http().get('/api/registration').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
  });

  it('a wrong code gives no session', async () => {
    const email = uniqueEmail();
    const started = await signUp(email).expect(201);
    const code = lastCode(app, email);
    const res = await http()
      .post('/api/auth/otp/verify')
      .send({ challengeId: started.body.challenge.challengeId, code: code === '000000' ? '111111' : '000000' })
      .expect(400);
    expect(res.body).toMatchObject({ code: 'OTP_WRONG', message: 'Incorrect code. 4 tries left.' });
    expect(res.body.accessToken).toBeUndefined();
  });

  it('rejects codes that are not 6 digits', async () => {
    const started = await signUp(uniqueEmail()).expect(201);
    const res = await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code: '12ab' }).expect(400);
    expect(res.body.message).toEqual(['Enter the 6-digit code from the email']);
  });

  it('logging in before verifying sends a fresh sign-up code instead of a session', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(201);
    const res = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    expect(res.body).toMatchObject({ otpRequired: true, challenge: { purpose: 'signup' } });
    expect(res.body.accessToken).toBeUndefined();
    await verifyOtp(app, email, res.body.challenge.challengeId);
  });

  it('signing up again before verifying restarts it with the new password', async () => {
    const email = uniqueEmail();
    const first = await signUp(email, 'FirstPass1').expect(201);
    const second = await signUp(email, 'SecondPass2').expect(201);
    expect(second.body.challenge.challengeId).not.toBe(first.body.challenge.challengeId);
    await verifyOtp(app, email, second.body.challenge.challengeId);
    await http().post('/api/auth/login').send({ email, password: 'FirstPass1' }).expect(401);
    await http().post('/api/auth/login').send({ email, password: 'SecondPass2' }).expect(200);
  });

  it('a verified email cannot be signed up again', async () => {
    const email = uniqueEmail();
    const started = await signUp(email).expect(201);
    await verifyOtp(app, email, started.body.challenge.challengeId);
    const res = await signUp(email).expect(409);
    expect(res.body.message).toBe('An account with this email already exists');
  });

  it('a sign-up code cannot be reused for a second session', async () => {
    const email = uniqueEmail();
    const started = await signUp(email).expect(201);
    const challengeId = started.body.challenge.challengeId;
    const code = lastCode(app, email);
    await http().post('/api/auth/otp/verify').send({ challengeId, code }).expect(200);
    const res = await http().post('/api/auth/otp/verify').send({ challengeId, code }).expect(400);
    expect(res.body.code).toBe('OTP_INVALID');
  });
});
