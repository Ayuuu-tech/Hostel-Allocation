import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { AllocationsService } from './allocations.service';

class SelectRoomDto {
  /** Book a bed for every member of the student's roommate group who has no room yet. */
  @IsOptional()
  @IsBoolean()
  withGroup?: boolean;
}

@Roles('student')
@Controller()
export class AllocationsController {
  constructor(private readonly allocations: AllocationsService) {}

  @Post('rooms/:id/select')
  @HttpCode(201)
  select(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) roomId: string, @Body() dto: SelectRoomDto) {
    return this.allocations.select(user, roomId, dto);
  }

  @Get('allocations/me/history')
  history(@CurrentUser() user: AuthUser) {
    return this.allocations.history(user.id);
  }

  @Get('allocations/me')
  async mine(@CurrentUser() user: AuthUser) {
    return { allocation: await this.allocations.mine(user.id) };
  }
}
