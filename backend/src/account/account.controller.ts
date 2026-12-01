import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { AccountService } from './account.service';
import { ChangePasswordDto, PasswordConfirmDto, TotpCodeDto, UpdateAccountDto } from './dto/account.dto';

/** Any signed-in, active user: their own profile, password, sessions and sign-in security. */
@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.account.get(u);
  }

  @Patch()
  update(@CurrentUser() u: AuthUser, @Body() dto: UpdateAccountDto) {
    return this.account.update(u, dto);
  }

  @Post('password')
  @HttpCode(200)
  changePassword(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.account.changePassword(u, dto);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  revokeOthers(@CurrentUser() u: AuthUser) {
    return this.account.revokeOtherSessions(u);
  }

  @Delete('sessions/:id')
  revokeSession(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.account.revokeSession(u, id);
  }

  @Delete('devices/:id')
  forgetDevice(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.account.forgetDevice(u, id);
  }

  @Post('authenticator/setup')
  @HttpCode(200)
  totpSetup(@CurrentUser() u: AuthUser) {
    return this.account.totpSetup(u);
  }

  @Post('authenticator/enable')
  @HttpCode(200)
  totpEnable(@CurrentUser() u: AuthUser, @Body() dto: TotpCodeDto) {
    return this.account.totpEnable(u, dto.code);
  }

  @Post('authenticator/disable')
  @HttpCode(200)
  totpDisable(@CurrentUser() u: AuthUser, @Body() dto: PasswordConfirmDto) {
    return this.account.totpDisable(u, dto.password);
  }
}
