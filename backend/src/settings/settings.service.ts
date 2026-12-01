import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppSettings } from '@haas/shared';
import { PrismaService } from '../prisma/prisma.service';

const KEYS = { loginOtp: 'login_otp_required', notice: 'site_notice' } as const;
const CACHE_MS = 5000;

/**
 * Switches an admin can flip from Admin → Settings without restarting the server.
 * A saved value wins over the .env default.
 */
@Injectable()
export class SettingsService {
  private cache: { at: number; rows: Map<string, string> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private async rows() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.rows;
    const rows = new Map((await this.prisma.appSetting.findMany()).map((r) => [r.key, r.value]));
    this.cache = { at: Date.now(), rows };
    return rows;
  }

  /** Ask for an emailed code after the password at every login? */
  async loginOtpRequired() {
    const saved = (await this.rows()).get(KEYS.loginOtp);
    return (saved ?? this.config.get('LOGIN_OTP_REQUIRED', 'true')) !== 'false';
  }

  async all(): Promise<AppSettings> {
    const rows = await this.rows();
    return {
      loginOtpRequired: await this.loginOtpRequired(),
      siteNotice: rows.get(KEYS.notice) ?? '',
      mailDriver: this.config.get('MAIL_DRIVER', 'log'),
      mailFrom: this.config.get('MAIL_FROM', 'BMU Hostels <onboarding@resend.dev>'),
    };
  }

  async update(patch: { loginOtpRequired?: boolean; siteNotice?: string }) {
    const writes: [string, string][] = [];
    if (patch.loginOtpRequired !== undefined) writes.push([KEYS.loginOtp, String(patch.loginOtpRequired)]);
    if (patch.siteNotice !== undefined) writes.push([KEYS.notice, patch.siteNotice.trim()]);
    for (const [key, value] of writes) await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    this.cache = null;
    return this.all();
  }
}
