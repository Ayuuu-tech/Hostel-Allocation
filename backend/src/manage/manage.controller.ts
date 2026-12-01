import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { WindowsService } from '../windows/windows.service';
import { CreateRoomDto, MaintenanceDto, UpdateRoomDto } from './dto/room.dto';
import { CreateRuleDto } from './dto/rule.dto';
import { CreateWindowDto } from './dto/window.dto';
import { OccupancyService } from './occupancy.service';
import { RoomsService } from './rooms.service';
import { RulesService } from './rules.service';

/**
 * Hostel management for wardens (their assigned hostels only) and admins (all hostels).
 * Every handler runs HostelAccessService.assertCanAccess before touching data.
 */
@Roles('warden', 'admin')
@Controller('manage')
export class ManageController {
  constructor(
    private readonly access: HostelAccessService,
    private readonly rules: RulesService,
    private readonly rooms: RoomsService,
    private readonly windows: WindowsService,
    private readonly occupancy: OccupancyService,
  ) {}

  // ---- occupancy
  @Get('hostels/:hostelId/occupancy')
  async getOccupancy(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string) {
    await this.access.assertCanAccess(u, hostelId);
    return this.occupancy.report(hostelId);
  }

  // ---- eligibility rules
  @Get('hostels/:hostelId/rules')
  async listRules(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string) {
    await this.access.assertCanAccess(u, hostelId);
    return this.rules.list(hostelId);
  }

  @Post('hostels/:hostelId/rules')
  async createRule(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string, @Body() dto: CreateRuleDto) {
    await this.access.assertCanAccess(u, hostelId);
    return this.rules.create(u.id, hostelId, dto);
  }

  @Delete('hostels/:hostelId/rules/:ruleId')
  @HttpCode(204)
  async deleteRule(
    @CurrentUser() u: AuthUser,
    @Param('hostelId', ParseUUIDPipe) hostelId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
  ) {
    await this.access.assertCanAccess(u, hostelId);
    await this.rules.remove(u.id, hostelId, ruleId);
  }

  // ---- rooms
  @Post('hostels/:hostelId/rooms')
  async createRoom(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string, @Body() dto: CreateRoomDto) {
    await this.access.assertCanAccess(u, hostelId);
    return this.rooms.create(u.id, hostelId, dto);
  }

  @Patch('rooms/:roomId')
  async updateRoom(@CurrentUser() u: AuthUser, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() dto: UpdateRoomDto) {
    await this.access.assertCanAccess(u, await this.rooms.hostelOf(roomId));
    return this.rooms.update(u.id, roomId, dto);
  }

  @Patch('rooms/:roomId/maintenance')
  async setMaintenance(@CurrentUser() u: AuthUser, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() dto: MaintenanceDto) {
    await this.access.assertCanAccess(u, await this.rooms.hostelOf(roomId));
    return this.rooms.setMaintenance(u.id, roomId, dto);
  }

  @Delete('rooms/:roomId')
  @HttpCode(204)
  async deleteRoom(@CurrentUser() u: AuthUser, @Param('roomId', ParseUUIDPipe) roomId: string) {
    await this.access.assertCanAccess(u, await this.rooms.hostelOf(roomId));
    await this.rooms.remove(u.id, roomId);
  }

  // ---- allocation windows
  @Get('hostels/:hostelId/windows')
  async listWindows(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string) {
    await this.access.assertCanAccess(u, hostelId);
    return this.windows.list(hostelId);
  }

  @Post('hostels/:hostelId/windows')
  async createWindow(@CurrentUser() u: AuthUser, @Param('hostelId', ParseUUIDPipe) hostelId: string, @Body() dto: CreateWindowDto) {
    await this.access.assertCanAccess(u, hostelId);
    return this.windows.create(u.id, hostelId, dto.startAt, dto.endAt);
  }

  @Post('hostels/:hostelId/windows/:windowId/open')
  @HttpCode(200)
  async openWindow(
    @CurrentUser() u: AuthUser,
    @Param('hostelId', ParseUUIDPipe) hostelId: string,
    @Param('windowId', ParseUUIDPipe) windowId: string,
  ) {
    await this.access.assertCanAccess(u, hostelId);
    return this.windows.open(u.id, hostelId, windowId);
  }

  @Post('hostels/:hostelId/windows/:windowId/close')
  @HttpCode(200)
  async closeWindow(
    @CurrentUser() u: AuthUser,
    @Param('hostelId', ParseUUIDPipe) hostelId: string,
    @Param('windowId', ParseUUIDPipe) windowId: string,
  ) {
    await this.access.assertCanAccess(u, hostelId);
    return this.windows.close(u.id, hostelId, windowId);
  }
}
