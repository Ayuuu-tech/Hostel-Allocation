import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { AccessTokenPayload } from './auth.types';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Where a session is signed in (shown on the Account page). */
export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresIn: number; // seconds
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

/**
 * Access tokens: short-lived HS256 JWTs. Refresh tokens: opaque random strings, stored
 * only as SHA-256 hashes, rotated on every use. Presenting an already-rotated token is
 * treated as theft and revokes the whole token family (all sessions from that login).
 */
@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private get accessTtl() {
    return Number(this.config.get('JWT_ACCESS_TTL_SECONDS', 900));
  }

  private get refreshTtlMs() {
    return Number(this.config.get('REFRESH_TOKEN_TTL_DAYS', 7)) * 24 * 60 * 60 * 1000;
  }

  async issue(userId: string, meta: SessionMeta = {}, familyId: string = randomUUID()): Promise<IssuedTokens> {
    const payload: AccessTokenPayload = { sub: userId, fid: familyId };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: this.accessTtl });
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshTokenExpiresAt = new Date(Date.now() + this.refreshTtlMs);
    await this.prisma.refreshToken.create({
      data: { userId, familyId, tokenHash: sha256(refreshToken), expiresAt: refreshTokenExpiresAt, userAgent: meta.userAgent?.slice(0, 300), ip: meta.ip },
    });
    return { accessToken, accessTokenExpiresIn: this.accessTtl, refreshToken, refreshTokenExpiresAt };
  }

  /** Consumes a refresh token and returns the owning user id plus a fresh token pair. */
  async rotate(refreshToken: string, meta: SessionMeta = {}) {
    const invalid = new UnauthorizedException('Session expired. Please sign in again.');
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (!stored) throw invalid;

    // Atomic claim: only one concurrent caller can revoke a live token.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      if (stored.revokedAt) await this.revokeFamily(stored.familyId); // reuse → assume theft
      throw invalid;
    }
    return { userId: stored.userId, tokens: await this.issue(stored.userId, { userAgent: meta.userAgent ?? stored.userAgent ?? undefined, ip: meta.ip ?? stored.ip ?? undefined }, stored.familyId) };
  }

  async revoke(refreshToken: string) {
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (stored) await this.revokeFamily(stored.familyId);
  }

  revokeFamily(familyId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Live sessions (one per sign-in), newest activity first. */
  async sessions(userId: string) {
    const rows = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { familyId: true, createdAt: true, userAgent: true, ip: true },
      orderBy: { createdAt: 'desc' },
    });
    const seen = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!seen.has(r.familyId)) seen.set(r.familyId, r);
    return [...seen.values()];
  }

  async revokeFamilyOf(userId: string, familyId: string) {
    return (await this.prisma.refreshToken.updateMany({ where: { userId, familyId, revokedAt: null }, data: { revokedAt: new Date() } })).count > 0;
  }

  revokeOthers(userId: string, keepFamilyId: string) {
    return this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null, familyId: { not: keepFamilyId } }, data: { revokedAt: new Date() } });
  }

  revokeAllForUser(userId: string, db: Pick<PrismaService, 'refreshToken'> = this.prisma) {
    return db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
