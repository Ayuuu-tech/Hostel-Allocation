import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from './settings.service';

class UpdateSettingsDto {
  @IsOptional()
  @IsBoolean()
  loginOtpRequired?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  siteNotice?: string;
}

class TestMailDto {
  @IsEmail()
  @MaxLength(254)
  to: string;
}

@Controller()
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The banner every visitor sees (empty when there is none). */
  @Public()
  @Get('site-notice')
  async siteNotice() {
    return { siteNotice: (await this.settings.all()).siteNotice };
  }

  @Roles('admin')
  @Get('admin/settings')
  get() {
    return this.settings.all();
  }

  @Roles('admin')
  @Patch('admin/settings')
  async update(@CurrentUser() actor: AuthUser, @Body() dto: UpdateSettingsDto) {
    const before = await this.settings.all();
    const after = await this.settings.update(dto);
    await this.audit.log({
      actorId: actor.id,
      action: 'settings.update',
      entityType: 'Settings',
      entityId: 'app',
      before: { loginOtpRequired: before.loginOtpRequired, siteNotice: before.siteNotice },
      after: { loginOtpRequired: after.loginOtpRequired, siteNotice: after.siteNotice },
    });
    return after;
  }

  /** Sends a real test email, so the office can check delivery before students need a code. */
  @Roles('admin')
  @Post('admin/settings/test-email')
  @HttpCode(200)
  async testEmail(@CurrentUser() actor: AuthUser, @Body() dto: TestMailDto) {
    const result = await this.notifications.test(dto.to, actor.name);
    await this.audit.log({ actorId: actor.id, action: 'settings.test_email', entityType: 'Settings', entityId: 'app', after: { to: dto.to, ok: result.ok } });
    return result;
  }

  /** The last emails the server tried to send and whether the provider accepted them (never the codes). */
  @Roles('admin')
  @Get('admin/mail-log')
  mailLog() {
    return this.notifications.recent();
  }
}
