import type { ComplaintStatus, SwapStatus } from './enums';

export interface HostelOccupancy {
  hostelId: string;
  code: string;
  name: string;
  beds: number;
  occupied: number;
  /** Free beds in rooms open for allocation. */
  free: number;
  /** Free beds blocked by maintenance. */
  blocked: number;
}

export interface Analytics {
  /** null for admins (all hostels). */
  scope: string[] | null;
  generatedAt: string;
  totals: { beds: number; occupied: number; free: number; blocked: number };
  occupancy: HostelOccupancy[];
  /** New allocations per day, oldest first (last 14 days, India time). */
  allocationsByDay: { day: string; count: number }[];
  complaints: {
    byStatus: Record<ComplaintStatus, number>;
    byCategory: { category: string; count: number }[];
    /** Median hours from raising a complaint to it first being marked resolved; null if none yet. */
    medianHoursToResolve: number | null;
  };
  swaps: Record<SwapStatus, number>;
  /** Admins only (students aren't tied to a hostel until allocated). */
  students?: { registered: number; completedRegistration: number; allocated: number; pendingPreferences: number };
}
