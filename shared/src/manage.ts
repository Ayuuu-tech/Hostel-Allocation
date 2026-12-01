import type { RoomStatus, WindowStatus } from './enums';

/** A room's status always follows from its occupancy, unless it is flagged for maintenance. */
export function deriveRoomStatus(occupancy: number, capacity: number, maintenance: boolean): RoomStatus {
  if (maintenance) return 'maintenance';
  if (occupancy <= 0) return 'available';
  return occupancy >= capacity ? 'full' : 'partial';
}

export interface EligibilityRuleView {
  id: string;
  hostelId: string;
  stream: string | null;
  year: number | null;
  batch: string | null;
  createdAt: string;
  createdBy: { id: string; name: string };
}

export interface AllocationWindowView {
  id: string;
  hostelId: string;
  /** Stored status. */
  status: WindowStatus;
  /** What is true right now, taking the clock into account (a scheduled window past its start is open). */
  effectiveStatus: WindowStatus;
  startAt: string;
  endAt: string;
}

export interface OccupancyBucket {
  rooms: number;
  beds: number;
  occupied: number;
}

export interface OccupancyReport {
  hostelId: string;
  totals: OccupancyBucket & { free: number; maintenanceRooms: number; maintenanceBeds: number };
  byFloor: (OccupancyBucket & { floor: number })[];
  byType: (OccupancyBucket & { type: string })[];
  residents: { allocationId: string; roomId: string; roomNumber: string; studentId: string; name: string; rollNo: string | null; allocatedAt: string }[];
  /** Shared rooms, worst fit first: how well the people in each get on (scores only, never answers). */
  harmony: RoomHarmony[];
}

export interface RoomHarmony {
  roomId: string;
  roomNumber: string;
  occupants: number;
  /** Occupants who filled in their lifestyle preferences. */
  profiled: number;
  /** Average match between them; null when fewer than two have preferences. */
  score: number | null;
  /** One of them has a must-have the other doesn't meet. */
  notAMatch: boolean;
  /** Residents' own ratings of living together (1–5), from the roommate feedback. */
  rating: number | null;
  ratings: number;
  /** Anonymous comments from that feedback, newest first. */
  comments: string[];
}
