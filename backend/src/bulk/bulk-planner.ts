import type { BulkErrorCode } from '@haas/shared';
import { CandidateRoom, orderCandidates, rankByFit } from '../preferences/planner';

export interface PlannerRow {
  line: number;
  studentId: string;
  /** Hostels this student may live in (gender + eligibility rules). */
  eligibleHostelIds: string[];
  /** Hostel asked for in the file (already checked: exists and the uploader manages it). */
  hostelId: string | null;
  roomNumber: string | null;
  group: string | null;
}

export interface PlannerDecision {
  line: number;
  roomId: string | null;
  hostelId: string | null;
  error: { code: BulkErrorCode; message: string } | null;
  warning: string | null;
  /** Roommate matching: fit with whoever was already in (or planned for) the room. */
  match?: { score: number | null; notAMatch: boolean } | null;
}

/**
 * Roommate matching hook: how well these students would fit in a room with its current
 * occupants plus the students this plan has already put there. Null = no opinion.
 */
export type GroupFit = (studentIds: string[], roomId: string, plannedStudentIds: string[]) => { score: number | null; notAMatch: boolean } | null;

type Fail = { code: BulkErrorCode; message: string };

/**
 * Decides a room for every row. Pure: the preview shows exactly this, and the real upload
 * re-runs it per student/group on fresh data under row locks.
 *
 * - Rows are handled in file order; a group (same "group" value) is placed where its first
 *   member appears, all in one room (an exact fit preferred, so rooms fill up evenly).
 * - A hostel/room in the file is used as asked; otherwise the student's eligible hostels among
 *   the uploader's ones are searched, partly-filled rooms first (like the preference run).
 * - A group that fits no single room is placed member by member, with a warning.
 */
