import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUTH_USER_SELECT } from '../auth/auth.types';
import { canTransition, STATUS_TRANSITIONS } from '../auth/status-policy';
import { TokensService } from '../auth/tokens.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ListUsersDto } from './dto/list-users.dto';
import { UpdateStatusDto } from './dto/update-status.dto';

const USER_SELECT = { ...AUTH_USER_SELECT, createdAt: true, updatedAt: true, lockedAt: true, failedLoginCount: true, emailVerifiedAt: true, totpEnabledAt: true } as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tokens: TokensService,
    private readonly notifications: NotificationsService,
  ) {}

  async list({ role, status, locked, q, page, pageSize }: ListUsersDto) {
    const where: Prisma.UserWhereInput = {
      role,
      status,
      ...(locked !== undefined && { lockedAt: locked ? { not: null } : null }),
      ...(q && {
        OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async get(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { ...USER_SELECT, studentProfile: true, wardenProfile: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateStatus(actorId: string, id: string, { status, reason }: UpdateStatusDto) {
    if (actorId === id) throw new ForbiddenException('You cannot change your own account status');

    return this.prisma.$transaction(async (tx) => {
      // Lock the row so two admins can't apply conflicting transitions at once.
      const [current] = await tx.$queryRaw<{ status: UpdateStatusDto['status'] }[]>`
        SELECT status FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      if (!current) throw new NotFoundException('User not found');
      if (!canTransition(current.status, status)) {
        throw new BadRequestException(
          `Cannot change status from ${current.status} to ${status}. Allowed: ${STATUS_TRANSITIONS[current.status].join(', ')}`,
        );
      }

      const user = await tx.user.update({ where: { id }, data: { status }, select: USER_SELECT });
      if (status === 'suspended' || status === 'deactivated') await this.tokens.revokeAllForUser(id, tx);

      await this.audit.log(
        {
          actorId,
          action: 'user.status_change',
          entityType: 'User',
          entityId: id,
          before: { status: current.status },
          after: { status, reason: reason ?? null },
        },
        tx,
      );
      return user;
    });
  }

  async verifyEmail(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id }, select: { emailVerifiedAt: true } });
      if (!current) throw new NotFoundException('User not found');
      if (current.emailVerifiedAt) throw new ConflictException('This email is already verified');
      const user = await tx.user.update({ where: { id }, data: { emailVerifiedAt: new Date() }, select: USER_SELECT });
      await this.audit.log({ actorId, action: 'user.email_verified_by_admin', entityType: 'User', entityId: id, after: { email: user.email } }, tx);
      return user;
    });
  }

  async resetAuthenticator(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id }, select: { totpEnabledAt: true } });
      if (!current) throw new NotFoundException('User not found');
      if (!current.totpEnabledAt) throw new ConflictException('This account has no authenticator app');
      const user = await tx.user.update({ where: { id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null }, select: USER_SELECT });
      await tx.trustedDevice.deleteMany({ where: { userId: id } });
      await this.audit.log({ actorId, action: 'user.authenticator_reset', entityType: 'User', entityId: id }, tx);
      return user;
    });
  }

  /** Reopens an account locked by wrong passwords. Only admins reach this (controller is @Roles('admin')). */
  async unlock(actorId: string, id: string) {
    const user = await this.prisma.$transaction(async (tx) => {
      const [current] = await tx.$queryRaw<{ lockedAt: Date | null; failedLoginCount: number }[]>`
        SELECT "lockedAt", "failedLoginCount" FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      if (!current) throw new NotFoundException('User not found');
      if (!current.lockedAt) throw new ConflictException('This account is not locked');

      const updated = await tx.user.update({ where: { id }, data: { lockedAt: null, failedLoginCount: 0 }, select: USER_SELECT });
      await this.audit.log(
        {
          actorId,
          action: 'user.unlock',
          entityType: 'User',
          entityId: id,
          before: { lockedAt: current.lockedAt.toISOString(), failedLoginCount: current.failedLoginCount },
          after: { lockedAt: null, failedLoginCount: 0 },
        },
        tx,
      );
      return updated;
    });
    await this.notifications.notify('account.unlocked', user.email, { name: user.name });
    return user;
  }
}
