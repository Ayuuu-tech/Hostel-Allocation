import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { AllowPending, CurrentUser, Roles } from '../auth/decorators';
import { AcademicDto } from './dto/academic.dto';
import { ConsentDto } from './dto/consent.dto';
import { RegistrationService } from './registration.service';

@Roles('student')
@AllowPending()
@Controller('registration')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Get()
  state(@CurrentUser() user: AuthUser) {
    return this.registration.state(user);
  }

  @Put('academic')
  academic(@CurrentUser() user: AuthUser, @Body() dto: AcademicDto) {
    return this.registration.saveAcademic(user, dto);
  }

  @Post('consent')
  @HttpCode(200)
  consent(@CurrentUser() user: AuthUser, @Body() _dto: ConsentDto) {
    return this.registration.consent(user);
  }
}
