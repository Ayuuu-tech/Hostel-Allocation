import { Controller, Get, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { AnalyticsService } from './analytics.service';

@Roles('warden', 'admin')
@Controller('manage/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** ?hostelId= narrows to one hostel (wardens: must be theirs). */
  @Get()
  get(@CurrentUser() u: AuthUser, @Query('hostelId', new ParseUUIDPipe({ optional: true })) hostelId?: string) {
    return this.analytics.forUser(u, hostelId);
  }
}
