import type { SwapStatus } from './enums';

interface SwapParty {
  id: string;
  name: string;
  rollNo: string | null;
}

interface SwapRoom {
  id: string;
  roomNumber: string;
  floor: number;
  hostel: { id: string; code: string; name: string };
}

/** A swap is either a move to a room with a free bed, or an exchange of rooms with another student. */
export interface SwapView {
  id: string;
  kind: 'move' | 'exchange';
  status: SwapStatus;
  reason: string;
  requester: SwapParty;
  requesterRoom: SwapRoom;
  targetRoom: SwapRoom | null;
  targetStudent: (SwapParty & { room: SwapRoom | null }) | null;
  /** The staff member (admin or warden) who decided it. */
  admin: { id: string; name: string } | null;
  adminRemarks: string | null;
  /** Staff lists only: whether the viewer may approve/reject (wardens: every room is in their hostels). */
  canDecide?: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuditLogView {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actor: { id: string; name: string; role: string } | null;
  beforeState: unknown;
  afterState: unknown;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
