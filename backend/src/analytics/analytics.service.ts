import { Injectable } from '@nestjs/common';
import { Analytics, COMPLAINT_STATUSES, SWAP_STATUSES } from '@haas/shared';
import { ComplaintStatus, Prisma, SwapStatus } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { PrismaService } from '../prisma/prisma.service';

const DAYS = 14;

/** Read-only numbers for dashboards. Admins: everything. Wardens: their hostels only. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
  ) {}

  async forUser(user: AuthUser, onlyHostelId?: string): Promise<Analytics> {
    let scope = await this.access.accessibleHostelIds(user); // null = all
    if (onlyHostelId) {
      await this.access.assertCanAccess(user, onlyHostelId);
      scope = [onlyHostelId];
    }
    const inScope = scope ? Prisma.sql`AND h.id = ANY(${scope}::uuid[])` : Prisma.empty;
    const hostelWhere = scope ? { hostelId: { in: scope } } : {};

    const [occupancy, byDay, complaintStatus, complaintCategory, resolveHours, swapStatus] = await Promise.all([
      this.prisma.$queryRaw<{ hostelId: string; code: string; name: string; beds: number; occupied: number; free: number; blocked: number }[]>`
        SELECT h.id AS "hostelId", h.code, h.name,
               COALESCE(SUM(r.capacity), 0)::int AS beds,
               COALESCE(SUM(r."currentOccupancy"), 0)::int AS occupied,
               COALESCE(SUM(CASE WHEN r.status <> 'maintenance' THEN r.capacity - r."currentOccupancy" ELSE 0 END), 0)::int AS free,
               COALESCE(SUM(CASE WHEN r.status = 'maintenance' THEN r.capacity - r."currentOccupancy" ELSE 0 END), 0)::int AS blocked
        FROM hostels h LEFT JOIN rooms r ON r."hostelId" = h.id
        WHERE true ${inScope}
        GROUP BY h.id ORDER BY h.name`,
      this.prisma.$queryRaw<{ day: string; count: number }[]>`
        SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(c.count, 0)::int AS count
        FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - ${DAYS - 1}::int, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d
        LEFT JOIN (
          SELECT (a."allocatedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*) AS count
          FROM allocations a JOIN hostels h ON h.id = a."hostelId"
          WHERE a."allocatedAt" > now() - interval '15 days' ${inScope}
          GROUP BY 1
        ) c ON c.day = d::date
        ORDER BY d`,
      this.prisma.complaintTicket.groupBy({ by: ['status'], where: hostelWhere, _count: { _all: true } }),
      this.prisma.complaintTicket.groupBy({ by: ['category'], where: hostelWhere, _count: { _all: true }, orderBy: { _count: { category: 'desc' } } }),
      this.prisma.$queryRaw<{ median: number | null }[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY hours) AS median FROM (
          SELECT EXTRACT(EPOCH FROM (MIN(u."createdAt") - t."createdAt")) / 3600 AS hours
          FROM complaint_tickets t JOIN complaint_updates u ON u."ticketId" = t.id AND u."toStatus" = 'resolved'
          JOIN hostels h ON h.id = t."hostelId"
          WHERE true ${inScope}
          GROUP BY t.id
        ) x`,
      this.prisma.swapRequest.groupBy({
        by: ['status'],
        where: scope ? { OR: [{ requesterRoom: { hostelId: { in: scope } } }, { targetRoom: { hostelId: { in: scope } } }] } : {},
        _count: { _all: true },
      }),
    ]);

    /** Every key present (zero if no rows), from groupBy results. */
    const tally = <K extends string>(keys: readonly K[], counts: Partial<Record<K, number>>) =>
      Object.fromEntries(keys.map((k) => [k, counts[k] ?? 0])) as Record<K, number>;

    const totals = occupancy.reduce((t, h) => ({ beds: t.beds + h.beds, occupied: t.occupied + h.occupied, free: t.free + h.free, blocked: t.blocked + h.blocked }), { beds: 0, occupied: 0, free: 0, blocked: 0 });
    const median = resolveHours[0]?.median;

    const result: Analytics = {
      scope,
      generatedAt: new Date().toISOString(),
      totals,
      occupancy,
      allocationsByDay: byDay,
      complaints: {
        byStatus: tally(COMPLAINT_STATUSES, Object.fromEntries(complaintStatus.map((r) => [r.status, r._count._all])) as Partial<Record<ComplaintStatus, number>>),
        byCategory: complaintCategory.map((c) => ({ category: c.category, count: c._count._all })),
        medianHoursToResolve: median == null ? null : Math.round(Number(median) * 10) / 10,
      },
      swaps: tally(SWAP_STATUSES, Object.fromEntries(swapStatus.map((r) => [r.status, r._count._all])) as Partial<Record<SwapStatus, number>>),
    };

    if (user.role === 'admin' && !onlyHostelId) {
      const [registered, completed, allocated, pendingPreferences] = await Promise.all([
        this.prisma.user.count({ where: { role: 'student' } }),
        this.prisma.studentProfile.count({ where: { antiRaggingAck: true } }),
        this.prisma.allocation.count({ where: { status: 'active' } }),
        this.prisma.preference.count({ where: { processed: false } }),
      ]);
      result.students = { registered, completedRegistration: completed, allocated, pendingPreferences };
    }
    return result;
  }
}
