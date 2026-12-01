import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { AssignDto, VacateDto } from './dto/override.dto';
import { OverridesService } from './overrides.service';

@Controller('manage/allocations')
export class OverridesController {
  constructor(private readonly overrides: OverridesService) {}

  @Roles('warden', 'admin')
  @Post(':id/vacate')
  @HttpCode(200)
  async vacate(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VacateDto) {
    await this.overrides.vacate(actor, id, dto.reason);
    return { ok: true };
  }

  @Roles('admin')
  @Post('assign')
  assign(@CurrentUser() actor: AuthUser, @Body() dto: AssignDto) {
    return this.overrides.assign(actor, dto);
  }
}
