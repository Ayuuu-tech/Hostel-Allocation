import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { deriveRoomStatus, ROOM_CAPACITY, RoomView } from '@haas/shared';
import { Prisma, Room } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { lockHostel, lockRoom, syncHostelCapacity } from '../common/locks';
import { LiveGateway } from '../live/live.gateway';
import { ROOM_SELECT } from '../hostels/room-select';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRoomDto, MaintenanceDto, UpdateRoomDto } from './dto/room.dto';

const snapshot = (r: Pick<Room, 'floor' | 'roomNumber' | 'type' | 'capacity' | 'currentOccupancy' | 'status'>) => ({
  floor: r.floor,
  roomNumber: r.roomNumber,
  type: r.type,
  capacity: r.capacity,
  currentOccupancy: r.currentOccupancy,
  status: r.status,
});

const duplicateNumber = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  private async notify<T extends { id: string; hostelId: string }>(room: T) {
    await this.live.roomChanged(room.hostelId, room.id);
    return room;
  }

  /** The hostel a room belongs to, for the access check that must run before any change. */
  async hostelOf(roomId: string) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { hostelId: true } });
    if (!room) throw new NotFoundException('Room not found');
    return room.hostelId;
  }

  async create(actorId: string, hostelId: string, dto: CreateRoomDto): Promise<RoomView> {
    try {
      return await this.notify(await this.prisma.$transaction(async (tx) => {
        await lockHostel(tx, hostelId);
        const room = await tx.room.create({
          data: { hostelId, floor: dto.floor, roomNumber: dto.roomNumber, type: dto.type, capacity: ROOM_CAPACITY[dto.type] },
          select: ROOM_SELECT,
        });
        await syncHostelCapacity(tx, hostelId);
        await this.audit.log({ actorId, action: 'room.create', entityType: 'Room', entityId: room.id, after: { hostelId, ...snapshot(room) } }, tx);
        return room;
      }));
    } catch (e) {
      if (duplicateNumber(e)) throw new ConflictException(`Room ${dto.roomNumber} already exists in this hostel`);
      throw e;
    }
  }

  async update(actorId: string, roomId: string, dto: UpdateRoomDto): Promise<RoomView> {
    const hostelId = await this.hostelOf(roomId);
    try {
      return await this.notify(await this.prisma.$transaction(async (tx) => {
        await lockHostel(tx, hostelId);
        const room = await lockRoom(tx, roomId);
        const capacity = dto.type ? ROOM_CAPACITY[dto.type] : room.capacity;
        if (capacity < room.currentOccupancy) {
          throw new ConflictException(
            `Room has ${room.currentOccupancy} residents; a ${dto.type} room only holds ${capacity}. Move residents first.`,
          );
        }
        const updated = await tx.room.update({
          where: { id: roomId },
          data: {
            floor: dto.floor,
            roomNumber: dto.roomNumber,
            type: dto.type,
            capacity,
            status: deriveRoomStatus(room.currentOccupancy, capacity, room.status === 'maintenance'),
          },
          select: ROOM_SELECT,
        });
        await syncHostelCapacity(tx, hostelId);
        await this.audit.log(
          { actorId, action: 'room.update', entityType: 'Room', entityId: roomId, before: snapshot(room), after: snapshot(updated) },
          tx,
        );
        return updated;
      }));
    } catch (e) {
      if (duplicateNumber(e)) throw new ConflictException(`Room ${dto.roomNumber} already exists in this hostel`);
      throw e;
    }
  }

  /** Flagging blocks new allocations; current residents stay. Clearing restores the occupancy-based status. */
  async setMaintenance(actorId: string, roomId: string, dto: MaintenanceDto): Promise<RoomView> {
    return this.notify(await this.prisma.$transaction(async (tx) => {
      const room = await lockRoom(tx, roomId);
      const status = deriveRoomStatus(room.currentOccupancy, room.capacity, dto.maintenance);
      if (status === room.status) return tx.room.findUniqueOrThrow({ where: { id: roomId }, select: ROOM_SELECT });
      const updated = await tx.room.update({ where: { id: roomId }, data: { status }, select: ROOM_SELECT });
      await this.audit.log(
        {
          actorId,
          action: dto.maintenance ? 'room.maintenance_on' : 'room.maintenance_off',
          entityType: 'Room',
          entityId: roomId,
          before: { status: room.status },
          after: { status, reason: dto.reason ?? null, residents: room.currentOccupancy },
        },
        tx,
      );
      return updated;
    }));
  }

  async remove(actorId: string, roomId: string) {
    const hostelId = await this.hostelOf(roomId);
    await this.prisma.$transaction(async (tx) => {
      await lockHostel(tx, hostelId);
      const room = await lockRoom(tx, roomId);
      if (room.currentOccupancy > 0) throw new ConflictException('Room is occupied. Move residents before deleting it.');
      if (await tx.allocation.count({ where: { roomId } })) {
        throw new ConflictException('Room has allocation history and cannot be deleted. Flag it for maintenance instead.');
      }
      await tx.room.delete({ where: { id: roomId } });
      await syncHostelCapacity(tx, hostelId);
      await this.audit.log({ actorId, action: 'room.delete', entityType: 'Room', entityId: roomId, before: { hostelId, ...snapshot(room) } }, tx);
    });
    await this.live.roomChanged(hostelId, roomId); // room: null tells viewers to drop it
  }
}
