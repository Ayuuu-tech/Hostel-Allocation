import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { OtpChallengeView, OtpErrorCode } from '@haas/shared';
import { OtpChallenge, OtpPurpose, Prisma } from '@prisma/client';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_SENDS = 5;

const MAIL_EVENT = { signup: 'otp.signup', login: 'otp.login', reset: 'otp.reset' } as const;

/** A second way to pass a challenge (the authenticator app). Runs inside the locked transaction. */
export type AltMatcher = (tx: Prisma.TransactionClient, challenge: OtpChallenge, code: string) => Promise<boolean>;

export interface OtpUser {
  id: string;
  email: string;
  name: string;
}

const otpError = (status: HttpStatus, code: OtpErrorCode, message: string) => new HttpException({ statusCode: status, code, message }, status);
const INVALID = () => otpError(HttpStatus.BAD_REQUEST, 'OTP_INVALID', 'This code is no longer valid. Start again.');
const TOO_MANY = () => otpError(HttpStatus.BAD_REQUEST, 'OTP_TOO_MANY', 'Too many incorrect codes. Start again.');

/** "aarav.student@bmu.edu.in" → "aa•••@bmu.edu.in" */
export const maskEmail = (email: string) => {
  const [local, domain] = email.split('@');
  return `${local.slice(0, Math.min(2, local.length))}•••@${domain}`;
};

/**
 * Emailed 6-digit codes for sign-up, login and password reset.
 * Only an HMAC of each code is stored, keyed by a server secret and the challenge id,
 * so a database leak doesn't reveal live codes.
 */
@Injectable()
export class OtpService {
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.secret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  private hash(challengeId: string, code: string) {
    return createHmac('sha256', this.secret).update(`${challengeId}:${code}`).digest('hex');
  }

  private static newCode() {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  view(c: OtpChallenge, email: string, extra: { delivered?: boolean; authenticator?: boolean } = {}): OtpChallengeView {
    return {
      delivered: extra.delivered ?? true,
      authenticator: extra.authenticator ?? false,
      challengeId: c.id,
      purpose: c.purpose,
      sentTo: maskEmail(email),
      expiresAt: c.expiresAt.toISOString(),
      resendAvailableAt: new Date(c.lastSentAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
    };
  }

  /** Starts a challenge, cancelling any older live one for the same purpose, and emails the code. */
  async start(user: OtpUser, purpose: OtpPurpose, authenticator = false): Promise<OtpChallengeView> {
    const id = randomUUID();
    const code = OtpService.newCode();
    const now = new Date();
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.otpChallenge.updateMany({ where: { userId: user.id, purpose, consumedAt: null }, data: { consumedAt: now } });
      // Housekeeping: the user's challenges from more than a day ago are of no use to anyone.
      await tx.otpChallenge.deleteMany({ where: { userId: user.id, createdAt: { lt: new Date(now.getTime() - 86_400_000) } } });
      return tx.otpChallenge.create({
        data: { id, userId: user.id, purpose, codeHash: this.hash(id, code), expiresAt: new Date(now.getTime() + OTP_TTL_MINUTES * 60_000), lastSentAt: now },
      });
    });
    const delivered = await this.notifications.sendOrThrow(MAIL_EVENT[purpose], user.email, { name: user.name, code, minutes: OTP_TTL_MINUTES });
    return this.view(row, user.email, { delivered, authenticator });
  }

  /** Who a challenge belongs to, without touching it. */
  owner(challengeId: string) {
    return this.prisma.otpChallenge.findUnique({ where: { id: challengeId }, select: { userId: true, purpose: true } });
  }

  /** Checks a code against a specific challenge. Returns the used-up challenge on success. */
  verify(challengeId: string, code: string, purposes: OtpPurpose[], alt?: AltMatcher) {
    return this.check(
      (tx) => tx.$queryRaw<OtpChallenge[]>`SELECT * FROM otp_challenges WHERE id = ${challengeId}::uuid FOR UPDATE`,
      code,
      purposes,
      alt,
    );
  }

