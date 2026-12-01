import type { Gender, RoomStatus, RoomType, WindowStatus } from './enums';

/** Programmes offered. Eligibility rules match on these exact strings. */
export const STREAMS = Object.freeze([
  'B.Tech CSE',
  'B.Tech ECE',
  'B.Tech ME',
  'B.Tech AI & DS',
  'BBA',
  'B.Com (Hons)',
  'BA (Hons) Economics',
  'BA LLB',
  'BBA LLB',
  'MBA',
  'M.Tech',
  'PhD',
] as const);
export type Stream = (typeof STREAMS)[number];

export const CATEGORIES = Object.freeze(['General', 'EWS', 'OBC', 'SC', 'ST', 'PwD'] as const);
export type Category = (typeof CATEGORIES)[number];

/** e.g. "2024-2028": start year, then end year 1–6 years later. */
export const BATCH_PATTERN = /^(20\d{2})-(20\d{2})$/;
export const isValidBatch = (batch: string) => {
  const m = BATCH_PATTERN.exec(batch);
  if (!m) return false;
  const span = Number(m[2]) - Number(m[1]);
  return span >= 1 && span <= 6;
};

export const ROLL_NO_PATTERN = /^[A-Z0-9]{6,20}$/;
export const MAX_STUDY_YEAR = 5;

export type RegistrationStep = 'academic' | 'consent' | 'complete';

export interface AcademicDetails {
  gender: Gender;
  rollNo: string;
  batch: string;
  year: number;
  stream: Stream;
  category?: Category;
}

export interface RegistrationState {
  step: RegistrationStep;
  profile: (AcademicDetails & { antiRaggingAck: boolean; antiRaggingAckAt: string | null }) | null;
}

export interface HostelSummary {
  id: string;
  code: string;
  name: string;
  gender: Gender;
  totalCapacity: number;
  rooms: number;
  bedsAvailable: number;
  tourAssetUrl: string | null;
  /** The window that is open now, else the next scheduled one, else null. */
  window: { status: WindowStatus; startAt: string; endAt: string } | null;
}

export interface RoomView {
  id: string;
  hostelId: string;
  floor: number;
  roomNumber: string;
  type: RoomType;
  capacity: number;
  currentOccupancy: number;
  status: RoomStatus;
  tourAssetUrl: string | null;
}
