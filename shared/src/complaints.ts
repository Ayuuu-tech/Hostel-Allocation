import type { ComplaintStatus } from './enums';

export const COMPLAINT_CATEGORIES = Object.freeze([
  { value: 'electrical', label: 'Electrical' },
  { value: 'plumbing', label: 'Plumbing / water' },
  { value: 'furniture', label: 'Furniture' },
  { value: 'cleanliness', label: 'Cleanliness' },
  { value: 'internet', label: 'Internet / Wi-Fi' },
  { value: 'pest', label: 'Pest control' },
  { value: 'security', label: 'Safety / security' },
  { value: 'other', label: 'Other' },
] as const);
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number]['value'];

/** Status changes wardens/admins may make. */
export const STAFF_COMPLAINT_TRANSITIONS: Readonly<Record<ComplaintStatus, readonly ComplaintStatus[]>> = Object.freeze({
  open: ['in_progress', 'resolved', 'closed'],
  in_progress: ['resolved', 'closed'],
  reopened: ['in_progress', 'resolved', 'closed'],
  resolved: ['closed'],
  closed: [],
});

/** Status changes the student who raised the ticket may make: confirm the fix, or say it isn't fixed. */
export const STUDENT_COMPLAINT_TRANSITIONS: Readonly<Record<ComplaintStatus, readonly ComplaintStatus[]>> = Object.freeze({
  open: [],
  in_progress: [],
  reopened: [],
  resolved: ['closed', 'reopened'],
  closed: [],
});

export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  reopened: 'Reopened',
  closed: 'Closed',
};

export interface ComplaintUpdateView {
  id: string;
  author: { id: string; name: string; role: string };
  message: string | null;
  fromStatus: ComplaintStatus | null;
  toStatus: ComplaintStatus | null;
  createdAt: string;
}

export interface ComplaintView {
  id: string;
  category: ComplaintCategory;
  subject: string;
  description: string;
  photoUrl: string | null;
  status: ComplaintStatus;
  student: { id: string; name: string; rollNo: string | null };
  hostel: { id: string; code: string; name: string };
  roomNumber: string | null;
  createdAt: string;
  updatedAt: string;
  updates?: ComplaintUpdateView[];
  /** Status changes the viewer may make right now. */
  allowedTransitions: ComplaintStatus[];
}

/** Upload limits (MB). The API enforces them; the UI shows them. */
export const UPLOAD_LIMITS = Object.freeze({ tourMb: 20, photoMb: 5 });
