import type { AllocationStatus, SwapStatus } from './enums';
import type { AllocationWindowView } from './manage';
import type { HostelSummary, RoomView } from './registration';

/** Machine-readable reasons a room selection was refused (sent as `code` in the error body). */
export const SELECTION_ERRORS = Object.freeze({
  ROOM_FULL: 'ROOM_FULL',
  ROOM_MAINTENANCE: 'ROOM_MAINTENANCE',
  ALREADY_ALLOCATED: 'ALREADY_ALLOCATED',
  WINDOW_CLOSED: 'WINDOW_CLOSED',
} as const);
export type SelectionError = keyof typeof SELECTION_ERRORS;

export interface AllocationView {
  id: string;
  status: AllocationStatus;
  allocatedAt: string;
  room: Pick<RoomView, 'id' | 'floor' | 'roomNumber' | 'type' | 'capacity' | 'currentOccupancy'>;
  hostel: Pick<HostelSummary, 'id' | 'code' | 'name'>;
}

// ---- Socket.io (namespace /live) -----------------------------------------------

export const LIVE_NAMESPACE = '/live';

export interface RoomUpdatedEvent {
  hostelId: string;
  room: RoomView | null; // null when the room was deleted
  roomId: string;
  bedsAvailable: number;
}

export interface WindowUpdatedEvent {
  hostelId: string;
  window: AllocationWindowView;
}

/** Sent privately to the students involved in a swap (and to admins) whenever it changes. */
export interface SwapUpdatedEvent {
  swapId: string;
  status: SwapStatus;
}

export interface ServerToClientEvents {
  'room:updated': (e: RoomUpdatedEvent) => void;
  'window:updated': (e: WindowUpdatedEvent) => void;
  'swap:updated': (e: SwapUpdatedEvent) => void;
  /** Sent privately when a student's allocation changes outside live selection (e.g. the preference batch). */
  'allocation:updated': (e: { source: 'preference_batch' | 'bulk_upload' | 'bulk_undo' | 'group_booking' }) => void;
  /** Roommate requests and groups changed for this student. */
  'roommate:updated': () => void;
  /** To the student who raised it and the wardens of that hostel. */
  'complaint:updated': (e: { complaintId: string; status: string }) => void;
  /** A notice was posted, changed or removed. Everyone refetches; the API decides who may see it. */
  'notice:updated': () => void;
  /** A leave request changed: to the student and the wardens of the hostel. */
  'leave:updated': (e: { leaveId: string; status: string }) => void;
}

export type SubscribeAck = { ok: true } | { ok: false; error: string };

export interface ClientToServerEvents {
  'hostel:subscribe': (hostelId: string, ack: (r: SubscribeAck) => void) => void;
  'hostel:unsubscribe': (hostelId: string) => void;
}
