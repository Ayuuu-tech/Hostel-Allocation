import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { CreateSwapDto, ListSwapsDto, RejectSwapDto, ResolveSwapDto } from './dto/swap.dto';
import { SwapsService } from './swaps.service';

@Roles('student')
@Controller('swaps')
export class SwapsController {
  constructor(private readonly swaps: SwapsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSwapDto) {
    return this.swaps.create(user, dto);
  }

  /** Requests I raised, plus exchanges where I am the other student. */
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.swaps.mine(user.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.swaps.cancel(user, id);
  }
}

/** The decision queue. Admins: everything. Wardens: requests in their hostels (see SwapsService.list). */
@Roles('admin', 'warden')
@Controller('manage/swaps')
export class StaffSwapsController {
  constructor(private readonly swaps: SwapsService) {}

  @Get()
  list(@CurrentUser() viewer: AuthUser, @Query() q: ListSwapsDto) {
    return this.swaps.list(viewer, q);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() staff: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveSwapDto) {
    return this.swaps.approve(staff, id, dto.remarks);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@CurrentUser() staff: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectSwapDto) {
    return this.swaps.reject(staff, id, dto.remarks);
  }
}
