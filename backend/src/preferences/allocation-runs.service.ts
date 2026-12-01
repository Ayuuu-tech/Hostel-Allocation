import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { AllocationRunView, PreferenceOutcome, RunPlanItem, RunResult } from '@haas/shared';
import { AllocationRun, Prisma } from '@prisma/client';
import { placeStudent } from '../allocations/allocation-ops';
import { AuditService } from '../audit/audit.service';
import { AUTH_USER_SELECT, AuthUser } from '../auth/auth.types';
import { lockRoom } from '../common/locks';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { roommateFit } from '../roommates/lifestyle.service';
import { orderCandidates, PlanDecision, planAllocations, PlanInput, precheck, rankByFit } from './planner';

const CANDIDATE_SELECT = { id: true, hostelId: true, floor: true, roomNumber: true, capacity: true, currentOccupancy: true, status: true } as const;

type Pending = Prisma.PreferenceGetPayload<{ include: { student: { select: { id: true; name: true; status: true; gender: true; role: true; email: true; studentProfile: { select: { rollNo: true } } } } } }>;

const toRunView = (r: AllocationRun & { triggeredBy: { id: string; name: string } | null }): AllocationRunView => ({
  id: r.id,
  status: r.status,
  startedAt: r.startedAt.toISOString(),
  finishedAt: r.finishedAt?.toISOString() ?? null,
  triggeredBy: r.triggeredBy,
  considered: r.considered,
  allocated: r.allocated,
  unallocated: r.unallocated,
  skipped: r.skipped,
  error: r.error,
});

/**
 * Fallback allocation from ranked preferences. First come, first served by submission time;
 * each student gets the highest-ranked eligible hostel with a free bed (partly-filled rooms
 * first). Every placement locks its room exactly like live selection, so a run and live
 * selection can happen at the same time without double-booking.
 */
