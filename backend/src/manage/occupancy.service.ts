import { Injectable } from '@nestjs/common';
import { compatibility, type LifestyleInput, OccupancyBucket, OccupancyReport, RoomHarmony } from '@haas/shared';
import { toInput } from '../roommates/lifestyle.service';
import { PrismaService } from '../prisma/prisma.service';

const bucket = (): OccupancyBucket => ({ rooms: 0, beds: 0, occupied: 0 });

@Injectable()
export class OccupancyService {
  constructor(private readonly prisma: PrismaService) {}

  async report(hostelId: string): Promise<OccupancyReport> {
    const [rooms, allocations] = await Promise.all([
      this.prisma.room.findMany({ where: { hostelId }, select: { floor: true, type: true, capacity: true, currentOccupancy: true, status: true } }),
      this.prisma.allocation.findMany({
        where: { hostelId, status: 'active' },
        select: {
          id: true,
          allocatedAt: true,
          room: { select: { id: true, roomNumber: true } },
          student: { select: { id: true, name: true, studentProfile: { select: { rollNo: true } }, lifestyleProfile: true } },
          feedback: { select: { rating: true, comment: true, createdAt: true } },
        },
        orderBy: [{ room: { roomNumber: 'asc' } }],
      }),
    ]);

    const totals = { ...bucket(), free: 0, maintenanceRooms: 0, maintenanceBeds: 0 };
    const floors = new Map<number, OccupancyBucket>();
    const types = new Map<string, OccupancyBucket>();
    for (const r of rooms) {
      for (const b of [totals, getOr(floors, r.floor), getOr(types, r.type)]) {
        b.rooms++;
        b.beds += r.capacity;
        b.occupied += r.currentOccupancy;
      }
      if (r.status === 'maintenance') {
        totals.maintenanceRooms++;
        totals.maintenanceBeds += r.capacity - r.currentOccupancy;
      } else {
        totals.free += r.capacity - r.currentOccupancy;
      }
    }

    return {
      hostelId,
      harmony: harmony(allocations),
      totals,
      byFloor: [...floors].sort(([a], [b]) => a - b).map(([floor, b]) => ({ floor, ...b })),
      byType: [...types].map(([type, b]) => ({ type, ...b })),
      residents: allocations.map((a) => ({
        allocationId: a.id,
        roomId: a.room.id,
        roomNumber: a.room.roomNumber,
        studentId: a.student.id,
        name: a.student.name,
        rollNo: a.student.studentProfile?.rollNo ?? null,
        allocatedAt: a.allocatedAt.toISOString(),
      })),
    };
  }
}

function getOr<K>(m: Map<K, OccupancyBucket>, k: K) {
  let b = m.get(k);
  if (!b) m.set(k, (b = bucket()));
  return b;
}

type Resident = {
  room: { id: string; roomNumber: string };
  student: { lifestyleProfile: Parameters<typeof toInput>[0] | null };
  feedback: { rating: number; comment: string | null; createdAt: Date }[];
};

/** Per shared room: average pairwise match and the residents' own ratings. Worst first. */
function harmony(residents: Resident[]): RoomHarmony[] {
  const rooms = new Map<string, Resident[]>();
  residents.forEach((r) => rooms.set(r.room.id, [...(rooms.get(r.room.id) ?? []), r]));
  const out: RoomHarmony[] = [];
  for (const [roomId, people] of rooms) {
    if (people.length < 2) continue;
    const profiles = people.map((p) => p.student.lifestyleProfile).filter((p): p is NonNullable<typeof p> => !!p).map(toInput);
    const pairs: { score: number | null; notAMatch: boolean }[] = [];
    profiles.forEach((a: LifestyleInput, i) => profiles.slice(i + 1).forEach((b) => pairs.push(compatibility(a, b))));
    const scored = pairs.filter((p) => p.score !== null);
    const feedback = people.flatMap((p) => p.feedback).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    out.push({
      roomId,
      roomNumber: people[0].room.roomNumber,
      occupants: people.length,
      profiled: profiles.length,
      score: scored.length ? Math.round(scored.reduce((s, p) => s + p.score!, 0) / scored.length) : null,
      notAMatch: pairs.some((p) => p.notAMatch),
      rating: feedback.length ? Math.round((feedback.reduce((s, f) => s + f.rating, 0) / feedback.length) * 10) / 10 : null,
      ratings: feedback.length,
      comments: feedback.map((f) => f.comment).filter((c): c is string => !!c).slice(0, 3),
    });
  }
  const risk = (h: RoomHarmony) => (h.notAMatch ? -1 : (h.score ?? 101)) + (h.rating !== null ? h.rating * 0.01 : 0);
  return out.sort((a, b) => risk(a) - risk(b) || a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
}
