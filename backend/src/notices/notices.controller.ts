import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { NoticeDto, NoticesService } from './notices.service';

@Controller('notices')
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.notices.list(u);
  }

  @Get('unread-count')
  unread(@CurrentUser() u: AuthUser) {
    return this.notices.unreadCount(u);
  }

  @Post('read')
  @HttpCode(200)
  read(@CurrentUser() u: AuthUser) {
    return this.notices.markAllRead(u);
  }

  @Roles('warden', 'admin')
  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: NoticeDto) {
    return this.notices.create(u, dto);
  }

  @Roles('warden', 'admin')
  @Put(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoticeDto) {
    return this.notices.update(u, id, dto);
  }

  @Roles('warden', 'admin')
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.notices.remove(u, id);
  }
}
