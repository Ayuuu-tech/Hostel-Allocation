import type { PreferenceOutcome, RunStatus } from './enums';

export const MAX_RANKED_HOSTELS = 8;

export interface PreferenceView {
  id: string;
  rankedHostels: { id: string; code: string; name: string }[];
  submittedAt: string;
  processed: boolean;
  processedAt: string | null;
  outcome: PreferenceOutcome | null;
  /** Set when outcome is "allocated". */
  allocation: { hostelName: string; roomNumber: string } | null;
}

export interface AllocationRunView {
  id: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  triggeredBy: { id: string; name: string } | null;
  considered: number;
  allocated: number;
  unallocated: number;
  skipped: number;
  error: string | null;
}

/** One line of a dry-run preview or a real run. */
export interface RunPlanItem {
  preferenceId: string;
  student: { id: string; name: string; rollNo: string | null };
  submittedAt: string;
  outcome: PreferenceOutcome;
  hostel: { id: string; name: string } | null;
  roomNumber: string | null;
  /** 1 = got their first choice. */
  rank: number | null;
  /** With roommate matching: fit with the people already in the room. */
  match: { score: number | null; notAMatch: boolean } | null;
}

export interface RunResult {
  dryRun: boolean;
  run: AllocationRunView | null;
  items: RunPlanItem[];
}

export const OUTCOME_LABEL: Record<PreferenceOutcome, string> = {
  allocated: 'Allocated',
  no_capacity: 'No free bed in any ranked hostel',
  not_eligible: 'No longer eligible for the ranked hostels',
  already_allocated: 'Already had a room',
  inactive: 'Account not active',
  withdrawn: 'Withdrawn',
};
