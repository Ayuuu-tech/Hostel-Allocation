import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { ListRoomsDto } from './dto/list-rooms.dto';
import { HostelsService } from './hostels.service';

// Open to every active role; HostelAccessService scopes results per user (gender, eligibility, assignment).
@Controller()
export class HostelsController {
  constructor(private readonly hostels: HostelsService) {}

  @Get('hostels')
  list(@CurrentUser() user: AuthUser) {
    return this.hostels.list(user);
  }

  @Get('hostels/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.hostels.get(user, id);
  }

  @Get('hostels/:id/rooms')
  rooms(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: ListRoomsDto) {
    return this.hostels.rooms(user, id, q);
  }

  @Get('rooms/:id')
  room(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.hostels.room(user, id);
  }
}
