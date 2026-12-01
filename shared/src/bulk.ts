/** Bulk allocation: a warden uploads a CSV of students and each gets a room automatically. */

export const BULK_MAX_ROWS = 500;

/** Columns of the template. Only email or roll_no is required; the rest are optional. */
export const BULK_COLUMNS = ['email', 'roll_no', 'name', 'hostel', 'room', 'group', 'gender', 'year', 'stream', 'batch'] as const;
export type BulkColumn = (typeof BULK_COLUMNS)[number];

/** Why a row could not be allocated. */
export type BulkErrorCode =
  | 'missing_identifier'
  | 'duplicate_row'
  | 'no_account'
  | 'invalid_new_account'
  | 'not_student'
  | 'inactive'
  | 'profile_incomplete'
  | 'already_allocated'
  | 'unknown_hostel'
  | 'hostel_not_managed'
  | 'not_eligible'
  | 'room_not_found'
  | 'room_unavailable'
  | 'no_capacity';

export interface BulkRowResult {
  /** Line in the uploaded file (the header is line 1). */
  line: number;
  email: string | null;
  rollNo: string | null;
  name: string | null;
  group: string | null;
  outcome: 'allocated' | 'error';
  hostel: { id: string; code: string; name: string } | null;
  roomNumber: string | null;
  /** The account is created by this upload (Part B: "create missing accounts"). */
  newAccount: boolean;
  error: { code: BulkErrorCode; message: string } | null;
  /** Placed, but not exactly as asked (e.g. a group split across rooms). */
  warning: string | null;
  /** With roommate matching: fit with the people already in (or placed in) the room. */
  match: { score: number | null; notAMatch: boolean } | null;
}

export interface BulkCounts {
  total: number;
  allocated: number;
  errors: number;
  warnings: number;
  newAccounts: number;
}

export interface BulkBatchView {
  id: string;
  fileName: string | null;
  createdAt: string;
  createdBy: { id: string; name: string };
  total: number;
  allocated: number;
  errors: number;
  newAccounts: number;
  undoneAt: string | null;
  undoneBy: { id: string; name: string } | null;
  /** Allocations from this batch that are still active (what an undo would remove). */
  activeAllocations: number;
}

export interface BulkResult {
  dryRun: boolean;
  batch: BulkBatchView | null;
  counts: BulkCounts;
  rows: BulkRowResult[];
}

export interface BulkUndoResult {
  batch: BulkBatchView;
  /** Allocations ended by the undo. */
  removed: number;
  /** Students who had already moved or been vacated since; left as they are. */
  skipped: number;
}
