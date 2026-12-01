import { HttpException, HttpStatus } from '@nestjs/common';
import { STATUS_TRANSITIONS } from '@haas/shared';
import { UserStatus } from '@prisma/client';

export { STATUS_TRANSITIONS };

export const canTransition = (from: UserStatus, to: UserStatus) => STATUS_TRANSITIONS[from].includes(to);

/** Statuses that may hold a session at all. */
export const canSignIn = (status: UserStatus) => status === 'active' || status === 'pending_verification';

export const STATUS_DENIED_MESSAGE: Partial<Record<UserStatus, string>> = {
  pending_verification: 'Complete your registration to continue.',
  suspended: 'Your account is suspended. Contact the hostel office.',
  deactivated: 'This account has been deactivated.',
};

/** Wrong passwords in a row before an account locks (LOGIN_LOCK_THRESHOLD, default 5). */
export const lockThreshold = (value: unknown) => Math.max(1, Number(value ?? 5) || 5);

export const lockedMessage = (threshold: number) =>
  `Your account is locked after ${threshold} wrong passwords. Contact the hostel office to unlock it.`;

/** 423 Locked, with a code the frontend can match. */
export const accountLocked = (threshold: number) =>
  new HttpException({ statusCode: HttpStatus.LOCKED, code: 'ACCOUNT_LOCKED', message: lockedMessage(threshold) }, HttpStatus.LOCKED);