export function planBulk(rows: PlannerRow[], rooms: CandidateRoom[], allowedHostelIds: string[] | null, hostelName: (id: string) => string, fit?: GroupFit): PlannerDecision[] {
  const occupancy = new Map(rooms.map((r) => [r.id, r.currentOccupancy]));
  const planned = new Map<string, string[]>();
  const assign = (roomId: string, ids: string[]) => {
    const match = fit ? fit(ids, roomId, planned.get(roomId) ?? []) : undefined;
    planned.set(roomId, [...(planned.get(roomId) ?? []), ...ids]);
    occupancy.set(roomId, occupancy.get(roomId)! + ids.length);
    return match;
  };
  const liveRooms = () => rooms.map((r) => ({ ...r, currentOccupancy: occupancy.get(r.id)! }));
  const free = (r: CandidateRoom) => r.capacity - occupancy.get(r.id)!;
  const decisions = new Map<number, PlannerDecision>();
  const allowed = (id: string) => allowedHostelIds === null || allowedHostelIds.includes(id);

  const setAll = (members: PlannerRow[], d: Omit<PlannerDecision, 'line'>) => members.forEach((m) => decisions.set(m.line, { line: m.line, ...d }));

  /** The room asked for in the file, or why it can't be used for `n` students. */
  function askedRoom(hostelIds: string[], roomNumber: string, n: number): CandidateRoom | Fail {
    const matches = liveRooms().filter((r) => hostelIds.includes(r.hostelId) && r.roomNumber.toLowerCase() === roomNumber.toLowerCase());
    if (matches.length === 0) return { code: 'room_not_found', message: `Room ${roomNumber} doesn't exist in ${hostelIds.length === 1 ? hostelName(hostelIds[0]) : 'the hostels this student can live in'}.` };
    if (matches.length > 1) return { code: 'room_not_found', message: `Room ${roomNumber} exists in several hostels; add the hostel column so we know which.` };
    const room = matches[0];
    if (room.status === 'maintenance') return { code: 'room_unavailable', message: `Room ${room.roomNumber} is closed for maintenance.` };
    if (free(room) < n) {
      const left = free(room);
      return { code: 'room_unavailable', message: left === 0 ? `Room ${room.roomNumber} is full.` : `Room ${room.roomNumber} has ${left} free bed${left === 1 ? '' : 's'}, not ${n}.` };
    }
    return room;
  }

  /**
   * Best room with `n` free beds in these hostels: an exact fit for groups, then partly-filled
   * rooms, then hostel by hostel (so one hostel fills before the next), then floor and number.
   */
  function bestRoom(hostelIds: string[], n: number, studentIds: string[]): CandidateRoom | null {
    const rank = (h: string) => hostelIds.indexOf(h);
    const fits = orderCandidates(liveRooms().filter((r) => hostelIds.includes(r.hostelId))).filter((r) => r.capacity - r.currentOccupancy >= n);
    fits.sort(
      (a, b) =>
        (n > 1 ? Number(a.capacity - a.currentOccupancy !== n) - Number(b.capacity - b.currentOccupancy !== n) : 0) ||
        Number(b.currentOccupancy > 0) - Number(a.currentOccupancy > 0) ||
        rank(a.hostelId) - rank(b.hostelId) ||
        a.floor - b.floor ||
        a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }),
    );
    if (fit) return rankByFit(fits, (roomId) => fit(studentIds, roomId, planned.get(roomId) ?? []))[0] ?? null;
    return fits[0] ?? null;
  }

  /** Places `members` together. Returns false when they must be split (auto placement found no room for all). */
  function placeTogether(members: PlannerRow[], warning: string | null): boolean {
    const lead = members.find((m) => m.hostelId || m.roomNumber) ?? members[0];
    const hostelId = lead.hostelId;
    const roomNumber = lead.roomNumber;
    let warn = warning;
    if (members.some((m) => (m.hostelId && m.hostelId !== hostelId) || (m.roomNumber && m.roomNumber !== roomNumber))) {
      warn = `Group members asked for different hostels/rooms; used line ${lead.line}'s choice.`;
    }

    const ineligible = hostelId ? members.filter((m) => !m.eligibleHostelIds.includes(hostelId)) : [];
    if (hostelId && ineligible.length) {
      const fail: Fail = { code: 'not_eligible', message: `Not eligible for ${hostelName(hostelId)} (gender or eligibility rules).` };
      ineligible.forEach((m) => decisions.set(m.line, { line: m.line, roomId: null, hostelId: null, error: fail, warning: null }));
      const rest = members.filter((m) => !ineligible.includes(m));
      if (!rest.length) return true;
      members = rest;
      warn = 'Part of the group could not join (not eligible for this hostel).';
    }

    const shared = members.reduce<string[]>(
      (acc, m) => acc.filter((h) => m.eligibleHostelIds.includes(h)),
      (hostelId ? [hostelId] : [...new Set(members.flatMap((m) => m.eligibleHostelIds))]).filter(allowed),
    );

    if (roomNumber) {
      const room = askedRoom(hostelId ? [hostelId] : shared, roomNumber, members.length);
      if ('code' in room) setAll(members, { roomId: null, hostelId: null, error: room, warning: null });
      else {
        const match = assign(room.id, members.map((m) => m.studentId));
        setAll(members, { roomId: room.id, hostelId: room.hostelId, error: null, warning: warn, match });
      }
      return true;
    }

    if (!shared.length) {
      if (members.length > 1) return false; // they can't share a hostel: place one by one
      setAll(members, { roomId: null, hostelId: null, error: { code: 'not_eligible', message: 'Not eligible for any hostel you manage (gender or eligibility rules).' }, warning: null });
      return true;
    }
    const room = bestRoom(shared, members.length, members.map((m) => m.studentId));
    if (!room) {
      if (members.length > 1) return false;
      const where = shared.length === 1 ? hostelName(shared[0]) : 'any hostel this student can live in';
      setAll(members, { roomId: null, hostelId: null, error: { code: 'no_capacity', message: `No free bed left in ${where}.` }, warning: null });
      return true;
    }
    const match = assign(room.id, members.map((m) => m.studentId));
    setAll(members, { roomId: room.id, hostelId: room.hostelId, error: null, warning: warn, match });
    return true;
  }

  const seen = new Set<string>();
  for (const row of rows) {
    if (decisions.has(row.line)) continue;
    const key = row.group?.trim().toLowerCase();
    if (!key) {
      placeTogether([row], null);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const members = rows.filter((r) => r.group?.trim().toLowerCase() === key);
    if (!placeTogether(members, null)) {
      const note = `Group "${row.group}" didn't fit in one room, so its members were placed separately.`;
      for (const m of members) placeTogether([m], note);
      // A member who couldn't be placed at all keeps their own error, not the split note.
      for (const m of members) if (decisions.get(m.line)?.error) decisions.get(m.line)!.warning = null;
    }
  }
  return rows.map((r) => decisions.get(r.line)!);
}
