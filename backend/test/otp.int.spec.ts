import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { OtpService } from '../src/auth/otp.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, lastCode, outboxOf, prismaOf, uniqueEmail } from './helpers';

describe('OTP engine (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    otp = app.get(require('../src/auth/otp.service').OtpService);
  });
  afterAll(() => app.close());

  const newUser = async () => {
    const email = uniqueEmail();
    const u = await prisma.user.create({ data: { email, name: 'Otp Tester', passwordHash: 'x', role: 'student' } });
    return { id: u.id, email, name: u.name };
  };
  const errorOf = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { getResponse: () => { code: string; message: string } }) => e.getResponse(),
    );

  it('emails a 6-digit code and stores only a hash of it', async () => {
    const user = await newUser();
    const view = await otp.start(user, 'signup');
    const code = lastCode(app, user.email);

    expect(code).toMatch(/^\d{6}$/);
    expect(outboxOf(app).at(-1)).toMatchObject({ event: 'otp.signup', to: user.email });
    expect(view.sentTo).toBe(`${user.email.slice(0, 2)}•••@${user.email.split('@')[1]}`);
    const row = await prisma.otpChallenge.findUniqueOrThrow({ where: { id: view.challengeId } });
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts the right code exactly once', async () => {
    const user = await newUser();
    const { challengeId } = await otp.start(user, 'login');
    const code = lastCode(app, user.email);
    await expect(otp.verify(challengeId, code, ['login'])).resolves.toMatchObject({ userId: user.id });
    expect(await errorOf(otp.verify(challengeId, code, ['login']))).toMatchObject({ code: 'OTP_INVALID' });
  });

  it('counts down wrong codes and kills the challenge after 5', async () => {
    const user = await newUser();
    const { challengeId } = await otp.start(user, 'login');
    const code = lastCode(app, user.email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (const left of [4, 3, 2, 1]) {
      expect(await errorOf(otp.verify(challengeId, wrong, ['login']))).toEqual({
        statusCode: 400,
        code: 'OTP_WRONG',
        message: `Incorrect code. ${left} ${left === 1 ? 'try' : 'tries'} left.`,
      });
    }
    expect(await errorOf(otp.verify(challengeId, wrong, ['login']))).toMatchObject({ code: 'OTP_TOO_MANY' });
    // Even the right code is refused now.
    expect(await errorOf(otp.verify(challengeId, code, ['login']))).toMatchObject({ code: 'OTP_TOO_MANY' });
  });

  it('counts parallel wrong guesses correctly (row lock)', async () => {
    const user = await newUser();
    const { challengeId } = await otp.start(user, 'login');
    const code = lastCode(app, user.email);
    const wrong = code === '000000' ? '111111' : '000000';
    await Promise.allSettled(Array.from({ length: 10 }, () => otp.verify(challengeId, wrong, ['login'])));
    const row = await prisma.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } });
    expect(row.attempts).toBe(5);
    expect(await errorOf(otp.verify(challengeId, code, ['login']))).toMatchObject({ code: 'OTP_TOO_MANY' });
  });

  it('refuses an expired code', async () => {
    const user = await newUser();
    const { challengeId } = await otp.start(user, 'signup');
    await prisma.otpChallenge.update({ where: { id: challengeId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await errorOf(otp.verify(challengeId, lastCode(app, user.email), ['signup']))).toMatchObject({
      code: 'OTP_EXPIRED',
      message: 'This code has expired. Tap Resend to get a new one.',
    });
  });

  it('refuses a code used for the wrong purpose', async () => {
    const user = await newUser();
    const { challengeId } = await otp.start(user, 'reset');
    expect(await errorOf(otp.verify(challengeId, lastCode(app, user.email), ['signup', 'login']))).toMatchObject({ code: 'OTP_INVALID' });
  });

  it('starting a new challenge cancels the older one', async () => {
    const user = await newUser();
    const first = await otp.start(user, 'login');
    const firstCode = lastCode(app, user.email);
    await otp.start(user, 'login');
    expect(await errorOf(otp.verify(first.challengeId, firstCode, ['login']))).toMatchObject({ code: 'OTP_INVALID' });
  });

  it("clears a user's day-old challenges when a new one starts", async () => {
    const user = await newUser();
    const old = await otp.start(user, 'login');
    await prisma.otpChallenge.update({ where: { id: old.challengeId }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    await otp.start(user, 'signup');
    expect(await prisma.otpChallenge.findUnique({ where: { id: old.challengeId } })).toBeNull();
  });

  describe('POST /api/auth/otp/resend', () => {
    it('waits 60 s between sends', async () => {
      const user = await newUser();
      const { challengeId } = await otp.start(user, 'signup');
      const res = await http().post('/api/auth/otp/resend').send({ challengeId }).expect(429);
      expect(res.body.code).toBe('OTP_RESEND_WAIT');
      expect(res.body.message).toMatch(/^You can ask for a new code in \d+ s\.$/);
    });

    it('sends a new code, kills the old one and restarts the timer', async () => {
      const user = await newUser();
      const { challengeId } = await otp.start(user, 'signup');
      const oldCode = lastCode(app, user.email);
      await prisma.otpChallenge.update({ where: { id: challengeId }, data: { lastSentAt: new Date(Date.now() - 61_000), attempts: 3 } });

      const res = await http().post('/api/auth/otp/resend').send({ challengeId }).expect(200);
      expect(res.body).toMatchObject({ challengeId, purpose: 'signup' });
      expect(Date.parse(res.body.expiresAt)).toBeGreaterThan(Date.now() + 9 * 60_000);
      const newCode = lastCode(app, user.email);
      const row = await prisma.otpChallenge.findUniqueOrThrow({ where: { id: challengeId } });
      expect(row).toMatchObject({ sendCount: 2, attempts: 0 });

      if (newCode !== oldCode) expect(await errorOf(otp.verify(challengeId, oldCode, ['signup']))).toMatchObject({ code: 'OTP_WRONG' });
      await expect(otp.verify(challengeId, newCode, ['signup'])).resolves.toBeTruthy();
    });

    it('stops after 5 sends', async () => {
      const user = await newUser();
      const { challengeId } = await otp.start(user, 'signup');
      await prisma.otpChallenge.update({ where: { id: challengeId }, data: { lastSentAt: new Date(Date.now() - 61_000), sendCount: 5 } });
      const res = await http().post('/api/auth/otp/resend').send({ challengeId }).expect(429);
      expect(res.body).toMatchObject({ code: 'OTP_RESEND_LIMIT', message: "You've asked for too many codes. Start again." });
    });

    it('rejects unknown or malformed challenge ids', async () => {
      await http().post('/api/auth/otp/resend').send({ challengeId: 'not-a-uuid' }).expect(400);
      const res = await http().post('/api/auth/otp/resend').send({ challengeId: '00000000-0000-4000-8000-000000000000' }).expect(400);
      expect(res.body.code).toBe('OTP_INVALID');
    });
  });
});
