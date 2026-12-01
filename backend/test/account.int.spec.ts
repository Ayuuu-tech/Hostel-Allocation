import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { matchTotp, totpCode, totpStep } from '../src/auth/totp';
import { activeStudent, createApp, lastCode, login, outboxOf, PASSWORD, prismaOf, refreshCookie, register, SEED } from './helpers';

describe('account, trusted devices, authenticator and settings (integration)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const cookieOf = (res: request.Response, name: string) =>
    ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`))?.split(';')[0];

  beforeAll(async () => {
    app = await createApp({ LOGIN_OTP_REQUIRED: 'true' });
  });
  afterAll(async () => {
    await prismaOf(app).appSetting.deleteMany();
    await app.close();
  });

  describe('trusted device', () => {
    it('a remembered browser is not asked for a code again; another browser is', async () => {
      const { email } = await register(app);
      const started = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
      expect(started.body.challenge).toMatchObject({ delivered: true, authenticator: false });
      const verified = await http()
        .post('/api/auth/otp/verify')
        .send({ challengeId: started.body.challenge.challengeId, code: lastCode(app, email), trustDevice: true })
        .expect(200);
      const trusted = cookieOf(verified, 'haas_td');
      expect(trusted).toBeDefined();

      const again = await http().post('/api/auth/login').set('Cookie', trusted!).send({ email, password: PASSWORD }).expect(200);
      expect(again.body.accessToken).toEqual(expect.any(String));
      expect(again.body.otpRequired).toBeUndefined();

      const other = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
      expect(other.body.otpRequired).toBe(true);
    });

    it("someone else's cookie, or a wrong password, gets nothing", async () => {
      const a = await register(app);
      const b = await register(app);
      const started = await http().post('/api/auth/login').send({ email: a.email, password: PASSWORD }).expect(200);
      const verified = await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code: lastCode(app, a.email), trustDevice: true }).expect(200);
      const trusted = cookieOf(verified, 'haas_td')!;
      const res = await http().post('/api/auth/login').set('Cookie', trusted).send({ email: b.email, password: PASSWORD }).expect(200);
      expect(res.body.otpRequired).toBe(true);
      await http().post('/api/auth/login').set('Cookie', trusted).send({ email: a.email, password: 'Wrong1234' }).expect(401);
    });

    it('no cookie without the tick-box; removing the device brings the code back', async () => {
      const { email } = await activeStudent(app);
      const started = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
      const plain = await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code: lastCode(app, email) }).expect(200);
      expect(cookieOf(plain, 'haas_td')).toBeUndefined();

      const s2 = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
      const v2 = await http().post('/api/auth/otp/verify').send({ challengeId: s2.body.challenge.challengeId, code: lastCode(app, email), trustDevice: true }).expect(200);
      const trusted = cookieOf(v2, 'haas_td')!;
      const account = await http().get('/api/account').set(auth(v2.body.accessToken)).expect(200);
      expect(account.body.trustedDevices).toHaveLength(1);
      await http().delete(`/api/account/devices/${account.body.trustedDevices[0].id}`).set(auth(v2.body.accessToken)).expect(200);
      const res = await http().post('/api/auth/login').set('Cookie', trusted).send({ email, password: PASSWORD }).expect(200);
      expect(res.body.otpRequired).toBe(true);
    });
  });

  describe('authenticator app', () => {
    async function withAuthenticator() {
      const s = await register(app);
      const setup = await http().post('/api/account/authenticator/setup').set(auth(s.token)).expect(403); // pending accounts can't yet
      expect(setup.body.message).toBeDefined();
      const active = await activeStudent(app);
      const res = await http().post('/api/account/authenticator/setup').set(auth(active.token)).expect(200);
      expect(res.body.otpauthUrl).toContain(`secret=${res.body.secret}`);
      return { ...active, secret: res.body.secret as string };
    }

    it('is off until a code from the app is confirmed; a wrong code is refused', async () => {
      const s = await withAuthenticator();
      await http().post('/api/account/authenticator/enable').set(auth(s.token)).send({ code: '000000' }).expect(400);
      let account = await http().get('/api/account').set(auth(s.token)).expect(200);
      expect(account.body.authenticatorEnabled).toBe(false);
      await http().post('/api/account/authenticator/enable').set(auth(s.token)).send({ code: totpCode(s.secret, totpStep()) }).expect(200);
      account = await http().get('/api/account').set(auth(s.token)).expect(200);
      expect(account.body.authenticatorEnabled).toBe(true);
      const stored = await prismaOf(app).user.findUniqueOrThrow({ where: { id: s.id } });
      expect(stored.totpSecret).not.toContain(s.secret);
    });

    it('signs in with the app code instead of the emailed one, once per code', async () => {
      const s = await withAuthenticator();
      // Enable with the previous step's code so the current one is still unused for login.
      await http().post('/api/account/authenticator/enable').set(auth(s.token)).send({ code: totpCode(s.secret, totpStep() - 1) }).expect(200);

      const started = await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
      expect(started.body.challenge.authenticator).toBe(true);
      const code = totpCode(s.secret, totpStep() + 1);
      const ok = await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code }).expect(200);
      expect(ok.body.user.email).toBe(s.email);

      // The same app code can't be replayed on a new challenge.
      const again = await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
      await http().post('/api/auth/otp/verify').send({ challengeId: again.body.challenge.challengeId, code }).expect(400);
      // The emailed code still works.
      await http().post('/api/auth/otp/verify').send({ challengeId: again.body.challenge.challengeId, code: lastCode(app, s.email) }).expect(200);
    });

    it('an app code does not finish a sign-up', async () => {
      expect(matchTotp('JBSWY3DPEHPK3PXP', 'abcdef')).toBeNull();
      const s = await withAuthenticator();
      await http().post('/api/account/authenticator/enable').set(auth(s.token)).send({ code: totpCode(s.secret, totpStep()) }).expect(200);
      await http().post('/api/account/authenticator/disable').set(auth(s.token)).send({ password: 'Wrong1234' }).expect(403);
      await http().post('/api/account/authenticator/disable').set(auth(s.token)).send({ password: PASSWORD }).expect(200);
      const started = await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
      expect(started.body.challenge.authenticator).toBe(false);
      await http().post('/api/auth/otp/verify').send({ challengeId: started.body.challenge.challengeId, code: totpCode(s.secret, totpStep() + 1) }).expect(400);
    });

    it('an admin can remove a lost authenticator', async () => {
      const s = await withAuthenticator();
      await http().post('/api/account/authenticator/enable').set(auth(s.token)).send({ code: totpCode(s.secret, totpStep()) }).expect(200);
      const admin = await login(app, SEED.admin);
      await http().post(`/api/users/${s.id}/reset-authenticator`).set(auth(s.token)).expect(403);
      await http().post(`/api/users/${s.id}/reset-authenticator`).set(auth(admin.token)).expect(200);
      await http().post(`/api/users/${s.id}/reset-authenticator`).set(auth(admin.token)).expect(409);
      expect((await prismaOf(app).user.findUniqueOrThrow({ where: { id: s.id } })).totpSecret).toBeNull();
    });
  });

  describe('profile, password and sessions', () => {
    it('shows and updates the profile', async () => {
      const s = await activeStudent(app);
      const res = await http().patch('/api/account').set(auth(s.token)).send({ name: 'New Name', phone: '+91 98765 43210', guardianName: 'Parent', guardianPhone: '9876543211' }).expect(200);
      expect(res.body).toMatchObject({ name: 'New Name', phone: '+91 98765 43210', student: { guardianName: 'Parent', guardianPhone: '9876543211' } });
      await http().patch('/api/account').set(auth(s.token)).send({ phone: 'abc' }).expect(400);
      await http().patch('/api/account').set(auth(s.token)).send({ role: 'admin' }).expect(400);
      const cleared = await http().patch('/api/account').set(auth(s.token)).send({ phone: '' }).expect(200);
      expect(cleared.body.phone).toBeNull();
      const warden = await login(app, SEED.warden);
      await http().patch('/api/account').set(auth(warden.token)).send({ guardianName: 'X' }).expect(400);
    });

    it('changing the password needs the current one and a strong new one', async () => {
      const s = await activeStudent(app);
      await http().post('/api/account/password').set(auth(s.token)).send({ currentPassword: 'Wrong1234', password: 'An0therPass!' }).expect(403);
      await http().post('/api/account/password').set(auth(s.token)).send({ currentPassword: PASSWORD, password: PASSWORD }).expect(400);
      await http().post('/api/account/password').set(auth(s.token)).send({ currentPassword: PASSWORD, password: 'weak' }).expect(400);
    });

    it('active account: password change keeps this session, ends the others', async () => {
      const s = await activeStudent(app);
      const second = await login(app, { email: s.email, password: PASSWORD });
      const before = outboxOf(app).length;
      await http().post('/api/account/password').set(auth(second.token)).send({ currentPassword: PASSWORD, password: 'An0therPass!' }).expect(200);
      expect(outboxOf(app).slice(before).some((m) => m.event === 'password.changed' && m.to === s.email)).toBe(true);
      await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', second.cookie).expect(200);
      await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(401);
      await login(app, { email: s.email, password: 'An0therPass!' });
    });

    it('lists sessions, marks the current one and can end the others', async () => {
      const s = await activeStudent(app);
      const b = await login(app, { email: s.email, password: PASSWORD });
      const c = await login(app, { email: s.email, password: PASSWORD });
      const account = await http().get('/api/account').set(auth(c.token)).set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0').expect(200);
      expect(account.body.sessions).toHaveLength(3);
      expect(account.body.sessions.filter((x: { current: boolean }) => x.current)).toHaveLength(1);
      const current = account.body.sessions.find((x: { current: boolean }) => x.current);
      await http().delete(`/api/account/sessions/${current.id}`).set(auth(c.token)).expect(400);
      const other = account.body.sessions.find((x: { current: boolean }) => !x.current);
      await http().delete(`/api/account/sessions/${other.id}`).set(auth(c.token)).expect(200);
      const left = await http().post('/api/account/sessions/revoke-others').set(auth(c.token)).expect(200);
      expect(left.body.sessions).toHaveLength(1);
      await http().post('/api/auth/refresh').set('Cookie', b.cookie).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', s.cookie).expect(401);
      const kept = await http().post('/api/auth/refresh').set('Cookie', c.cookie).expect(200);
      expect(refreshCookie(kept)).toBeDefined();
    });

    it("nobody can end another person's session", async () => {
      const a = await activeStudent(app);
      const b = await activeStudent(app);
      const sessions = (await http().get('/api/account').set(auth(a.token)).expect(200)).body.sessions;
      await http().delete(`/api/account/sessions/${sessions[0].id}`).set(auth(b.token)).expect(404);
      await http().get('/api/account').expect(401);
    });
  });

  describe('admin settings', () => {
    it('only admins can read or change settings', async () => {
      const s = await activeStudent(app);
      const warden = await login(app, SEED.warden);
      await http().get('/api/admin/settings').set(auth(s.token)).expect(403);
      await http().patch('/api/admin/settings').set(auth(warden.token)).send({ loginOtpRequired: false }).expect(403);
      await http().get('/api/admin/mail-log').set(auth(warden.token)).expect(403);
    });

    it('switching login codes off takes effect at once, and back on again', async () => {
      const admin = await login(app, SEED.admin);
      const s = await register(app);
      const off = await http().patch('/api/admin/settings').set(auth(admin.token)).send({ loginOtpRequired: false }).expect(200);
      expect(off.body.loginOtpRequired).toBe(false);
      const direct = await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
      expect(direct.body.accessToken).toEqual(expect.any(String));
      await http().patch('/api/admin/settings').set(auth(admin.token)).send({ loginOtpRequired: true }).expect(200);
      const coded = await http().post('/api/auth/login').send({ email: s.email, password: PASSWORD }).expect(200);
      expect(coded.body.otpRequired).toBe(true);
      const audit = await prismaOf(app).auditLog.findFirst({ where: { action: 'settings.update' }, orderBy: { createdAt: 'desc' } });
      expect(audit?.afterState).toMatchObject({ loginOtpRequired: true });
    });

    it('the site notice is public; the mail log never shows codes', async () => {
      const admin = await login(app, SEED.admin);
      await http().patch('/api/admin/settings').set(auth(admin.token)).send({ siteNotice: 'Room selection opens Monday 10 am' }).expect(200);
      expect((await http().get('/api/site-notice').expect(200)).body.siteNotice).toBe('Room selection opens Monday 10 am');
      await http().patch('/api/admin/settings').set(auth(admin.token)).send({ siteNotice: '' }).expect(200);
      const sent = await http().post('/api/admin/settings/test-email').set(auth(admin.token)).send({ to: 'office@bmu.edu.in' }).expect(200);
      expect(sent.body).toMatchObject({ ok: true, driver: 'log' });
      const log = await http().get('/api/admin/mail-log').set(auth(admin.token)).expect(200);
      expect(log.body.entries[0]).toMatchObject({ event: 'mail.test', to: 'office@bmu.edu.in', ok: true });
      expect(JSON.stringify(log.body)).not.toMatch(/"code"/);
    });

    it('an admin can verify an email by hand when the code never arrived', async () => {
      const admin = await login(app, SEED.admin);
      const email = `t-manual-${Date.now()}@test.bmu.edu.in`;
      await http().post('/api/auth/register').send({ name: 'No Mail', email, password: PASSWORD }).expect(201);
      const user = await prismaOf(app).user.findUniqueOrThrow({ where: { email } });
      await http().post(`/api/users/${user.id}/verify-email`).set(auth(admin.token)).expect(200);
      await http().post(`/api/users/${user.id}/verify-email`).set(auth(admin.token)).expect(409);
      await http().patch('/api/admin/settings').set(auth(admin.token)).send({ loginOtpRequired: false }).expect(200);
      const res = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
      expect(res.body.user.status).toBe('pending_verification');
      await http().patch('/api/admin/settings').set(auth(admin.token)).send({ loginOtpRequired: true }).expect(200);
    });
  });
});
