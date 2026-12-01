import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';

export const PASSWORD = 'Str0ngPass!';
export const SEED = {
  admin: { email: 'admin@bmu.edu.in', password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345' },
  warden: { email: 'warden.boys@bmu.edu.in', password: process.env.SEED_WARDEN_PASSWORD ?? 'Warden@12345' },
  student: { email: 'aarav.student@bmu.edu.in', password: process.env.SEED_STUDENT_PASSWORD ?? 'Student@12345' },
};

/** Boots the real AppModule. Env overrides apply because the module graph is loaded fresh. */
export async function createApp(env: Record<string, string> = {}): Promise<INestApplication> {
  Object.assign(process.env, env);
  jest.resetModules();
  // Everything Nest-related must come from the same fresh registry, or class identities differ.
  const { Test } = require('@nestjs/testing');
  const { AppModule } = require('../src/app.module');
  const { configureApp } = require('../src/app.setup');
  const moduleRef = await (Test as typeof import('@nestjs/testing').Test).createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

export const uniqueEmail = () => `t-${randomUUID().slice(0, 8)}@test.bmu.edu.in`;

export function refreshCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const c = cookies.find((x) => x.startsWith('haas_rt='));
  if (!c) throw new Error('no refresh cookie set');
  return c.split(';')[0];
}

/** Enters the newest emailed code for a challenge and returns the session response. */
export async function verifyOtp(app: INestApplication, email: string, challengeId: string) {
  return request(app.getHttpServer()).post('/api/auth/otp/verify').send({ challengeId, code: lastCode(app, email) }).expect(200);
}

/** Signs up and enters the emailed code, like a real student. */
export async function register(app: INestApplication, email = uniqueEmail()) {
  const started = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ name: 'Test Student', email, password: PASSWORD })
    .expect(201);
  const res = await verifyOtp(app, email, started.body.challenge.challengeId);
  return { email, id: res.body.user.id as string, token: res.body.accessToken as string, cookie: refreshCookie(res) };
}

/** Password, then the emailed code when the server asks for one. */
export async function login(app: INestApplication, creds: { email: string; password: string }) {
  let res = await request(app.getHttpServer()).post('/api/auth/login').send(creds).expect(200);
  if (res.body.otpRequired) res = await verifyOtp(app, creds.email, res.body.challenge.challengeId);
  return { id: res.body.user.id as string, token: res.body.accessToken as string, cookie: refreshCookie(res) };
}

/** The app's PrismaService, resolved from the same (fresh) module graph createApp loaded. */
export function prismaOf(app: INestApplication): import('../src/prisma/prisma.service').PrismaService {
  return app.get(require('../src/prisma/prisma.service').PrismaService);
}

export const uniqueRollNo = () => `T${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;

export const academic = (overrides: Record<string, unknown> = {}) => ({
  gender: 'male',
  rollNo: uniqueRollNo(),
  batch: '2024-2028',
  year: 2,
  stream: 'B.Tech CSE',
  ...overrides,
});

/** Registers a student and completes all three steps, so the account is active. */
export async function activeStudent(app: INestApplication, details: Record<string, unknown> = {}) {
  const s = await register(app);
  const auth = { Authorization: `Bearer ${s.token}` };
  await request(app.getHttpServer()).put('/api/registration/academic').set(auth).send(academic(details)).expect(200);
  await request(app.getHttpServer()).post('/api/registration/consent').set(auth).send({ accepted: true }).expect(200);
  return s;
}

/** Emails "sent" by the app under MAIL_DRIVER=log (see NotificationsService.outbox). */
export function outboxOf(app: INestApplication): import('../src/notifications/notifications.service').MailMessage[] {
  return app.get(require('../src/notifications/notifications.service').NotificationsService).outbox;
}

/** The newest code emailed to this address. */
export function lastCode(app: INestApplication, email: string): string {
  const msg = [...outboxOf(app)].reverse().find((m) => m.to === email && m.data.code);
  if (!msg) throw new Error(`no code emailed to ${email}`);
  return msg.data.code!;
}
