import type { Gender, Role, UserStatus } from '@prisma/client';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  gender: Gender | null;
  /** The sign-in this request belongs to (refresh-token family). Absent on tokens issued before this existed. */
  sessionId?: string;
}

export const AUTH_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  gender: true,
} as const;

export interface AccessTokenPayload {
  sub: string;
  fid?: string;
}