@Injectable()
export class AllocationRunsService {
  private readonly log = new Logger(AllocationRunsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  private pending(): Promise<Pending[]> {
    return this.prisma.preference.findMany({
      where: { processed: false },
      include: { student: { select: { id: true, name: true, status: true, gender: true, role: true, email: true, studentProfile: { select: { rollNo: true } } } } },
      orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
    });
  }

  private async eligibleFor(student: Pending['student']) {
    if (student.role !== 'student') return [];
    return (await this.access.accessibleHostelIds({ ...student, gender: student.gender })) ?? [];
  }

  async overview() {
    const [pendingCount, runs] = await Promise.all([
      this.prisma.preference.count({ where: { processed: false } }),
      this.prisma.allocationRun.findMany({ include: { triggeredBy: { select: { id: true, name: true } } }, orderBy: { startedAt: 'desc' }, take: 20 }),
    ]);
    return { pendingCount, runs: runs.map(toRunView) };
  }

  /** What a run would do right now. Writes nothing. */
  async preview(opts: { matchRoommates?: boolean } = {}): Promise<RunResult> {
    const prefs = await this.pending();
    const inputs: PlanInput[] = await Promise.all(
      prefs.map(async (p) => ({
        preferenceId: p.id,
        studentId: p.studentId,
        rankedHostelIds: p.rankedHostelIds,
        active: p.student.status === 'active',
        hasRoom: !!(await this.prisma.allocation.findFirst({ where: { studentId: p.studentId, status: 'active' }, select: { id: true } })),
        eligibleHostelIds: await this.eligibleFor(p.student),
      })),
    );
    const hostelIds = [...new Set(prefs.flatMap((p) => p.rankedHostelIds))];
    const rooms = await this.prisma.room.findMany({ where: { hostelId: { in: hostelIds } }, select: CANDIDATE_SELECT });
    const fit = opts.matchRoommates ? await roommateFit(this.prisma, rooms.map((r) => r.id), prefs.map((p) => p.studentId)) : undefined;
    const decisions = planAllocations(inputs, rooms, fit);
    return { dryRun: true, run: null, items: await this.describe(prefs, decisions) };
  }

  async run(actor: AuthUser, opts: { matchRoommates?: boolean } = {}): Promise<RunResult> {
    let run: AllocationRun;
    try {
      run = await this.prisma.allocationRun.create({ data: { triggeredById: actor.id } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('An allocation run is already in progress');
      throw e;
    }

    const decisions: PlanDecision[] = [];
    const prefs = await this.pending();
    try {
      for (const p of prefs) {
        const d = await this.processOne(actor, run.id, p, !!opts.matchRoommates);
        if (d) decisions.push(d);
      }
      const count = (o: PreferenceOutcome[]) => decisions.filter((d) => o.includes(d.outcome)).length;
      const counts = {
        considered: decisions.length,
        allocated: count(['allocated']),
        unallocated: count(['no_capacity', 'not_eligible']),
        skipped: count(['already_allocated', 'inactive']),
      };
      run = await this.prisma.allocationRun.update({ where: { id: run.id }, data: { ...counts, status: 'completed', finishedAt: new Date() } });
      await this.audit.log({ actorId: actor.id, action: 'allocation_run.complete', entityType: 'AllocationRun', entityId: run.id, after: counts });
    } catch (e) {
      this.log.error(e);
      await this.prisma.allocationRun.update({ where: { id: run.id }, data: { status: 'failed', finishedAt: new Date(), error: e instanceof Error ? e.message : String(e) } });
      throw e;
    } finally {
      for (const d of decisions.filter((x) => x.outcome === 'allocated')) {
        await this.live.roomChanged(d.hostelId!, d.roomId!);
        this.live.userEvent(d.studentId, 'allocation:updated', { source: 'preference_batch' });
      }
    }

    const full = await this.prisma.allocationRun.findUniqueOrThrow({ where: { id: run.id }, include: { triggeredBy: { select: { id: true, name: true } } } });
    return { dryRun: false, run: toRunView(full), items: await this.describe(prefs, decisions) };
  }

  /** Places one student under locks, in its own transaction, and records the outcome. */
  private async processOne(actor: AuthUser, runId: string, p: Pending, match: boolean): Promise<PlanDecision | null> {
    const eligible = await this.eligibleFor(p.student);
    const decide = async (tx: Prisma.TransactionClient): Promise<PlanDecision | null> => {
      const [locked] = await tx.$queryRaw<{ processed: boolean }[]>`SELECT processed FROM preferences WHERE id = ${p.id}::uuid FOR UPDATE`;
      if (!locked || locked.processed) return null; // withdrawn or handled meanwhile

      const user = await tx.user.findUniqueOrThrow({ where: { id: p.studentId }, select: AUTH_USER_SELECT });
      const hasRoom = !!(await tx.allocation.findFirst({ where: { studentId: p.studentId, status: 'active' }, select: { id: true } }));
      let outcome: PreferenceOutcome = precheck({ active: user.status === 'active', hasRoom, rankedHostelIds: p.rankedHostelIds, eligibleHostelIds: eligible }) ?? 'no_capacity';
      let placed: { allocationId: string; roomId: string; hostelId: string; rank: number; match: PlanDecision['match'] } | null = null;

      if (outcome === 'no_capacity') {
        search: for (const [i, hostelId] of p.rankedHostelIds.entries()) {
          if (!eligible.includes(hostelId)) continue;
          let candidates = orderCandidates(await tx.room.findMany({ where: { hostelId }, select: CANDIDATE_SELECT }));
          const fit = match ? await roommateFit(tx, candidates.map((c) => c.id), [p.studentId]) : undefined;
          if (fit) candidates = rankByFit(candidates, (roomId) => fit([p.studentId], roomId, []));
          for (const c of candidates) {
            const room = await lockRoom(tx, c.id); // same lock as live selection
            if (room.status === 'maintenance' || room.currentOccupancy >= room.capacity) continue; // taken meanwhile
            const before = { currentOccupancy: room.currentOccupancy, status: room.status };
            const allocation = await placeStudent(tx, p.studentId, room);
            await this.audit.log(
              {
                actorId: actor.id,
                action: 'allocation.create',
                entityType: 'Allocation',
                entityId: allocation.id,
                before: { roomId: room.id, ...before },
                after: { roomId: room.id, hostelId, studentId: p.studentId, currentOccupancy: room.currentOccupancy, status: room.status, source: 'preference_batch', runId, rank: i + 1 },
              },
              tx,
            );
            placed = { allocationId: allocation.id, roomId: room.id, hostelId, rank: i + 1, match: fit ? fit([p.studentId], room.id, []) : undefined };
            outcome = 'allocated';
            break search;
          }
        }
      }

      await tx.preference.update({
        where: { id: p.id },
        data: { processed: true, processedAt: new Date(), outcome, runId, allocationId: placed?.allocationId ?? null },
      });
      return { preferenceId: p.id, studentId: p.studentId, outcome, roomId: placed?.roomId ?? null, hostelId: placed?.hostelId ?? null, rank: placed?.rank ?? null, match: placed?.match };
    };

    try {
      return await this.prisma.$transaction(decide, { maxWait: 15_000, timeout: 15_000 });
    } catch (e) {
      // The student got a room through live selection between our check and our insert.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        await this.prisma.preference.updateMany({ where: { id: p.id, processed: false }, data: { processed: true, processedAt: new Date(), outcome: 'already_allocated', runId } });
        return { preferenceId: p.id, studentId: p.studentId, outcome: 'already_allocated' as const, roomId: null, hostelId: null, rank: null };
      }
      throw e;
    }
  }

  private async describe(prefs: Pending[], decisions: PlanDecision[]): Promise<RunPlanItem[]> {
    const rooms = await this.prisma.room.findMany({
      where: { id: { in: decisions.map((d) => d.roomId).filter((x): x is string => !!x) } },
      select: { id: true, roomNumber: true, hostel: { select: { id: true, name: true } } },
    });
    return decisions.map((d) => {
      const p = prefs.find((x) => x.id === d.preferenceId)!;
      const room = rooms.find((r) => r.id === d.roomId);
      return {
        preferenceId: d.preferenceId,
        student: { id: p.student.id, name: p.student.name, rollNo: p.student.studentProfile?.rollNo ?? null },
        submittedAt: p.submittedAt.toISOString(),
        outcome: d.outcome,
        hostel: room?.hostel ?? null,
        roomNumber: room?.roomNumber ?? null,
        rank: d.rank,
        match: d.match ?? null,
      };
    });
  }
}
