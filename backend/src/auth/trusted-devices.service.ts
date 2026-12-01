import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const TRUSTED_DEVICE_DAYS = 30;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** "Chrome on Windows" from a User-Agent header; good enough to recognise a device in a list. */
export function deviceLabel(userAgent = '') {
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /OPR\//.test(userAgent) ? 'Opera' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  const os = /Android/.test(userAgent) ? 'Android' : /iPhone|iPad|iPod/.test(userAgent) ? 'iPhone / iPad' : /Windows/.test(userAgent) ? 'Windows' : /Mac OS X/.test(userAgent) ? 'Mac' : /Linux/.test(userAgent) ? 'Linux' : 'unknown device';
  return `${browser} on ${os}`;
}

/**
 * "Don't ask for a code on this device for 30 days". The browser keeps a random token in an
 * httpOnly cookie; only its hash is stored. A password is still needed at every login.
 */
@Injectable()
export class TrustedDevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async trust(userId: string, userAgent?: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TRUSTED_DEVICE_DAYS * 86_400_000);
    await this.prisma.trustedDevice.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
    await this.prisma.trustedDevice.create({ data: { userId, tokenHash: sha256(token), label: deviceLabel(userAgent), expiresAt } });
    return { token, expiresAt };
  }

  /** True when this cookie belongs to a live trusted device of this user. */
  async isTrusted(userId: string, token: string | undefined) {
    if (!token) return false;
    const { count } = await this.prisma.trustedDevice.updateMany({
      where: { userId, tokenHash: sha256(token), expiresAt: { gt: new Date() } },
      data: { lastUsedAt: new Date() },
    });
    return count > 0;
  }

  list(userId: string) {
    return this.prisma.trustedDevice.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      select: { id: true, label: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  async remove(userId: string, id: string) {
    return (await this.prisma.trustedDevice.deleteMany({ where: { id, userId } })).count > 0;
  }

  removeAll(userId: string, db: Pick<PrismaService, 'trustedDevice'> = this.prisma) {
    return db.trustedDevice.deleteMany({ where: { userId } });
  }
}