  /** Checks a code against the user's newest live challenge (password reset, where the client holds no id). */
  verifyLatest(userId: string, purpose: OtpPurpose, code: string) {
    return this.check(
      (tx) => tx.$queryRaw<OtpChallenge[]>`
        SELECT * FROM otp_challenges
        WHERE "userId" = ${userId}::uuid AND purpose = ${purpose}::"OtpPurpose" AND "consumedAt" IS NULL
        ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE`,
      code,
      [purpose],
    );
  }

  private async check(find: (tx: Prisma.TransactionClient) => Promise<OtpChallenge[]>, code: string, purposes: OtpPurpose[], alt?: AltMatcher): Promise<OtpChallenge> {
    // A wrong guess must be counted even though the request fails, so decide inside the
    // transaction (row locked against parallel guesses) and throw after it commits.
    const outcome = await this.prisma.$transaction(async (tx) => {
      const [c] = await find(tx);
      if (!c || !purposes.includes(c.purpose) || c.consumedAt) return { error: 'invalid' as const };
      if (c.attempts >= OTP_MAX_ATTEMPTS) return { error: 'too_many' as const };
      if (c.expiresAt <= new Date()) return { error: 'expired' as const };

      const expected = Buffer.from(c.codeHash, 'hex');
      const given = Buffer.from(this.hash(c.id, code), 'hex');
      // A code from the user's authenticator app is as good as the emailed one (login only).
      if (!timingSafeEqual(expected, given) && !(alt && (await alt(tx, c, code)))) {
        const attempts = c.attempts + 1;
        await tx.otpChallenge.update({ where: { id: c.id }, data: { attempts } });
        return { error: 'wrong' as const, left: OTP_MAX_ATTEMPTS - attempts };
      }
      return { challenge: await tx.otpChallenge.update({ where: { id: c.id }, data: { consumedAt: new Date() } }) };
    });

    if (outcome.challenge) return outcome.challenge;
    switch (outcome.error) {
      case 'invalid':
        throw INVALID();
      case 'too_many':
        throw TOO_MANY();
      case 'expired':
        throw otpError(HttpStatus.BAD_REQUEST, 'OTP_EXPIRED', 'This code has expired. Tap Resend to get a new one.');
      case 'wrong':
        if (outcome.left <= 0) throw TOO_MANY();
        throw otpError(HttpStatus.BAD_REQUEST, 'OTP_WRONG', `Incorrect code. ${outcome.left} ${outcome.left === 1 ? 'try' : 'tries'} left.`);
    }
  }

  /** New code for the same challenge: the old code stops working and the timer restarts. */
  async resend(challengeId: string): Promise<OtpChallengeView> {
    const code = OtpService.newCode();
    const row = await this.prisma.$transaction(async (tx) => {
      const [c] = await tx.$queryRaw<OtpChallenge[]>`SELECT * FROM otp_challenges WHERE id = ${challengeId}::uuid FOR UPDATE`;
      if (!c || c.consumedAt) throw INVALID();
      if (c.attempts >= OTP_MAX_ATTEMPTS) throw TOO_MANY();
      if (c.sendCount >= OTP_MAX_SENDS) {
        throw otpError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_RESEND_LIMIT', "You've asked for too many codes. Start again.");
      }
      const wait = Math.ceil((c.lastSentAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000 - Date.now()) / 1000);
      if (wait > 0) throw otpError(HttpStatus.TOO_MANY_REQUESTS, 'OTP_RESEND_WAIT', `You can ask for a new code in ${wait} s.`);

      const now = new Date();
      return tx.otpChallenge.update({
        where: { id: c.id },
        data: {
          codeHash: this.hash(c.id, code),
          expiresAt: new Date(now.getTime() + OTP_TTL_MINUTES * 60_000),
          attempts: 0,
          sendCount: { increment: 1 },
          lastSentAt: now,
        },
        include: { user: { select: { email: true, name: true, totpEnabledAt: true } } },
      });
    });
    const delivered = await this.notifications.sendOrThrow(MAIL_EVENT[row.purpose], row.user.email, { name: row.user.name, code, minutes: OTP_TTL_MINUTES });
    return this.view(row, row.user.email, { delivered, authenticator: row.purpose === 'login' && !!row.user.totpEnabledAt });
  }
}
