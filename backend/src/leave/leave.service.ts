import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { LEAVE_MAX_DAYS, LEAVE_TYPES, type LeaveSummary, type LeaveView } from '@haas/shared';
import { LeaveStatus, LeaveType, Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateLeaveDto {
  @IsIn(LEAVE_TYPES.map((t) => t.value))
  type: LeaveType;

  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'Say where you are going (2–120 characters)' })
  destination: string;

  @Transform(trim)
  @IsString()
  @Length(5, 500, { message: 'Give a reason in 5–500 characters' })
  reason: string;

  @Transform(trim)
  @Matches(/^\+?[0-9][0-9 -]{7,14}$/, { message: 'Enter a phone number you can be reached on' })
  contactPhone: string;

  @IsISO8601()
  fromAt: string;

  @IsISO8601()
  toAt: string;
}

export class DecideLeaveDto {
  @IsIn(['approved', 'rejected'])
  decision: 'approved' | 'rejected';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class ListLeaveDto {
  @IsOptional() @IsEnum(LeaveStatus) status?: LeaveStatus;
  @IsOptional() @IsUUID() hostelId?: string;
  /** "overdue" narrows to students out past their return time. */
  @IsOptional() @IsIn(['overdue']) only?: 'overdue';
}

const INCLUDE = {
  student: { select: { id: true, name: true, phone: true, email: true, studentProfile: { select: { rollNo: true, guardianPhone: true } } } },
  hostel: { select: { id: true, code: true, name: true } },
  decidedBy: { select: { name: true } },
} as const satisfies Prisma.LeaveRequestInclude;
type Row = Prisma.LeaveRequestGetPayload<{ include: typeof INCLUDE }>;

/** Statuses in which the request still holds its dates. */
const OPEN: LeaveStatus[] = ['pending', 'approved', 'out'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, easy to read out at the gate
const newPassCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/**
 * Leave requests and gate passes. A student asks, the warden of their hostel approves, and the
 * approved request is the gate pass: the guard or warden marks the student out and back in.
 */
@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
    private readonly notifications: NotificationsService,
  ) {}

  private async view(r: Row): Promise<LeaveView> {
    const alloc = await this.prisma.allocation.findFirst({ where: { studentId: r.studentId, hostelId: r.hostelId, status: 'active' }, select: { room: { select: { roomNumber: true } } } });
    return {
      id: r.id,
      type: r.type,
      destination: r.destination,
      reason: r.reason,
      contactPhone: r.contactPhone,
      fromAt: r.fromAt.toISOString(),
      toAt: r.toAt.toISOString(),
      status: r.status,
      passCode: r.passCode,
      remarks: r.remarks,
      decidedBy: r.decidedBy?.name ?? null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      checkedOutAt: r.checkedOutAt?.toISOString() ?? null,
      checkedInAt: r.checkedInAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      overdue: r.status === 'out' && r.toAt < new Date(),
      student: { id: r.student.id, name: r.student.name, rollNo: r.student.studentProfile?.rollNo ?? null, phone: r.student.phone, guardianPhone: r.student.studentProfile?.guardianPhone ?? null },
      hostel: r.hostel,
      roomNumber: alloc?.room.roomNumber ?? null,
    };
  }

  private changed(r: { id: string; status: LeaveStatus; studentId: string; hostelId: string }) {
    this.live.userEvent(r.studentId, 'leave:updated', { leaveId: r.id, status: r.status });
    this.live.staffEvent(r.hostelId, 'leave:updated', { leaveId: r.id, status: r.status });
  }

  // ------------------------------------------------------------------ student

