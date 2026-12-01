import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isValidBatch, MAX_STUDY_YEAR, ROLL_NO_PATTERN, STREAMS, type BulkBatchView, type BulkErrorCode, type BulkResult, type BulkRowResult, type BulkUndoResult } from '@haas/shared';
import { ConfigService } from '@nestjs/config';
import { hash } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { Gender, Prisma, Room } from '@prisma/client';
import { endAllocation, placeStudent } from '../allocations/allocation-ops';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { lockRoom, lockRooms } from '../common/locks';
import { matchesRules } from '../hostels/eligibility';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { roommateFit } from '../roommates/lifestyle.service';
import { planBulk, PlannerDecision, PlannerRow } from './bulk-planner';
import { parseBulkCsv } from './csv';

const ROOM_SELECT = { id: true, hostelId: true, floor: true, roomNumber: true, capacity: true, currentOccupancy: true, status: true } as const;
const TX = { maxWait: 15_000, timeout: 15_000 };

type Fail = { code: BulkErrorCode; message: string };
type HostelInfo = { id: string; code: string; name: string; gender: Gender; eligibilityRules: { stream: string | null; year: number | null; batch: string | null }[] };

/** One CSV row after matching it to a student and checking the rules that don't depend on rooms. */
interface Resolved {
  line: number;
  email: string | null;
  rollNo: string | null;
  name: string | null;
  group: string | null;
  hostelId: string | null;
  roomNumber: string | null;
  student: { id: string; name: string; email: string } | null;
  eligibleHostelIds: string[];
  error: Fail | null;
  /** Set when the account doesn't exist yet and will be created from the file's details. */
  newAccount: NewAccount | null;
}

interface NewAccount {
  email: string;
  name: string;
  gender: Gender;
  rollNo: string;
  batch: string;
  year: number;
  stream: string;
}

