import type { Gender, Role, UserStatus } from './enums';

/** The user object returned by /api/auth/* and /api/auth/me. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  gender: Gender | null;
}

export interface AuthResponse {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
}

/** Allowed admin-driven account status changes. Enforced by the API; used by the UI to offer actions. */
export const STATUS_TRANSITIONS: Readonly<Record<UserStatus, readonly UserStatus[]>> = Object.freeze({
  pending_verification: ['active', 'deactivated'],
  active: ['suspended', 'deactivated'],
  suspended: ['active', 'deactivated'],
  deactivated: ['active'],
});

export const PASSWORD_RULES: readonly { label: string; test: (p: string) => boolean }[] = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'A lowercase letter', test: (p) => /[a-z]/.test(p) },
  { label: 'An uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'A number', test: (p) => /\d/.test(p) },
];

export type OtpPurpose = 'signup' | 'login' | 'reset';
export const OTP_LENGTH = 6;

/** An emailed code waiting to be entered. The code itself never leaves the server except by email. */
export interface OtpChallengeView {
  challengeId: string;
  purpose: OtpPurpose;
  /** Masked address the code went to, e.g. "aa•••@bmu.edu.in". */
  sentTo: string;
  expiresAt: string;
  resendAvailableAt: string;
  /** False when the mail provider refused or couldn't be reached, so the page can say so. */
  delivered: boolean;
  /** The account has an authenticator app, whose code works here too. */
  authenticator: boolean;
}

export interface OtpRequired {
  otpRequired: true;
  challenge: OtpChallengeView;
}

/** Login answers with a session, or asks for the emailed code first. */
export type LoginResult = AuthResponse | OtpRequired;

/** Machine-readable reasons on OTP errors. */
export type OtpErrorCode = 'OTP_INVALID' | 'OTP_EXPIRED' | 'OTP_WRONG' | 'OTP_TOO_MANY' | 'OTP_RESEND_WAIT' | 'OTP_RESEND_LIMIT';

/** Same answer whether or not the email has an account, so nobody can probe for accounts. */
export interface ForgotPasswordResponse {
  message: string;
  resendAvailableAt: string;
}

export interface ResetPasswordResponse {
  message: string;
  /** The password changed, but the account is still locked until an admin unlocks it. */
  locked: boolean;
}

/** Admin → Settings. */
export interface AppSettings {
  loginOtpRequired: boolean;
  /** One line shown to everyone at the top of the site ('' = none). */
  siteNotice: string;
  mailDriver: string;
  mailFrom: string;
}

export interface MailLogEntry {
  at: string;
  event: string;
  to: string;
  ok: boolean;
  driver: string;
  ms: number;
  error?: string;
}

export interface MailLog {
  driver: string;
  from: string;
  entries: MailLogEntry[];
}

export interface SessionView {
  id: string;
  device: string;
  ip: string | null;
  signedInAt: string;
  current: boolean;
}

export interface TrustedDeviceView {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

/** GET /api/account */
export interface AccountView {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string | null;
  createdAt: string;
  student: { rollNo: string; batch: string; year: number; stream: string; guardianName: string | null; guardianPhone: string | null } | null;
  authenticatorEnabled: boolean;
  /** Is a code asked at login right now (site-wide switch)? */
  loginOtpRequired: boolean;
  sessions: SessionView[];
  trustedDevices: TrustedDeviceView[];
}

export interface TotpSetup {
  /** Base32 key for typing into the app by hand. */
  secret: string;
  /** otpauth:// link encoded in the QR code. */
  otpauthUrl: string;
}