  async create(student: AuthUser, dto: CreateLeaveDto) {
    const alloc = await this.prisma.allocation.findFirst({ where: { studentId: student.id, status: 'active' } });
    if (!alloc) throw new BadRequestException('You can ask for leave once you have a room');
    const from = new Date(dto.fromAt);
    const to = new Date(dto.toAt);
    if (to <= from) throw new BadRequestException('The return time must be after the leaving time');
    if (from.getTime() < Date.now() - 60 * 60_000) throw new BadRequestException('The leaving time is in the past');
    if (to.getTime() - from.getTime() > LEAVE_MAX_DAYS * 86_400_000) throw new BadRequestException(`A leave can be at most ${LEAVE_MAX_DAYS} days`);
    if (dto.type === 'day_out' && to.getTime() - from.getTime() > 18 * 3_600_000) {
      throw new BadRequestException('A day out ends the same day. Choose "Night out" if you are staying out overnight.');
    }

    const row = await this.prisma.$transaction(async (tx) => {
      // One request per student at a time for any given dates (serialised on the user row).
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${student.id}::uuid FOR UPDATE`;
      const clash = await tx.leaveRequest.findFirst({ where: { studentId: student.id, status: { in: OPEN }, fromAt: { lt: to }, toAt: { gt: from } } });
      if (clash) throw new ConflictException('You already have a leave request for these dates');
      let created: Row | null = null;
      for (let i = 0; i < 5 && !created; i++) {
        const passCode = newPassCode();
        if (await tx.leaveRequest.findUnique({ where: { passCode }, select: { id: true } })) continue;
        created = await tx.leaveRequest.create({
          data: { studentId: student.id, hostelId: alloc.hostelId, type: dto.type, destination: dto.destination, reason: dto.reason, contactPhone: dto.contactPhone, fromAt: from, toAt: to, passCode },
          include: INCLUDE,
        });
      }
      if (!created) throw new ConflictException('Could not create the request. Try again.');
      await this.audit.log({ actorId: student.id, action: 'leave.request', entityType: 'LeaveRequest', entityId: created.id, after: { type: dto.type, fromAt: dto.fromAt, toAt: dto.toAt, destination: dto.destination } }, tx);
      return created;
    });
    this.changed(row);
    return this.view(row);
  }

  async mine(student: AuthUser) {
    const rows = await this.prisma.leaveRequest.findMany({ where: { studentId: student.id }, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 50 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  /** Students can cancel until they have actually left. */
  async cancel(student: AuthUser, id: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.leaveRequest.updateMany({ where: { id, studentId: student.id, status: { in: ['pending', 'approved'] } }, data: { status: 'cancelled' } });
      if (!count) {
        const exists = await tx.leaveRequest.findFirst({ where: { id, studentId: student.id } });
        if (!exists) throw new NotFoundException('Leave request not found');
        throw new ConflictException('This request can no longer be cancelled');
      }
      await this.audit.log({ actorId: student.id, action: 'leave.cancel', entityType: 'LeaveRequest', entityId: id }, tx);
      return tx.leaveRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    });
    this.changed(row);
    return this.view(row);
  }

  // ------------------------------------------------------------------ staff

  private async scope(u: AuthUser, hostelId?: string): Promise<Prisma.LeaveRequestWhereInput> {
    if (hostelId) {
      await this.access.assertCanAccess(u, hostelId);
      return { hostelId };
    }
    const ids = await this.access.accessibleHostelIds(u);
    return ids === null ? {} : { hostelId: { in: ids } };
  }

  async list(u: AuthUser, q: ListLeaveDto) {
    const where: Prisma.LeaveRequestWhereInput = {
      ...(await this.scope(u, q.hostelId)),
      ...(q.status && { status: q.status }),
      ...(q.only === 'overdue' && { status: 'out', toAt: { lt: new Date() } }),
    };
    const rows = await this.prisma.leaveRequest.findMany({ where, include: INCLUDE, orderBy: [{ fromAt: 'desc' }], take: 200 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  async summary(u: AuthUser, hostelId?: string): Promise<LeaveSummary> {
    const scope = await this.scope(u, hostelId);
    const [pending, approved, out, overdue] = await Promise.all([
      this.prisma.leaveRequest.count({ where: { ...scope, status: 'pending' } }),
      this.prisma.leaveRequest.count({ where: { ...scope, status: 'approved' } }),
      this.prisma.leaveRequest.count({ where: { ...scope, status: 'out' } }),
      this.prisma.leaveRequest.count({ where: { ...scope, status: 'out', toAt: { lt: new Date() } } }),
    ]);
    return { pending, approved, out, overdue };
  }

  private async load(u: AuthUser, id: string) {
    const row = await this.prisma.leaveRequest.findUnique({ where: { id }, include: INCLUDE });
    if (!row) throw new NotFoundException('Leave request not found');
    await this.access.assertCanAccess(u, row.hostelId);
    return row;
  }

  /** Looks a gate pass up by its code (what the student shows at the gate). */
  async byCode(u: AuthUser, code: string) {
    const row = await this.prisma.leaveRequest.findUnique({ where: { passCode: code.trim().toUpperCase() }, include: INCLUDE });
    if (!row) throw new NotFoundException('No gate pass has this code');
    await this.access.assertCanAccess(u, row.hostelId);
    return this.view(row);
  }

  /** Moves a request from one status to another exactly once, even if two wardens click together. */
  private async move(u: AuthUser, id: string, from: LeaveStatus, data: Prisma.LeaveRequestUpdateManyMutationInput & { status: LeaveStatus }, action: string, wrongState: string) {
    await this.load(u, id);
    const row = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.leaveRequest.updateMany({ where: { id, status: from }, data });
      if (!count) throw new ConflictException(wrongState);
      await this.audit.log({ actorId: u.id, action, entityType: 'LeaveRequest', entityId: id, before: { status: from }, after: { status: data.status } }, tx);
      return tx.leaveRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    });
    this.changed(row);
    return row;
  }

  async decide(u: AuthUser, id: string, dto: DecideLeaveDto) {
    if (dto.decision === 'rejected' && !dto.remarks) throw new BadRequestException('Say why the request is rejected');
    const row = await this.move(
      u,
      id,
      'pending',
      { status: dto.decision, remarks: dto.remarks ?? null, decidedAt: new Date() },
      `leave.${dto.decision === 'approved' ? 'approve' : 'reject'}`,
      'This request has already been decided',
    );
    await this.prisma.leaveRequest.update({ where: { id }, data: { decidedById: u.id } });
    await this.notifications.notify('leave.decided', row.student.email, {
      name: row.student.name,
      decision: dto.decision,
      remarks: dto.remarks,
      ...(dto.decision === 'approved' && { passCode: row.passCode }),
    });
    return this.view({ ...row, decidedBy: { name: u.name } });
  }

  async checkOut(u: AuthUser, id: string) {
    return this.view(await this.move(u, id, 'approved', { status: 'out', checkedOutAt: new Date() }, 'leave.check_out', 'Only an approved pass can be marked out'));
  }

  async checkIn(u: AuthUser, id: string) {
    return this.view(await this.move(u, id, 'out', { status: 'returned', checkedInAt: new Date() }, 'leave.check_in', 'This student is not marked out'));
  }
}
