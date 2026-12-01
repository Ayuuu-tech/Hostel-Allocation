import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, login, SEED, uniqueEmail } from './helpers';

describe('auth rate limiting (integration)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const badLogin = (email: string) => http().post('/api/auth/login').send({ email, password: 'Wrong1234' });

  beforeAll(async () => {
    app = await createApp({ AUTH_RATE_LIMIT: '3', AUTH_IP_RATE_LIMIT: '12', AUTH_RATE_TTL_SECONDS: '60' });
  });
  afterAll(() => app.close());

  it('blocks repeated guesses against one account with 429', async () => {
    for (let i = 0; i < 3; i++) expect((await badLogin(SEED.student.email)).status).toBe(401);
    expect((await badLogin(SEED.student.email)).status).toBe(429);
    expect((await badLogin(SEED.student.email.toUpperCase())).status).toBe(429); // same account, different casing
  });

  it('does not block other accounts from the same IP (shared campus network)', async () => {
    const res = await http().post('/api/auth/login').send(SEED.warden).expect(200);
    expect(res.body.otpRequired ?? res.body.accessToken).toBeTruthy(); // password accepted
  });

  it('does not limit session refresh by the per-account rule (every page load refreshes)', async () => {
    let { cookie } = await login(app, SEED.admin);
    for (let i = 0; i < 5; i++) {
      const res = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
      cookie = ([] as string[]).concat(res.headers['set-cookie']).find((c) => c.startsWith('haas_rt='))!.split(';')[0];
    }
  });

  it('still caps total auth traffic per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await badLogin(uniqueEmail())).status); // each a different account
    expect(statuses).toContain(429);
  });

  it('does not throttle non-auth routes', async () => {
    for (let i = 0; i < 20; i++) await http().get('/api/health').expect(200);
  });
});
