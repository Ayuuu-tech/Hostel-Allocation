import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UPLOAD_LIMITS } from '@haas/shared';
import { memoryStorage } from 'multer';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ComplaintsService } from './complaints.service';
import { ChangeStatusDto, CommentDto, CreateComplaintDto, ListComplaintsDto } from './dto/complaint.dto';

const photoUpload = FileInterceptor('photo', { storage: memoryStorage(), limits: { fileSize: (UPLOAD_LIMITS.photoMb + 1) * 1024 * 1024, files: 1 } });

@Roles('student')
@Controller('complaints')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  /** multipart/form-data: category, subject, description, optional photo. */
  @Post()
  @UseInterceptors(photoUpload)
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateComplaintDto, @UploadedFile() photo?: Express.Multer.File) {
    return this.complaints.create(u, dto, photo);
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.complaints.mine(u);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.complaints.get(u, id);
  }

  @Post(':id/comments')
  @HttpCode(200)
  comment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto) {
    return this.complaints.comment(u, id, dto.message);
  }

  /** Students: confirm a resolved ticket (closed) or say it isn't fixed (reopened). */
  @Post(':id/status')
  @HttpCode(200)
  status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeStatusDto) {
    return this.complaints.changeStatus(u, id, dto.status, dto.message);
  }
}

@Roles('warden', 'admin')
@Controller('manage/complaints')
export class StaffComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ListComplaintsDto) {
    return this.complaints.list(u, q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.complaints.get(u, id);
  }

  @Post(':id/comments')
  @HttpCode(200)
  comment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto) {
    return this.complaints.comment(u, id, dto.message);
  }

  @Post(':id/status')
  @HttpCode(200)
  status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeStatusDto) {
    return this.complaints.changeStatus(u, id, dto.status, dto.message);
  }
}
