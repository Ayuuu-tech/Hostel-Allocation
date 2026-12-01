/** Notices and leave / gate passes. */

export interface NoticeView {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  urgent: boolean;
  /** null = every hostel. */
  hostel: { id: string; code: string; name: string } | null;
  author: { id: string; name: string; role: string };
  createdAt: string;
  expiresAt: string | null;
  /** For the person reading: have they seen it? */
  read: boolean;
  /** Staff only: how many students opened it. */
  readCount?: number;
  canEdit: boolean;
}

export const LEAVE_TYPES = [
  { value: 'day_out', label: 'Day out', hint: 'Out and back the same day' },
  { value: 'night_out', label: 'Night out', hint: 'Staying out one or more nights' },
  { value: 'home', label: 'Going home', hint: 'Travelling home' },
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number]['value'];

export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'out', 'returned'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: 'Waiting for warden',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  out: 'Out of hostel',
  returned: 'Returned',
};

/** Longest leave a student can ask for in one request. */
export const LEAVE_MAX_DAYS = 60;

export interface LeaveView {
  id: string;
  type: LeaveType;
  destination: string;
  reason: string;
  contactPhone: string;
  fromAt: string;
  toAt: string;
  status: LeaveStatus;
  /** Shown at the gate. Only meaningful once approved. */
  passCode: string;
  remarks: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  checkedOutAt: string | null;
  checkedInAt: string | null;
  createdAt: string;
  /** Out past the return time. */
  overdue: boolean;
  student: { id: string; name: string; rollNo: string | null; phone: string | null; guardianPhone: string | null };
  hostel: { id: string; code: string; name: string };
  roomNumber: string | null;
}

export interface LeaveSummary {
  pending: number;
  approved: number;
  out: number;
  overdue: number;
}
