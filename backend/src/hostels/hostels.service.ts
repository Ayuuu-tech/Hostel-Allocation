import { Injectable, NotFoundException } from '@nestjs/common';
import { HostelSummary, RoomView } from '@haas/shared';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { ListRoomsDto } from './dto/list-rooms.dto';
import { ROOM_SELECT } from './room-select';
import { WindowsService } from '../windows/windows.service';
import { HostelAccessService } from './hostel-access.service';

@Injectable()
export class HostelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly windows: WindowsService,
  ) {}

  list(user: AuthUser): Promise<HostelSummary[]> {
    return this.access.hostelWhere(user).then((where) => this.summarize(where));
  }

  async get(user: AuthUser, hostelId: string): Promise<HostelSummary> {
    await this.access.assertCanAccess(user, hostelId);
    const [summary] = await this.summarize({ id: hostelId });
    return summary;
  }

  private async summarize(where: Prisma.HostelWhereInput): Promise<HostelSummary[]> {
    const hostels = await this.prisma.hostel.findMany({ where, orderBy: { name: 'asc' } });
    const stats = await this.prisma.room.groupBy({
      by: ['hostelId'],
      where: { hostelId: { in: hostels.map((h) => h.id) } },
      _count: { _all: true },
    });
    const free = await this.prisma.room.groupBy({
      by: ['hostelId'],
      where: { hostelId: { in: hostels.map((h) => h.id) }, status: { in: ['available', 'partial'] } },
      _sum: { capacity: true, currentOccupancy: true },
    });
    const windows = await this.windows.currentByHostel(hostels.map((h) => h.id));
    return hostels.map((h) => {
      const f = free.find((x) => x.hostelId === h.id)?._sum;
      const w = windows.get(h.id);
      return {
        id: h.id,
        code: h.code,
        name: h.name,
        gender: h.gender,
        totalCapacity: h.totalCapacity,
        tourAssetUrl: h.tourAssetUrl,
        rooms: stats.find((x) => x.hostelId === h.id)?._count._all ?? 0,
        bedsAvailable: (f?.capacity ?? 0) - (f?.currentOccupancy ?? 0),
        window: w ? { status: w.effectiveStatus, startAt: w.startAt, endAt: w.endAt } : null,
      };
    });
  }

  async rooms(user: AuthUser, hostelId: string, q: ListRoomsDto): Promise<RoomView[]> {
    await this.access.assertCanAccess(user, hostelId);
    return this.prisma.room.findMany({
      where: {
        hostelId,
        floor: q.floor,
        type: q.type,
        ...(q.available && { status: { in: ['available', 'partial'] } }),
      },
      select: ROOM_SELECT,
      orderBy: [{ floor: 'asc' }, { roomNumber: 'asc' }],
    });
  }

  async room(user: AuthUser, roomId: string): Promise<RoomView> {
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: ROOM_SELECT });
    if (!room) throw new NotFoundException('Room not found');
    await this.access.assertCanAccess(user, room.hostelId);
    return room;
  }
}
