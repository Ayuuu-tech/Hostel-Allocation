import { Body, Controller, Delete, Get, HttpCode, Post, Put } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { AllocationRunsService } from './allocation-runs.service';
import { SubmitPreferenceDto } from './dto/preference.dto';
import { PreferencesService } from './preferences.service';

@Roles('student')
@Controller('preferences')
export class PreferencesController {
  constructor(private readonly prefs: PreferencesService) {}

  @Get('me')
  async mine(@CurrentUser() user: AuthUser) {
    return { preference: await this.prefs.mine(user.id) };
  }

  @Put('me')
  submit(@CurrentUser() user: AuthUser, @Body() dto: SubmitPreferenceDto) {
    return this.prefs.submit(user, dto.rankedHostelIds);
  }

  @Delete('me')
  withdraw(@CurrentUser() user: AuthUser) {
    return this.prefs.withdraw(user);
  }
}

class RunOptionsDto {
  /** Place students with compatible roommates (lifestyle preferences) where possible. */
  @IsOptional()
  @IsBoolean()
  matchRoommates?: boolean;
}

@Roles('admin')
@Controller('admin/allocation-runs')
export class AllocationRunsController {
  constructor(private readonly runs: AllocationRunsService) {}

  @Get()
  overview() {
    return this.runs.overview();
  }

  @Post('preview')
  @HttpCode(200)
  preview(@Body() dto: RunOptionsDto) {
    return this.runs.preview(dto);
  }

  @Post()
  run(@CurrentUser() actor: AuthUser, @Body() dto: RunOptionsDto) {
    return this.runs.run(actor, dto);
  }
}