/** Checks the details a new account needs, with the same rules as sign-up. */
function newAccountFrom(v: Partial<Record<string, string>>, email: string | null, rollNo: string | null): NewAccount | { problems: string[] } {
  const problems: string[] = [];
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('a valid email');
  const name = v.name?.trim() ?? '';
  if (name.length < 2 || name.length > 100 || !/^[\p{L} .'-]+$/u.test(name)) problems.push('a name');
  const g = v.gender?.trim().toLowerCase();
  const gender: Gender | null = g && ['male', 'm', 'boy'].includes(g) ? 'male' : g && ['female', 'f', 'girl'].includes(g) ? 'female' : null;
  if (!gender) problems.push('gender (male or female)');
  if (!rollNo || !ROLL_NO_PATTERN.test(rollNo)) problems.push('roll_no (6–20 letters or digits)');
  const batch = v.batch?.trim() ?? '';
  const batchOk = isValidBatch(batch);
  if (!batchOk) problems.push('batch like 2024-2028');
  const year = Number(v.year);
  const span = batchOk ? Number(batch.slice(5)) - Number(batch.slice(0, 4)) : MAX_STUDY_YEAR;
  if (!Number.isInteger(year) || year < 1 || year > Math.min(MAX_STUDY_YEAR, span)) problems.push('year (1–5, within the batch)');
  const stream = STREAMS.find((x) => x.toLowerCase() === v.stream?.trim().toLowerCase());
  if (!stream) problems.push('stream (a programme name such as B.Tech CSE)');
  if (problems.length) return { problems };
  return { email: email!, name, gender: gender!, rollNo: rollNo!, batch, year, stream: stream! };
}

export interface BulkInput {
  csv: string;
  fileName?: string;
  createAccounts?: boolean;
  matchRoommates?: boolean;
}

class RoomsChanged extends Error {}

/**
 * Bulk allocation from a CSV. Preview and upload share the same matching and planning; the
 * upload then places each student (or group) in its own transaction under the same row locks
 * as live selection, re-checking against fresh data, so both can run at the same time.
 */
@Injectable()
export class BulkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  private async hostels(): Promise<HostelInfo[]> {
    return this.prisma.hostel.findMany({
      select: { id: true, code: true, name: true, gender: true, eligibilityRules: { select: { stream: true, year: true, batch: true } } },
      orderBy: { code: 'asc' },
    });
  }

  /** Matches rows to students and applies every rule that doesn't depend on rooms. */
  private async resolve(actor: AuthUser, csv: string, createAccounts = false) {
    const rows = parseBulkCsv(csv);
    const [hostels, allowed] = await Promise.all([this.hostels(), this.access.accessibleHostelIds(actor)]);

    const emails = rows.map((r) => r.values.email?.toLowerCase()).filter((x): x is string => !!x);
    const rollNos = rows.map((r) => r.values.roll_no?.toUpperCase()).filter((x): x is string => !!x);
    const users = await this.prisma.user.findMany({
      where: { OR: [{ email: { in: emails } }, { studentProfile: { rollNo: { in: rollNos } } }] },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        gender: true,
        studentProfile: { select: { rollNo: true, batch: true, year: true, stream: true } },
        allocations: { where: { status: 'active' }, select: { room: { select: { roomNumber: true } }, hostel: { select: { name: true } } }, take: 1 },
      },
    });
    const byEmail = new Map(users.map((u) => [u.email, u]));
    const byRoll = new Map(users.filter((u) => u.studentProfile).map((u) => [u.studentProfile!.rollNo, u]));
    const hostelByKey = new Map(hostels.flatMap((h) => [[h.code.toLowerCase(), h] as const, [h.name.toLowerCase(), h] as const]));
    const seen = new Map<string, number>();

    const resolved: Resolved[] = rows.map(({ line, values: v }) => {
      const email = v.email?.toLowerCase() ?? null;
      const rollNo = v.roll_no?.toUpperCase() ?? null;
      const base: Resolved = { line, email, rollNo, name: v.name ?? null, group: v.group ?? null, hostelId: null, roomNumber: v.room ?? null, student: null, eligibleHostelIds: [], error: null, newAccount: null };
      const fail = (code: BulkErrorCode, message: string): Resolved => ({ ...base, error: { code, message } });

      if (!email && !rollNo) return fail('missing_identifier', 'Needs an email or a roll number.');
      const byE = email ? byEmail.get(email) : undefined;
      const byR = rollNo ? byRoll.get(rollNo) : undefined;
      if (byE && byR && byE.id !== byR.id) return fail('duplicate_row', 'The email and roll number belong to two different students.');
      const user = byE ?? byR;

      const keys = user ? [user.id] : [email && `e:${email}`, rollNo && `r:${rollNo}`].filter((k): k is string => !!k);
      const dup = keys.find((k) => seen.has(k));
      if (dup) return fail('duplicate_row', `Same student as line ${seen.get(dup)}.`);
      keys.forEach((k) => seen.set(k, line));

      /** The hostel asked for in the file, if any: must exist and be one the uploader manages. */
      const pickHostel = (): { hostelId: string | null } | Fail => {
        if (!v.hostel) return { hostelId: null };
        const h = hostelByKey.get(v.hostel.toLowerCase());
        if (!h) return { code: 'unknown_hostel', message: `No hostel called "${v.hostel}". Use a code like BSH or the full name.` };
        if (allowed !== null && !allowed.includes(h.id)) return { code: 'hostel_not_managed', message: `You don't manage ${h.name}.` };
        return { hostelId: h.id };
      };

      if (!user) {
        if (!createAccounts) return fail('no_account', 'No account with this email or roll number. Ask the student to sign up first, or tick "Create accounts".');
        const draft = newAccountFrom(v, email, rollNo);
        if ('problems' in draft) return fail('invalid_new_account', `To create the account, the file needs ${draft.problems.join(', ')}.`);
        const fresh = { ...base, name: draft.name, rollNo: draft.rollNo, student: { id: `new:${line}`, name: draft.name, email: draft.email }, newAccount: draft };
        const picked = pickHostel();
        if ('code' in picked) return { ...fresh, error: picked };
        const eligibleHostelIds = hostels.filter((h) => h.gender === draft.gender && matchesRules(draft, h.eligibilityRules)).map((h) => h.id);
        return { ...fresh, hostelId: picked.hostelId, eligibleHostelIds };
      }
      const found = { ...base, student: { id: user.id, name: user.name, email: user.email }, name: user.name, email: user.email, rollNo: user.studentProfile?.rollNo ?? rollNo };
      const failFound = (code: BulkErrorCode, message: string): Resolved => ({ ...found, error: { code, message } });

      if (user.role !== 'student') return failFound('not_student', `This is a ${user.role} account, not a student.`);
      if (user.status === 'suspended' || user.status === 'deactivated') return failFound('inactive', `The account is ${user.status}.`);
      if (!user.gender || !user.studentProfile) return failFound('profile_incomplete', "Hasn't finished registration (academic details missing).");
      const current = user.allocations[0];
      if (current) return failFound('already_allocated', `Already has a room: ${current.hostel.name}, room ${current.room.roomNumber}.`);

      const picked = pickHostel();
      if ('code' in picked) return failFound(picked.code, picked.message);
      const profile = user.studentProfile;
      const eligibleHostelIds = hostels.filter((h) => h.gender === user.gender && matchesRules(profile, h.eligibilityRules)).map((h) => h.id);
      return { ...found, hostelId: picked.hostelId, eligibleHostelIds };
    });

    return { resolved, hostels, allowed };
  }

  private plannerRows(rows: Resolved[]): PlannerRow[] {
    return rows
      .filter((r) => !r.error)
      .map((r) => ({ line: r.line, studentId: r.student!.id, eligibleHostelIds: r.eligibleHostelIds, hostelId: r.hostelId, roomNumber: r.roomNumber, group: r.group }));
  }

  private toResult(rows: Resolved[], decisions: Map<number, PlannerDecision>, hostels: HostelInfo[], roomNumbers: Map<string, string>): BulkRowResult[] {
    const hostelById = new Map(hostels.map((h) => [h.id, h]));
    return rows.map((r) => {
      const d = decisions.get(r.line);
      const error = r.error ?? d?.error ?? null;
      const h = !error && d?.hostelId ? hostelById.get(d.hostelId)! : null;
      return {
        line: r.line,
        email: r.email,
        rollNo: r.rollNo,
        name: r.name,
        group: r.group,
        outcome: error ? 'error' : 'allocated',
        hostel: h ? { id: h.id, code: h.code, name: h.name } : null,
        roomNumber: !error && d?.roomId ? (roomNumbers.get(d.roomId) ?? null) : null,
        newAccount: !!r.newAccount,
        error,
        warning: error ? null : (d?.warning ?? null),
        match: error ? null : (d?.match ?? null),
      };
    });
  }

  private counts(rows: BulkRowResult[]) {
    return {
      total: rows.length,
      allocated: rows.filter((r) => r.outcome === 'allocated').length,
      errors: rows.filter((r) => r.outcome === 'error').length,
      warnings: rows.filter((r) => r.warning).length,
      newAccounts: rows.filter((r) => r.newAccount).length,
    };
  }

  /** What the upload would do right now. Writes nothing. */
  async preview(actor: AuthUser, input: BulkInput): Promise<BulkResult> {
    const { resolved, hostels, allowed } = await this.resolve(actor, input.csv, input.createAccounts);
    const rooms = await this.prisma.room.findMany({ where: allowed === null ? {} : { hostelId: { in: allowed } }, select: ROOM_SELECT });
    const name = (id: string) => hostels.find((h) => h.id === id)?.name ?? 'that hostel';
    const plannerRows = this.plannerRows(resolved);
    const fit = input.matchRoommates ? await roommateFit(this.prisma, rooms.map((r) => r.id), plannerRows.map((r) => r.studentId)) : undefined;
    const decisions = new Map(planBulk(plannerRows, rooms, allowed, name, fit).map((d) => [d.line, d]));
    const rows = this.toResult(resolved, decisions, hostels, new Map(rooms.map((r) => [r.id, r.roomNumber])));
    return { dryRun: true, batch: null, counts: this.counts(rows), rows };
  }

  /** Allocates every row it can. Rows that fail are reported, never half-applied. */
  async upload(actor: AuthUser, input: BulkInput): Promise<BulkResult> {
    const { resolved, hostels, allowed } = await this.resolve(actor, input.csv, input.createAccounts);
    const name = (id: string) => hostels.find((h) => h.id === id)?.name ?? 'that hostel';
    const batch = await this.prisma.allocationBatch.create({
      data: { createdById: actor.id, fileName: input.fileName ?? null, total: resolved.length, allocated: 0, errors: 0, rows: [] },
    });
    await this.createAccounts(actor, batch.id, resolved);

    // Students and groups are placed one unit at a time, in file order.
    const units: PlannerRow[][] = [];
    const byGroup = new Map<string, PlannerRow[]>();
    for (const row of this.plannerRows(resolved)) {
      const key = row.group?.trim().toLowerCase();
      if (!key) units.push([row]);
      else if (byGroup.has(key)) byGroup.get(key)!.push(row);
      else {
        const unit = [row];
        byGroup.set(key, unit);
        units.push(unit);
      }
    }

    const decisions = new Map<number, PlannerDecision>();
    const roomNumbers = new Map<string, string>();
    const placed: { studentId: string; roomId: string; hostelId: string }[] = [];

    for (const unit of units) {
      for (let attempt = 1; ; attempt++) {
        try {
          const result = await this.prisma.$transaction((tx) => this.placeUnit(tx, actor, batch.id, unit, allowed, name, !!input.matchRoommates), TX);
          result.decisions.forEach((d) => decisions.set(d.line, d));
          result.rooms.forEach((r) => roomNumbers.set(r.id, r.roomNumber));
          placed.push(...result.placed);
          break;
        } catch (e) {
          if (e instanceof RoomsChanged && attempt < 3) continue; // someone booked meanwhile: plan again on fresh data
          let fail: Fail;
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
            fail = { code: 'already_allocated', message: 'Got a room through live selection while the file was uploading.' };
          } else if (e instanceof RoomsChanged) {
            fail = { code: 'no_capacity', message: 'Rooms kept changing while uploading. Try this student again.' };
          } else throw e;
          unit.forEach((m) => decisions.set(m.line, { line: m.line, roomId: null, hostelId: null, error: fail, warning: null }));
          break;
        }
      }
    }

    const rows = this.toResult(resolved, decisions, hostels, roomNumbers);
    const counts = this.counts(rows);
    const saved = await this.prisma.allocationBatch.update({
      where: { id: batch.id },
      data: { allocated: counts.allocated, errors: counts.errors, newAccounts: counts.newAccounts, rows: rows as unknown as Prisma.InputJsonValue },
      include: { createdBy: { select: { id: true, name: true } }, undoneBy: { select: { id: true, name: true } } },
    });
    await this.audit.log({ actorId: actor.id, action: 'allocation_batch.create', entityType: 'AllocationBatch', entityId: batch.id, after: { fileName: input.fileName ?? null, ...counts } });

    // After commit: live updates and emails (a failed email never undoes an allocation).
    for (const p of placed) {
      await this.live.roomChanged(p.hostelId, p.roomId);
      this.live.userEvent(p.studentId, 'allocation:updated', { source: 'bulk_upload' });
    }
    const siteUrl = this.config.get<string>('FRONTEND_ORIGIN', 'http://localhost:3000').split(',')[0].trim();
    for (const r of rows.filter((x) => x.email && (x.newAccount || x.outcome === 'allocated'))) {
      const where = r.outcome === 'allocated' ? { hostelName: r.hostel!.name, roomNumber: r.roomNumber! } : {};
      if (r.newAccount) await this.notifications.notify('account.invited', r.email!, { name: r.name ?? 'there', siteUrl, ...where });
      else await this.notifications.notify('allocation.assigned', r.email!, { name: r.name ?? 'there', ...where });
    }

    return { dryRun: false, batch: this.toView(saved, counts.allocated), counts, rows };
  }

  /** Places one student or group under row locks, planning on fresh data inside the transaction. */
  private async placeUnit(tx: Prisma.TransactionClient, actor: AuthUser, batchId: string, unit: PlannerRow[], allowed: string[] | null, name: (id: string) => string, match: boolean) {
    const hostelIds = [...new Set(unit.flatMap((m) => (m.hostelId ? [m.hostelId] : m.eligibleHostelIds)))].filter((h) => allowed === null || allowed.includes(h));
    const rooms = await tx.room.findMany({ where: { hostelId: { in: hostelIds } }, select: ROOM_SELECT });
    const fit = match ? await roommateFit(tx, rooms.map((r) => r.id), unit.map((m) => m.studentId)) : undefined;
    const decisions = planBulk(unit, rooms, allowed, name, fit);

    const chosen = decisions.filter((d) => d.roomId);
    const locked = await lockRooms(tx, chosen.map((d) => d.roomId!));
    const need = new Map<string, number>();
    chosen.forEach((d) => need.set(d.roomId!, (need.get(d.roomId!) ?? 0) + 1));
    for (const [roomId, n] of need) {
      const r = locked.get(roomId)!;
      const before = rooms.find((x) => x.id === roomId)!;
      // Booked or flagged between reading and locking: plan again.
      if (r.status === 'maintenance' || r.currentOccupancy !== before.currentOccupancy || r.capacity - r.currentOccupancy < n) throw new RoomsChanged();
    }

    const placed: { studentId: string; roomId: string; hostelId: string }[] = [];
    for (const d of chosen) {
      const member = unit.find((m) => m.line === d.line)!;
      const room: Room = locked.get(d.roomId!)!;
      const before = { currentOccupancy: room.currentOccupancy, status: room.status };
      const allocation = await placeStudent(tx, member.studentId, room, { batchId });
      await this.audit.log(
        {
          actorId: actor.id,
          action: 'allocation.create',
          entityType: 'Allocation',
          entityId: allocation.id,
          before: { roomId: room.id, ...before },
          after: { roomId: room.id, hostelId: room.hostelId, studentId: member.studentId, currentOccupancy: room.currentOccupancy, status: room.status, source: 'bulk_upload', batchId },
        },
        tx,
      );
      placed.push({ studentId: member.studentId, roomId: room.id, hostelId: room.hostelId });
    }
    return { decisions, placed, rooms: [...locked.values()] };
  }

  /**
   * Creates the accounts the file asks for (pending until the student accepts the anti-ragging
   * undertaking at first sign-in). The password is random and never shown: students set their
   * own through "Forgot password", as the invite email explains.
   */
  private async createAccounts(actor: AuthUser, batchId: string, rows: Resolved[]) {
    const todo = rows.filter((r) => r.newAccount && !r.error);
    if (!todo.length) return;
    const passwordHash = await hash(randomBytes(32).toString('base64url')); // one unknown password for all; nobody can use it
    for (const r of todo) {
      const a = r.newAccount!;
      try {
        const id = await this.prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              email: a.email,
              name: a.name,
              gender: a.gender,
              role: 'student',
              status: 'pending_verification',
              emailVerifiedAt: new Date(), // the invite goes to this address; signing in needs a code sent there
              passwordHash,
              studentProfile: { create: { rollNo: a.rollNo, batch: a.batch, year: a.year, stream: a.stream } },
            },
          });
          await this.audit.log({ actorId: actor.id, action: 'user.bulk_create', entityType: 'User', entityId: u.id, after: { email: a.email, rollNo: a.rollNo, role: 'student', batchId } }, tx);
          return u.id;
        });
        r.student = { ...r.student!, id };
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        r.error = { code: 'invalid_new_account', message: 'Someone registered with this email or roll number while the file was uploading.' };
        r.newAccount = null;
      }
    }
  }

  private toView(
    b: Prisma.AllocationBatchGetPayload<{ include: { createdBy: { select: { id: true; name: true } }; undoneBy: { select: { id: true; name: true } } } }>,
    activeAllocations: number,
  ): BulkBatchView {
    return {
      id: b.id,
      fileName: b.fileName,
      createdAt: b.createdAt.toISOString(),
      createdBy: b.createdBy,
      total: b.total,
      allocated: b.allocated,
      errors: b.errors,
      newAccounts: b.newAccounts,
      undoneAt: b.undoneAt?.toISOString() ?? null,
      undoneBy: b.undoneBy,
      activeAllocations,
    };
  }

  /** Admins see every batch; wardens see their own. */
  async list(actor: AuthUser): Promise<BulkBatchView[]> {
    const batches = await this.prisma.allocationBatch.findMany({
      where: actor.role === 'admin' ? {} : { createdById: actor.id },
      include: { createdBy: { select: { id: true, name: true } }, undoneBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const active = await this.prisma.allocation.groupBy({ by: ['batchId'], where: { batchId: { in: batches.map((b) => b.id) }, status: 'active' }, _count: true });
    const count = new Map(active.map((a) => [a.batchId, a._count]));
    return batches.map((b) => this.toView(b, count.get(b.id) ?? 0));
  }

  async get(actor: AuthUser, id: string): Promise<BulkResult> {
    const b = await this.prisma.allocationBatch.findUnique({ where: { id }, include: { createdBy: { select: { id: true, name: true } }, undoneBy: { select: { id: true, name: true } } } });
    if (!b) throw new NotFoundException('Upload not found');
    if (actor.role !== 'admin' && b.createdById !== actor.id) throw new ForbiddenException('This upload belongs to someone else');
    const active = await this.prisma.allocation.count({ where: { batchId: id, status: 'active' } });
    const rows = b.rows as unknown as BulkRowResult[];
    return { dryRun: false, batch: this.toView(b, active), counts: this.counts(rows), rows };
  }

  /**
   * Takes back every room this upload gave out that is still in use. Students who have
   * already moved or been vacated since are left as they are (reported as skipped).
   */
  async undo(actor: AuthUser, id: string): Promise<BulkUndoResult> {
    const batch = await this.prisma.allocationBatch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Upload not found');
    if (actor.role !== 'admin' && batch.createdById !== actor.id) throw new ForbiddenException('Only the person who uploaded this file, or an admin, can undo it');
    if (batch.undoneAt) throw new ConflictException('This upload was already undone');

    const all = await this.prisma.allocation.findMany({
      where: { batchId: id },
      select: { id: true, status: true, studentId: true, roomId: true, hostelId: true, student: { select: { name: true, email: true } }, room: { select: { roomNumber: true } }, hostel: { select: { name: true } } },
    });
    const removed: typeof all = [];
    for (const a of all.filter((x) => x.status === 'active')) {
      const ended = await this.prisma.$transaction(async (tx) => {
        const room = await lockRoom(tx, a.roomId);
        const current = await tx.allocation.findUnique({ where: { id: a.id } });
        if (!current || current.status !== 'active') return false; // moved meanwhile
        const before = { currentOccupancy: room.currentOccupancy, status: room.status };
        await endAllocation(tx, current, room, 'vacated');
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'allocation.vacate',
            entityType: 'Allocation',
            entityId: a.id,
            before: { roomId: room.id, ...before },
            after: { roomId: room.id, currentOccupancy: room.currentOccupancy, status: room.status, source: 'bulk_undo', batchId: id },
          },
          tx,
        );
        return true;
      }, TX);
      if (ended) removed.push(a);
    }

    const skipped = all.length - removed.length;
    const saved = await this.prisma.allocationBatch.update({
      where: { id },
      data: { undoneAt: new Date(), undoneById: actor.id },
      include: { createdBy: { select: { id: true, name: true } }, undoneBy: { select: { id: true, name: true } } },
    });
    await this.audit.log({ actorId: actor.id, action: 'allocation_batch.undo', entityType: 'AllocationBatch', entityId: id, after: { removed: removed.length, skipped } });

    for (const a of removed) {
      await this.live.roomChanged(a.hostelId, a.roomId);
      this.live.userEvent(a.studentId, 'allocation:updated', { source: 'bulk_undo' });
      await this.notifications.notify('allocation.withdrawn', a.student.email, { name: a.student.name, hostelName: a.hostel.name, roomNumber: a.room.roomNumber });
    }
    return { batch: this.toView(saved, 0), removed: removed.length, skipped };
  }
}
