import { ConflictException } from '@nestjs/common';
import { deriveRoomStatus } from '@haas/shared';
import { Allocation, AllocationStatus, Prisma, Room } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * The only places that change room occupancy outside live selection. Callers must hold the
 * room's row lock (lockRoom / lockRooms) and pass the locked row; `room` is updated in place
 * so several operations in one transaction see each other's effect.
 */
export async function placeStudent(tx: Tx, studentId: string, room: Room, opts: { allowMaintenance?: boolean; batchId?: string } = {}) {
  if (room.status === 'maintenance' && !opts.allowMaintenance) {
    throw new ConflictException(`Room ${room.roomNumber} is under maintenance`);
  }
  if (room.currentOccupancy >= room.capacity) throw new ConflictException(`Room ${room.roomNumber} has no free bed`);
  const allocation = await tx.allocation.create({ data: { studentId, roomId: room.id, hostelId: room.hostelId, batchId: opts.batchId } });
  await setOccupancy(tx, room, room.currentOccupancy + 1);
  return allocation;
}

export async function endAllocation(tx: Tx, allocation: Allocation, room: Room, status: Exclude<AllocationStatus, 'active'>) {
  const ended = await tx.allocation.update({ where: { id: allocation.id }, data: { status, vacatedAt: new Date() } });
  await setOccupancy(tx, room, room.currentOccupancy - 1);
  return ended;
}

async function setOccupancy(tx: Tx, room: Room, occupancy: number) {
  const status = deriveRoomStatus(occupancy, room.capacity, room.status === 'maintenance');
  await tx.room.update({ where: { id: room.id }, data: { currentOccupancy: occupancy, status } });
  room.currentOccupancy = occupancy;
  room.status = status;
}

export const roomSnapshot = (r: Room) => ({ roomId: r.id, roomNumber: r.roomNumber, currentOccupancy: r.currentOccupancy, status: r.status });
