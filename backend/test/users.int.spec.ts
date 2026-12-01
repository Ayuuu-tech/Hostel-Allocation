import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createApp, login, prismaOf, register, SEED } from './helpers';

describe('RBAC + account status lifecycle (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: { id: string; token: string };
  const http = () => request(app.getHttpServer());
  const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${admin.token}`);
  const setStatus = (id: string, status: string, token = admin.token) =>
    http().patch(`/api/users/${id}/status`).set('Authorization', `Bearer ${token}`).send({ status, reason: 'test' });

  beforeAll(async () => {
    app = await createApp();
    prisma = prismaOf(app);
    admin = await login(app, SEED.admin);
  });
  afterAll(() => app.close());

  describe('role guards on /api/users (admin only)', () => {
    it('403 for a student and a warden, 200 for an admin', async () => {
      const student = await login(app, SEED.student);
      const warden = await login(app, SEED.warden);
      await http().get('/api/users').set('Authorization', `Bearer ${student.token}`).expect(403);
      await http().get('/api/users').set('Authorization', `Bearer ${warden.token}`).expect(403);
      const res = await asAdmin(http().get('/api/users?role=warden')).expect(200);
      expect(res.body.items.length).toBeGreaterThan(0);
      expect(res.body.items.every((u: { role: string }) => u.role === 'warden')).toBe(true);
      expect(res.body.items[0].passwordHash).toBeUndefined();
    });

    it('401 without a token', async () => {
      await http().get('/api/users').expect(401);
    });

    it('403 for a pending student on routes that need an active account', async () => {
      const pending = await register(app);
      await http().get('/api/users').set('Authorization', `Bearer ${pending.token}`).expect(403);
    });

    it('validates query and path params', async () => {
      await asAdmin(http().get('/api/users?role=superuser')).expect(400);
      await asAdmin(http().get('/api/users?pageSize=1000')).expect(400);
      await asAdmin(http().get('/api/users/not-a-uuid')).expect(400);
    });
  });

  describe('status changes', () => {
    it('walks a student through pending → active → suspended → active, auditing each step', async () => {
      const s = await register(app);
      for (const status of ['active', 'suspended', 'active']) {
        const res = await setStatus(s.id, status).expect(200);
        expect(res.body.status).toBe(status);
      }
      const logs = await prisma.auditLog.findMany({
        where: { entityId: s.id, action: 'user.status_change' },
        orderBy: { createdAt: 'asc' },
      });
      expect(logs.map((l) => [(l.beforeState as any).status, (l.afterState as any).status])).toEqual([
        ['pending_verification', 'active'],
        ['active', 'suspended'],
        ['suspended', 'active'],
      ]);
      expect(logs.every((l) => l.actorId === admin.id)).toBe(true);
    });

    it('rejects transitions the lifecycle does not allow', async () => {
      const s = await register(app);
      await setStatus(s.id, 'suspended').expect(400); // pending → suspended is not allowed
      await setStatus(s.id, 'nonsense').expect(400);
    });

    it('suspension takes effect immediately: access token blocked, refresh tokens revoked', async () => {
      const s = await register(app);
      await setStatus(s.id, 'active').expect(200);
      const session = await login(app, { email: s.email, password: 'Str0ngPass!' });
      await http().get('/api/auth/me').set('Authorization', `Bearer ${session.token}`).expect(200);

      await setStatus(s.id, 'suspended').expect(200);
      await http().get('/api/auth/me').set('Authorization', `Bearer ${session.token}`).expect(403);
      await http().post('/api/auth/refresh').set('Cookie', session.cookie).expect(401);
    });

    it('stops an admin changing their own status', async () => {
      await setStatus(admin.id, 'deactivated').expect(403);
    });

    it('404 for an unknown user', async () => {
      await setStatus('00000000-0000-0000-0000-000000000000', 'active').expect(404);
    });

    it('non-admins cannot change status', async () => {
      const s = await register(app);
      const warden = await login(app, SEED.warden);
      await setStatus(s.id, 'active', warden.token).expect(403);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('pending_verification');
    });
  });
});
