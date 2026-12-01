import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { BulkService } from './bulk.service';
import { BulkUploadDto } from './dto/bulk.dto';

/** Wardens allocate students of their own hostels from a CSV; admins any hostel. */
@Roles('warden', 'admin')
@Controller('manage/bulk-allocations')
export class BulkController {
  constructor(private readonly bulk: BulkService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentUser() u: AuthUser, @Body() dto: BulkUploadDto) {
    return this.bulk.preview(u, dto);
  }

  @Post()
  upload(@CurrentUser() u: AuthUser, @Body() dto: BulkUploadDto) {
    return this.bulk.upload(u, dto);
  }

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.bulk.list(u);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bulk.get(u, id);
  }

  @Post(':id/undo')
  @HttpCode(200)
  undo(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bulk.undo(u, id);
  }
}
