import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { AllowPending, CurrentUser, Roles } from '../auth/decorators';
import { LifestyleDto, RoommateFeedbackDto, RoommateRequestDto } from './dto/lifestyle.dto';
import { LifestyleService } from './lifestyle.service';
import { RoommatesService } from './roommates.service';

@Roles('student')
@Controller()
export class RoommatesController {
  constructor(
    private readonly lifestyle: LifestyleService,
    private readonly roommates: RoommatesService,
  ) {}

  // Pending students can fill this in during onboarding.
  @AllowPending()
  @Get('lifestyle/me')
  mine(@CurrentUser() u: AuthUser) {
    return this.lifestyle.mine(u.id);
  }

  @AllowPending()
  @Put('lifestyle/me')
  save(@CurrentUser() u: AuthUser, @Body() dto: LifestyleDto) {
    return this.lifestyle.save(u, dto);
  }

  @AllowPending()
  @Delete('lifestyle/me')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser) {
    return this.lifestyle.remove(u);
  }

  @Get('hostels/:id/matches')
  matches(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) hostelId: string) {
    return this.lifestyle.hostelMatches(u, hostelId);
  }

  @Get('roommates')
  overview(@CurrentUser() u: AuthUser) {
    return this.roommates.overview(u);
  }

  @Get('roommates/suggestions')
  suggestions(@CurrentUser() u: AuthUser) {
    return this.roommates.suggestions(u);
  }

  @Post('roommates/requests')
  request(@CurrentUser() u: AuthUser, @Body() dto: RoommateRequestDto) {
    return this.roommates.request(u, dto.toId);
  }

  @Post('roommates/requests/:id/accept')
  @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.roommates.respond(u, id, true);
  }

  @Post('roommates/requests/:id/decline')
  @HttpCode(200)
  decline(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.roommates.respond(u, id, false);
  }

  @Post('roommates/requests/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.roommates.cancel(u, id);
  }

  @Post('roommates/leave')
  @HttpCode(200)
  leave(@CurrentUser() u: AuthUser) {
    return this.roommates.leave(u);
  }

  @Get('roommates/feedback')
  feedback(@CurrentUser() u: AuthUser) {
    return this.roommates.feedbackStatus(u);
  }

  @Post('roommates/feedback')
  giveFeedback(@CurrentUser() u: AuthUser, @Body() dto: RoommateFeedbackDto) {
    return this.roommates.giveFeedback(u, dto.rating, dto.comment);
  }
}
