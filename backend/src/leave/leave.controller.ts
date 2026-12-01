import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { CreateLeaveDto, DecideLeaveDto, LeaveService, ListLeaveDto } from './leave.service';

@Roles('student')
@Controller('leave')
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateLeaveDto) {
    return this.leave.create(u, dto);
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.leave.mine(u);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.cancel(u, id);
  }
}

@Roles('warden', 'admin')
@Controller('manage/leave')
export class StaffLeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ListLeaveDto) {
    return this.leave.list(u, q);
  }

  @Get('summary')
  summary(@CurrentUser() u: AuthUser, @Query() q: ListLeaveDto) {
    return this.leave.summary(u, q.hostelId);
  }

  @Get('pass/:code')
  byCode(@CurrentUser() u: AuthUser, @Param('code') code: string) {
    return this.leave.byCode(u, code);
  }

  @Post(':id/decision')
  @HttpCode(200)
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideLeaveDto) {
    return this.leave.decide(u, id, dto);
  }

  @Post(':id/check-out')
  @HttpCode(200)
  checkOut(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.checkOut(u, id);
  }

  @Post(':id/check-in')
  @HttpCode(200)
  checkIn(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.checkIn(u, id);
  }
}
