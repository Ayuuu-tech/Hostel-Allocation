import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, Delete, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { parseEasyTourzInput, parseStreetViewInput, streetViewEmbedUrl, UPLOAD_LIMITS } from '@haas/shared';
import { memoryStorage } from 'multer';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { ROOM_SELECT } from '../hostels/room-select';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { checkImage } from '../storage/image-check';
import { StorageService } from '../storage/storage.service';
import { TourLinkDto } from './dto/tour-link.dto';

// Multer's own cap is a little above the real limit so oversize files get our clear message.
const upload = FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: (UPLOAD_LIMITS.tourMb + 1) * 1024 * 1024, files: 1 } });

/** 360° panoramas for hostels and rooms. Wardens: their hostels only. */
@Roles('warden', 'admin')
@Controller('manage')
export class ToursController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  private async store(file: Express.Multer.File | undefined, folder: string) {
    const img = checkImage(file, { maxMb: UPLOAD_LIMITS.tourMb, panorama: true });
    return this.storage.put(`tours/${folder}/${randomUUID()}.${img.ext}`, file!.buffer, img.mime);
  }

  /**
   * Turns a pasted Google Maps link into an embed URL. Short links (maps.app.goo.gl) are expanded by
   * following one redirect, and only from Google's own short-link hosts.
   */
  private async linkFrom(input: string) {
    let text = input.trim();
    if (/^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//.test(text)) {
      try {
        const res = await fetch(text, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
        text = res.headers.get('location') ?? text;
      } catch {
        throw new BadRequestException('Could not open that short link. Paste the full Google Maps link instead.');
      }
    }
    const easyTourz = parseEasyTourzInput(text); // e.g. BMU's official virtual tour
    if (easyTourz) return easyTourz;
    const ref = parseStreetViewInput(text);
    if (!ref) {
      throw new BadRequestException(
        'That is not a supported 360° link. Use a Google Maps 360° photo (Share → Copy link, or Embed a map → Copy HTML) or an EasyTourz embed link.',
      );
    }
    return streetViewEmbedUrl(ref);
  }

  @Post('hostels/:id/tour-link')
  @HttpCode(200)
  async linkHostelTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TourLinkDto) {
    const hostel = await this.access.assertCanAccess(u, id);
    const url = await this.linkFrom(dto.url);
    await this.prisma.hostel.update({ where: { id }, data: { tourAssetUrl: url } });
    await this.audit.log({ actorId: u.id, action: 'tour.link', entityType: 'Hostel', entityId: id, before: { tourAssetUrl: hostel.tourAssetUrl }, after: { tourAssetUrl: url } });
    await this.storage.remove(hostel.tourAssetUrl); // deletes an old uploaded file; ignores links
    return { tourAssetUrl: url };
  }

  @Post('rooms/:id/tour-link')
  @HttpCode(200)
  async linkRoomTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TourLinkDto) {
    const room = await this.roomFor(u, id);
    const url = await this.linkFrom(dto.url);
    const sameType = dto.applyToType
      ? await this.prisma.room.findMany({ where: { hostelId: room.hostelId, type: room.type, tourAssetUrl: null, id: { not: id } }, select: { id: true } })
      : [];
    const ids = [id, ...sameType.map((r) => r.id)];
    await this.prisma.room.updateMany({ where: { id: { in: ids } }, data: { tourAssetUrl: url } });
    await this.audit.log({
      actorId: u.id,
      action: 'tour.link',
      entityType: 'Room',
      entityId: id,
      before: { tourAssetUrl: room.tourAssetUrl },
      after: { tourAssetUrl: url, alsoAppliedTo: sameType.map((r) => r.id) },
    });
    await this.storage.remove(room.tourAssetUrl);
    for (const rid of ids) await this.live.roomChanged(room.hostelId, rid);
    return { tourAssetUrl: url, roomsUpdated: ids.length };
  }

  @Post('hostels/:id/tour')
  @UseInterceptors(upload)
  async uploadHostelTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    const hostel = await this.access.assertCanAccess(u, id);
    const url = await this.store(file, `hostels/${id}`);
    await this.prisma.hostel.update({ where: { id }, data: { tourAssetUrl: url } });
    await this.audit.log({ actorId: u.id, action: 'tour.upload', entityType: 'Hostel', entityId: id, before: { tourAssetUrl: hostel.tourAssetUrl }, after: { tourAssetUrl: url } });
    await this.storage.remove(hostel.tourAssetUrl);
    return { tourAssetUrl: url };
  }

  @Delete('hostels/:id/tour')
  @HttpCode(204)
  async removeHostelTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const hostel = await this.access.assertCanAccess(u, id);
    if (!hostel.tourAssetUrl) throw new NotFoundException('This hostel has no 360° tour');
    await this.prisma.hostel.update({ where: { id }, data: { tourAssetUrl: null } });
    await this.audit.log({ actorId: u.id, action: 'tour.remove', entityType: 'Hostel', entityId: id, before: { tourAssetUrl: hostel.tourAssetUrl } });
    await this.storage.remove(hostel.tourAssetUrl);
  }

  private async roomFor(u: AuthUser, id: string) {
    const room = await this.prisma.room.findUnique({ where: { id } });
    if (!room) throw new NotFoundException('Room not found');
    await this.access.assertCanAccess(u, room.hostelId);
    return room;
  }

  @Post('rooms/:id/tour')
  @UseInterceptors(upload)
  async uploadRoomTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Express.Multer.File) {
    const room = await this.roomFor(u, id);
    const url = await this.store(file, `rooms/${id}`);
    const updated = await this.prisma.room.update({ where: { id }, data: { tourAssetUrl: url }, select: ROOM_SELECT });
    await this.audit.log({ actorId: u.id, action: 'tour.upload', entityType: 'Room', entityId: id, before: { tourAssetUrl: room.tourAssetUrl }, after: { tourAssetUrl: url } });
    await this.storage.remove(room.tourAssetUrl);
    await this.live.roomChanged(room.hostelId, id);
    return updated;
  }

  @Delete('rooms/:id/tour')
  @HttpCode(204)
  async removeRoomTour(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const room = await this.roomFor(u, id);
    if (!room.tourAssetUrl) throw new NotFoundException('This room has no 360° tour');
    await this.prisma.room.update({ where: { id }, data: { tourAssetUrl: null } });
    await this.audit.log({ actorId: u.id, action: 'tour.remove', entityType: 'Room', entityId: id, before: { tourAssetUrl: room.tourAssetUrl } });
    await this.storage.remove(room.tourAssetUrl);
    await this.live.roomChanged(room.hostelId, id);
  }
}
