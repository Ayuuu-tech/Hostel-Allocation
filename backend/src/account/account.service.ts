import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash, verify } from '@node-rs/argon2';
import type { AccountView, TotpSetup } from '@haas/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { TokensService } from '../auth/tokens.service';
import { matchTotp, newTotpSecret, openSecret, otpauthUrl, sealSecret } from '../auth/totp';
import { deviceLabel, TrustedDevicesService } from '../auth/trusted-devices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ChangePasswordDto, UpdateAccountDto } from './dto/account.dto';

/** Everything a signed-in person can do to their own account. */
@Injectable()
export class AccountService {
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly devices: TrustedDevicesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    config: ConfigService,
  ) {
    this.secret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  async get(u: AuthUser): Promise<AccountView> {
    const [user, sessions, trusted] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: u.id },
        select: { id: true, name: true, email: true, role: true, phone: true, createdAt: true, totpEnabledAt: true, studentProfile: true },
      }),
      this.tokens.sessions(u.id),
      this.devices.list(u.id),
    ]);
    const s = user.studentProfile;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      createdAt: user.createdAt.toISOString(),
      student: s && { rollNo: s.rollNo, batch: s.batch, year: s.year, stream: s.stream, guardianName: s.guardianName, guardianPhone: s.guardianPhone },
      authenticatorEnabled: !!user.totpEnabledAt,
      loginOtpRequired: await this.settings.loginOtpRequired(),
      sessions: sessions.map((x) => ({
        id: x.familyId,
        device: deviceLabel(x.userAgent ?? ''),
        ip: x.ip,
        signedInAt: x.createdAt.toISOString(),
        current: x.familyId === u.sessionId,
      })),
      trustedDevices: trusted.map((d) => ({ ...d, createdAt: d.createdAt.toISOString(), lastUsedAt: d.lastUsedAt.toISOString(), expiresAt: d.expiresAt.toISOString() })),
    };
  }

  async update(u: AuthUser, dto: UpdateAccountDto) {
    const guardian = dto.guardianName !== undefined || dto.guardianPhone !== undefined;
    if (guardian && u.role !== 'student') throw new BadRequestException('Guardian details are for students');
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: u.id }, select: { name: true, phone: true } });
      await tx.user.update({
        where: { id: u.id },
        data: { ...(dto.name !== undefined && { name: dto.name }), ...(dto.phone !== undefined && { phone: dto.phone || null }) },
      });
      if (guardian) {
        const profile = await tx.studentProfile.findUnique({ where: { userId: u.id } });
        if (!profile) throw new BadRequestException('Finish your registration first');
        await tx.studentProfile.update({
          where: { userId: u.id },
          data: {
            ...(dto.guardianName !== undefined && { guardianName: dto.guardianName || null }),
            ...(dto.guardianPhone !== undefined && { guardianPhone: dto.guardianPhone || null }),
          },
        });
      }
      await this.audit.log(
        { actorId: u.id, action: 'account.update', entityType: 'User', entityId: u.id, before, after: { name: dto.name ?? before.name, phone: dto.phone ?? before.phone } },
        tx,
      );
    });
    return this.get(u);
  }

  /** Needs the current password. Other sign-ins and remembered devices are dropped; this one stays. */
  async changePassword(u: AuthUser, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { passwordHash: true } });
    if (!(await verify(user.passwordHash, dto.currentPassword))) throw new ForbiddenException('Your current password is not correct');
    if (dto.currentPassword === dto.password) throw new BadRequestException('Choose a password different from the current one');
    const passwordHash = await hash(dto.password);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { passwordHash, failedLoginCount: 0 } });
      await tx.refreshToken.updateMany({
        where: { userId: u.id, revokedAt: null, ...(u.sessionId && { familyId: { not: u.sessionId } }) },
        data: { revokedAt: new Date() },
      });
      await this.devices.removeAll(u.id, tx);
      await this.audit.log({ actorId: u.id, action: 'user.password_change', entityType: 'User', entityId: u.id }, tx);
    });
    await this.notifications.notify('password.changed', u.email, { name: u.name });
    return { message: 'Password changed. Other devices have been signed out.' };
  }

  async revokeSession(u: AuthUser, id: string) {
    if (id === u.sessionId) throw new BadRequestException('Use Sign out to end this session');
    if (!(await this.tokens.revokeFamilyOf(u.id, id))) throw new NotFoundException('Session not found');
    return this.get(u);
  }

  async revokeOtherSessions(u: AuthUser) {
    if (!u.sessionId) throw new BadRequestException('Sign in again to use this');
    await this.tokens.revokeOthers(u.id, u.sessionId);
    return this.get(u);
  }

  async forgetDevice(u: AuthUser, id: string) {
    if (!(await this.devices.remove(u.id, id))) throw new NotFoundException('Device not found');
    return this.get(u);
  }

  /** Step 1: a new key to scan. Nothing changes at login until a code from the app is confirmed. */
  async totpSetup(u: AuthUser): Promise<TotpSetup> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { totpEnabledAt: true } });
    if (user.totpEnabledAt) throw new ConflictException('An authenticator app is already set up. Remove it first to set up a new one.');
    const secret = newTotpSecret();
    await this.prisma.user.update({ where: { id: u.id }, data: { totpSecret: sealSecret(secret, this.secret), totpLastStep: null } });
    return { secret, otpauthUrl: otpauthUrl(secret, u.email) };
  }

  /** Step 2: prove the app shows the right code. */
  async totpEnable(u: AuthUser, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { totpSecret: true, totpEnabledAt: true } });
    if (user.totpEnabledAt) throw new ConflictException('An authenticator app is already set up');
    if (!user.totpSecret) throw new BadRequestException('Start the setup again');
    const step = matchTotp(openSecret(user.totpSecret, this.secret), code);
    if (step === null) throw new BadRequestException("That code isn't right. Check the app shows BMU Hostels and try the newest code.");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { totpEnabledAt: new Date(), totpLastStep: step } });
      await this.audit.log({ actorId: u.id, action: 'user.authenticator_on', entityType: 'User', entityId: u.id }, tx);
    });
    return this.get(u);
  }

  async totpDisable(u: AuthUser, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { passwordHash: true, totpEnabledAt: true } });
    if (!(await verify(user.passwordHash, password))) throw new ForbiddenException('Your password is not correct');
    if (!user.totpEnabledAt) throw new ConflictException('No authenticator app is set up');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } });
      await this.audit.log({ actorId: u.id, action: 'user.authenticator_off', entityType: 'User', entityId: u.id }, tx);
    });
    return this.get(u);
  }
}
