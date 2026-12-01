import path from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AllocationsModule } from './allocations/allocations.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuditModule } from './audit/audit.module';
import { BulkModule } from './bulk/bulk.module';
import { ComplaintsModule } from './complaints/complaints.module';
import { AuthModule } from './auth/auth.module';
import { validateEnv } from './config/env.validation';
import { HealthController } from './health/health.controller';
import { HostelsModule } from './hostels/hostels.module';
import { ManageModule } from './manage/manage.module';
import { NotificationsModule } from './notifications/notifications.module';
import { LiveModule } from './live/live.module';
import { PreferencesModule } from './preferences/preferences.module';
import { PrismaModule } from './prisma/prisma.module';
import { RegistrationModule } from './registration/registration.module';
import { AccountModule } from './account/account.module';
import { LeaveModule } from './leave/leave.module';
import { NoticesModule } from './notices/notices.module';
import { SettingsModule } from './settings/settings.module';
import { RoommatesModule } from './roommates/roommates.module';
import { StorageModule } from './storage/storage.module';
import { SwapsModule } from './swaps/swaps.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: path.resolve(__dirname, '../../.env'),
      validate: validateEnv,
    }),
    PrismaModule,
    AuditModule,
    NotificationsModule,
    SettingsModule,
    LiveModule,
    StorageModule,
    AuthModule,
    UsersModule,
    RegistrationModule,
    HostelsModule,
    ManageModule,
    AllocationsModule,
    SwapsModule,
    PreferencesModule,
    ComplaintsModule,
    AnalyticsModule,
    BulkModule,
    RoommatesModule,
    AccountModule,
    NoticesModule,
    LeaveModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
