import type { PreferenceOutcome } from '@haas/shared';

export interface CandidateRoom {
  id: string;
  hostelId: string;
  floor: number;
  roomNumber: string;
  capacity: number;
  currentOccupancy: number;
  status: 'available' | 'partial' | 'full' | 'maintenance';
}

/**
 * Order rooms are offered in: partly-filled rooms first (fill rooms up before opening empty
 * ones), then by floor and room number. Full and maintenance rooms are never offered.
 */
export function orderCandidates<T extends CandidateRoom>(rooms: T[]): T[] {
  return rooms
    .filter((r) => r.status !== 'maintenance' && r.currentOccupancy < r.capacity)
    .sort(
      (a, b) =>
        Number(b.currentOccupancy > 0) - Number(a.currentOccupancy > 0) ||
        a.floor - b.floor ||
        a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }),
    );
}

export interface PlanInput {
  preferenceId: string;
  studentId: string;
  rankedHostelIds: string[];
  active: boolean;
  hasRoom: boolean;
  /** Hostels the student may be placed in right now (gender + eligibility rules). */
  eligibleHostelIds: string[];
}

export interface PlanDecision {
  preferenceId: string;
  studentId: string;
  outcome: PreferenceOutcome;
  roomId: string | null;
  hostelId: string | null;
  rank: number | null;
  /** Roommate matching: fit with the people already in the room. */
  match?: { score: number | null; notAMatch: boolean } | null;
}

/** Why a student can't be placed at all, before looking at rooms. */
export function precheck(p: Pick<PlanInput, 'active' | 'hasRoom' | 'rankedHostelIds' | 'eligibleHostelIds'>): PreferenceOutcome | null {
  if (!p.active) return 'inactive';
  if (p.hasRoom) return 'already_allocated';
  if (!p.rankedHostelIds.some((h) => p.eligibleHostelIds.includes(h))) return 'not_eligible';
  return null;
}

/**
 * Pure planner used for the dry-run preview: first come, first served in the order given;
 * each student gets the highest-ranked eligible hostel with a free bed. Mutates nothing
 * passed in. The real run applies the same rules under row locks, one student at a time.
 */
export function planAllocations(prefs: PlanInput[], rooms: CandidateRoom[], fit?: (studentIds: string[], roomId: string, planned: string[]) => { score: number | null; notAMatch: boolean } | null): PlanDecision[] {
  const occupancy = new Map(rooms.map((r) => [r.id, r.currentOccupancy]));
  const planned = new Map<string, string[]>();
  const live = () => rooms.map((r) => ({ ...r, currentOccupancy: occupancy.get(r.id)! }));

  return prefs.map((p) => {
    const blocked = precheck(p);
    if (blocked) return { preferenceId: p.preferenceId, studentId: p.studentId, outcome: blocked, roomId: null, hostelId: null, rank: null };

    for (const [i, hostelId] of p.rankedHostelIds.entries()) {
      if (!p.eligibleHostelIds.includes(hostelId)) continue;
      const ordered = orderCandidates(live().filter((r) => r.hostelId === hostelId));
      const [room] = fit ? rankByFit(ordered, (roomId) => fit([p.studentId], roomId, planned.get(roomId) ?? [])) : ordered;
      if (room) {
        const match = fit ? fit([p.studentId], room.id, planned.get(room.id) ?? []) : undefined;
        planned.set(room.id, [...(planned.get(room.id) ?? []), p.studentId]);
        occupancy.set(room.id, occupancy.get(room.id)! + 1);
        return { preferenceId: p.preferenceId, studentId: p.studentId, outcome: 'allocated', roomId: room.id, hostelId, rank: i + 1, match };
      }
    }
    return { preferenceId: p.preferenceId, studentId: p.studentId, outcome: 'no_capacity', roomId: null, hostelId: null, rank: null };
  });
}

/** How well a student (or group) would fit with whoever is in a room; null when unknown. */
export type RoomFit = (roomId: string) => { score: number | null; notAMatch: boolean } | null;

/** A partly-filled room counts as a good fit from this score up. */
export const GOOD_FIT = 60;

/**
 * Roommate matching: re-ranks rooms that are already in the normal order (orderCandidates) so
 * students join people they get on with. Partly-filled rooms with a good (or unknown) fit come
 * first, then empty rooms, then poor fits, and rooms where someone is ruled out come last.
 * Within a tier the normal order is kept, except good fits go best first.
 */
export function rankByFit<T extends CandidateRoom>(rooms: T[], fit: RoomFit): T[] {
  return rooms
    .map((room, i) => {
      const f = fit(room.id);
      const tier = f?.notAMatch ? 3 : room.currentOccupancy === 0 ? 1 : f?.score == null || f.score >= GOOD_FIT ? 0 : 2;
      return { room, i, tier, score: f?.score ?? -1 };
    })
    .sort((a, b) => a.tier - b.tier || (a.tier === 0 ? b.score - a.score : 0) || a.i - b.i)
    .map((x) => x.room);
}
