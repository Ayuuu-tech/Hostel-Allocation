import { Prisma } from '@prisma/client';

/** The public shape of a room (RoomView). Kept in its own file so any module can import it without cycles. */
export const ROOM_SELECT = {
  id: true,
  hostelId: true,
  floor: true,
  roomNumber: true,
  type: true,
  capacity: true,
  currentOccupancy: true,
  status: true,
  tourAssetUrl: true,
} as const satisfies Prisma.RoomSelect;
