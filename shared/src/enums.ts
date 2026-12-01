// Mirrors the enums in backend/prisma/schema.prisma.
// backend/test/shared-enums.spec.ts fails if the two drift apart.

const values = <T extends string>(...v: T[]) => Object.freeze(v);

export const ROLES = values('student', 'warden', 'admin');
export type Role = (typeof ROLES)[number];

export const GENDERS = values('male', 'female');
export type Gender = (typeof GENDERS)[number];

export const USER_STATUSES = values('pending_verification', 'active', 'suspended', 'deactivated');
export type UserStatus = (typeof USER_STATUSES)[number];

export const ROOM_TYPES = values('single', 'double', 'triple');
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_STATUSES = values('available', 'partial', 'full', 'maintenance');
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const ALLOCATION_STATUSES = values('active', 'vacated', 'swapped_out');
export type AllocationStatus = (typeof ALLOCATION_STATUSES)[number];

export const SWAP_STATUSES = values('pending', 'approved', 'applied', 'rejected', 'cancelled');
export type SwapStatus = (typeof SWAP_STATUSES)[number];

export const WINDOW_STATUSES = values('scheduled', 'open', 'closed');
export type WindowStatus = (typeof WINDOW_STATUSES)[number];

export const COMPLAINT_STATUSES = values('open', 'in_progress', 'resolved', 'reopened', 'closed');
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const ROOM_CAPACITY: Record<RoomType, number> = { single: 1, double: 2, triple: 3 };

export const PREFERENCE_OUTCOMES = values('allocated', 'no_capacity', 'not_eligible', 'already_allocated', 'inactive', 'withdrawn');
export type PreferenceOutcome = (typeof PREFERENCE_OUTCOMES)[number];

export const RUN_STATUSES = values('running', 'completed', 'failed');
export type RunStatus = (typeof RUN_STATUSES)[number];
