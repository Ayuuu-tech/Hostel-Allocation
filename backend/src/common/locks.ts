import { NotFoundException } from '@nestjs/common';
import { Prisma, Room } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Row locks (SELECT ... FOR UPDATE) that serialize writers touching the same hostel or room.
 * Room selection in Phase 5 takes the same room lock, so maintenance flags, type changes and
 * bookings can never interleave.
 */
export async function lockHostel(tx: Tx, hostelId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM hostels WHERE id = ${hostelId}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('Hostel not found');
}

export async function lockRoom(tx: Tx, roomId: string): Promise<Room> {
  const rows = await tx.$queryRaw<Room[]>`SELECT * FROM rooms WHERE id = ${roomId}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('Room not found');
  return rows[0];
}

/**
 * Locks several rooms. Always in id order, so two transactions that need the same pair of
 * rooms (e.g. two swaps) can't deadlock by locking them in opposite orders.
 */
export async function lockRooms(tx: Tx, roomIds: string[]): Promise<Map<string, Room>> {
  const locked = new Map<string, Room>();
  for (const id of [...new Set(roomIds)].sort()) locked.set(id, await lockRoom(tx, id));
  return locked;
}

/** Recomputes a hostel's total capacity from its rooms. Call with the hostel row locked. */
export function syncHostelCapacity(tx: Tx, hostelId: string) {
  return tx.$executeRaw`
    UPDATE hostels SET "totalCapacity" = (SELECT COALESCE(SUM(capacity), 0) FROM rooms WHERE "hostelId" = ${hostelId}::uuid),
                       "updatedAt" = now()
    WHERE id = ${hostelId}::uuid`;
}
