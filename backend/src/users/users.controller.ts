import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ListUsersDto } from './dto/list-users.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { UsersService } from './users.service';

@Roles('admin')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@Query() query: ListUsersDto) {
    return this.users.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Patch(':id/status')
  updateStatus(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStatusDto) {
    return this.users.updateStatus(actor.id, id, dto);
  }

  /** For when the sign-up email never arrived: the office confirms the address by hand. */
  @Post(':id/verify-email')
  @HttpCode(200)
  verifyEmail(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.verifyEmail(actor.id, id);
  }

  /** Lost phone: removes the authenticator app so the user falls back to emailed codes. */
  @Post(':id/reset-authenticator')
  @HttpCode(200)
  resetAuthenticator(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.resetAuthenticator(actor.id, id);
  }

  @Post(':id/unlock')
  @HttpCode(200)
  unlock(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.unlock(actor.id, id);
  }
}
