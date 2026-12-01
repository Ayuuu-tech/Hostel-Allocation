import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({ imports: [HostelsModule], controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
