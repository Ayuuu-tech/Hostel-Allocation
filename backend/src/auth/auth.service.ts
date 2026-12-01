import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ForgotPasswordResponse, OtpRequired, ResetPasswordResponse } from '@haas/shared';
import { AUTH_USER_SELECT, AuthUser } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { OtpVerifyDto } from './dto/otp.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password.dto';
import { RegisterDto } from './dto/register.dto';
import { OTP_RESEND_COOLDOWN_SECONDS, OtpService } from './otp.service';
import { accountLocked, canSignIn, lockThreshold, STATUS_DENIED_MESSAGE } from './status-policy';
import { SettingsService } from '../settings/settings.service';
import { IssuedTokens, SessionMeta, TokensService } from './tokens.service';
import { matchTotp, openSecret } from './totp';
import { TrustedDevicesService } from './trusted-devices.service';

/** What the browser sent along with a sign-in. */
export interface LoginContext extends SessionMeta {
  trustedToken?: string;
}

// Verified against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = hash('not-a-real-password-0000');

@Injectable()
export class AuthService {
  private readonly secret: string;
  private readonly lockAfter: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    private readonly devices: TrustedDevicesService,
  ) {
    this.secret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
    this.lockAfter = lockThreshold(config.get('LOGIN_LOCK_THRESHOLD'));
  }

  /**
   * Self-registration always creates a student in `pending_verification` and emails a code.
   * No session exists until the code is entered (POST /auth/otp/verify).
   */
  async register(dto: RegisterDto): Promise<OtpRequired> {
    const passwordHash = await hash(dto.password);
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true, role: true, emailVerifiedAt: true } });
    // An unverified sign-up can be started again (lost email, typo in password): nobody could
    // have used that account, because no session is issued before the code is entered.
    if (existing && (existing.emailVerifiedAt || existing.role !== 'student')) {
      throw new ConflictException('An account with this email already exists');
    }
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const saved = existing
          ? await tx.user.update({ where: { id: existing.id }, data: { name: dto.name, passwordHash }, select: AUTH_USER_SELECT })
          : await tx.user.create({
              data: { name: dto.name, email: dto.email, passwordHash, role: 'student', status: 'pending_verification' },
              select: AUTH_USER_SELECT,
            });
        await this.audit.log(
          {
            actorId: saved.id,
            action: existing ? 'user.register_restart' : 'user.register',
            entityType: 'User',
            entityId: saved.id,
            after: { email: saved.email, role: saved.role, status: saved.status },
          },
          tx,
        );
        return saved;
      });
      return { otpRequired: true, challenge: await this.otp.start(user, 'signup') };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw e;
    }
  }

  async login(dto: LoginDto, ctx: LoginContext = {}): Promise<{ otp: OtpRequired } | { user: AuthUser; tokens: IssuedTokens }> {
    const found = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { ...AUTH_USER_SELECT, passwordHash: true, emailVerifiedAt: true, failedLoginCount: true, lockedAt: true, totpEnabledAt: true },
    });
    const ok = await verify(found?.passwordHash ?? (await DUMMY_HASH), dto.password);
    if (!found) throw new UnauthorizedException('Invalid email or password');
    // Locked stays locked, even with the right password, until an admin unlocks it.
    if (found.lockedAt) throw accountLocked(this.lockAfter);
    if (!ok) return this.wrongPassword(found, ctx.ip);
    if (found.failedLoginCount > 0) await this.prisma.user.update({ where: { id: found.id }, data: { failedLoginCount: 0 } });

    // Status is only revealed after the password checks out.
    if (!canSignIn(found.status)) throw new ForbiddenException(STATUS_DENIED_MESSAGE[found.status]);

    const { passwordHash: _, emailVerifiedAt, failedLoginCount: __, lockedAt: ___, totpEnabledAt, ...user } = found;
    // Sign-up never finished: send a fresh sign-up code instead of a session.
    if (!emailVerifiedAt) return { otp: { otpRequired: true, challenge: await this.otp.start(user, 'signup') } };
    // Second step: the password was right, now prove access to the mailbox.
    // A device that already entered a code and asked to be remembered skips it for 30 days.
    // (LOGIN_OTP_REQUIRED / Admin → Settings switches the second step off for everyone.)
    if ((await this.settings.loginOtpRequired()) && !(await this.devices.isTrusted(user.id, ctx.trustedToken))) {
      return { otp: { otpRequired: true, challenge: await this.otp.start(user, 'login', !!totpEnabledAt) } };
    }
    return { user, tokens: await this.tokens.issue(user.id, ctx) };
  }

  /**
   * Counts a wrong password and locks the account when it reaches the limit. One atomic UPDATE,
   * so parallel guesses can't slip past the limit and exactly one request performs the lock.
   */
  private async wrongPassword(user: { id: string; email: string; name: string }, ip?: string): Promise<never> {
    const limit = this.lockAfter;
    const [row] = await this.prisma.$queryRaw<{ failedLoginCount: number }[]>`
      UPDATE users
      SET "failedLoginCount" = "failedLoginCount" + 1,
          "lockedAt" = CASE WHEN "failedLoginCount" + 1 >= ${limit} THEN now() ELSE NULL END,
          "updatedAt" = now()
      WHERE id = ${user.id}::uuid AND "lockedAt" IS NULL
      RETURNING "failedLoginCount"`;
    if (!row) throw accountLocked(limit); // a parallel request locked it first

    if (row.failedLoginCount >= limit) {
      await this.prisma.$transaction(async (tx) => {
        await this.tokens.revokeAllForUser(user.id, tx);
        await this.audit.log(
          { actorId: null, action: 'user.lock', entityType: 'User', entityId: user.id, after: { failedLoginCount: row.failedLoginCount, ip: ip ?? null } },
          tx,
        );
      });
      await this.notifications.notify('account.locked', user.email, { name: user.name });
      const adminEmail = this.config.get<string>('ADMIN_ALERT_EMAIL');
      if (adminEmail) await this.notifications.notify('account.locked.admin', adminEmail, { name: user.name, studentEmail: user.email, ip });
      throw accountLocked(limit);
    }

    const left = limit - row.failedLoginCount;
    // Warn only near the end, so early typos look the same as an unknown email.
    if (left <= 2) throw new UnauthorizedException(`Invalid email or password. ${left} ${left === 1 ? 'attempt' : 'attempts'} left before your account is locked.`);
    throw new UnauthorizedException('Invalid email or password');
  }

  /** Finishes sign-up or login with the emailed code and issues the session. */
  async completeOtp(dto: OtpVerifyDto, meta: SessionMeta = {}) {
    const challenge = await this.otp.verify(dto.challengeId, dto.code, ['signup', 'login'], async (tx, c, code) => {
      if (c.purpose !== 'login') return false;
      const u = await tx.user.findUnique({ where: { id: c.userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true } });
      if (!u?.totpSecret || !u.totpEnabledAt) return false;
      const step = matchTotp(openSecret(u.totpSecret, this.secret), code, u.totpLastStep);
      if (step === null) return false;
      await tx.user.update({ where: { id: c.userId }, data: { totpLastStep: step } });
      return true;
    });
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: challenge.userId }, select: { ...AUTH_USER_SELECT, emailVerifiedAt: true, lockedAt: true } });
      if (u.lockedAt) throw accountLocked(this.lockAfter);
      if (challenge.purpose === 'signup' && !u.emailVerifiedAt) {
        await tx.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
        await this.audit.log({ actorId: u.id, action: 'user.email_verified', entityType: 'User', entityId: u.id }, tx);
      }
      const { emailVerifiedAt: _, lockedAt: __, ...rest } = u;
      return rest;
    });
    // The account may have been suspended while the code was in the inbox.
    if (!canSignIn(user.status)) throw new ForbiddenException(STATUS_DENIED_MESSAGE[user.status]);
    const trusted = dto.trustDevice && challenge.purpose === 'login' ? await this.devices.trust(user.id, meta.userAgent) : null;
    return { user, tokens: await this.tokens.issue(user.id, meta), trusted };
  }

  /**
   * Emails a reset code. The answer is the same for unknown emails. Asking again within
   * 60 s of the last code is ignored, so this endpoint doubles as "resend".
   */
  async forgotPassword({ email }: ForgotPasswordDto): Promise<ForgotPasswordResponse> {
    const answer = (from = new Date()): ForgotPasswordResponse => ({
      message: "If an account exists for this email, we've sent a code.",
      resendAvailableAt: new Date(from.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
    });
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, email: true, name: true, status: true, emailVerifiedAt: true } });
    if (!user || !user.emailVerifiedAt || user.status === 'deactivated') return answer();

    const recent = await this.prisma.otpChallenge.findFirst({
      where: { userId: user.id, purpose: 'reset', consumedAt: null, lastSentAt: { gt: new Date(Date.now() - OTP_RESEND_COOLDOWN_SECONDS * 1000) } },
      orderBy: { lastSentAt: 'desc' },
    });
    if (recent) return answer(recent.lastSentAt);
    const { resendAvailableAt } = await this.otp.start(user, 'reset');
    return { ...answer(), resendAvailableAt };
  }

  /** Sets a new password with the emailed code and signs the user out everywhere. */
  async resetPassword(dto: ResetPasswordDto): Promise<ResetPasswordResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true, email: true, name: true, lockedAt: true } });
    if (!user) throw new BadRequestException({ statusCode: 400, code: 'OTP_INVALID', message: 'This code is no longer valid. Start again.' });
    await this.otp.verifyLatest(user.id, 'reset', dto.code);

    const passwordHash = await hash(dto.password);
    await this.prisma.$transaction(async (tx) => {
      // A new password clears the wrong-password count, but never a lock: only an admin can unlock.
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, ...(!user.lockedAt && { failedLoginCount: 0 }) } });
      await this.tokens.revokeAllForUser(user.id, tx);
      // Whoever had the old password may have trusted a device with it.
      await this.devices.removeAll(user.id, tx);
      await this.audit.log({ actorId: user.id, action: 'user.password_reset', entityType: 'User', entityId: user.id }, tx);
    });
    await this.notifications.notify('password.changed', user.email, { name: user.name });
    return user.lockedAt
      ? { message: 'Password changed. Your account is locked, so ask the hostel office to unlock it before signing in.', locked: true }
      : { message: 'Password changed. Sign in with your new password.', locked: false };
  }

  async refresh(refreshToken: string, meta: SessionMeta = {}) {
    const { userId, tokens } = await this.tokens.rotate(refreshToken, meta);
    const { lockedAt, ...user } = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { ...AUTH_USER_SELECT, lockedAt: true } });
    if (lockedAt) {
      await this.tokens.revokeAllForUser(user.id);
      throw accountLocked(this.lockAfter);
    }
    if (!canSignIn(user.status)) {
      await this.tokens.revokeAllForUser(user.id);
      throw new ForbiddenException(STATUS_DENIED_MESSAGE[user.status]);
    }
    return { user, tokens };
  }

  logout(refreshToken: string | undefined) {
    return refreshToken ? this.tokens.revoke(refreshToken) : Promise.resolve();
  }
}
