import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ComplaintView, Paged, STAFF_COMPLAINT_TRANSITIONS, STUDENT_COMPLAINT_TRANSITIONS, UPLOAD_LIMITS, type ComplaintCategory } from '@haas/shared';
import { ComplaintStatus, ComplaintTicket, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { checkImage } from '../storage/image-check';
import { StorageService } from '../storage/storage.service';
import { CreateComplaintDto, ListComplaintsDto } from './dto/complaint.dto';

const INCLUDE = {
  student: { select: { id: true, name: true, studentProfile: { select: { rollNo: true } } } },
  hostel: { select: { id: true, code: true, name: true } },
} as const satisfies Prisma.ComplaintTicketInclude;
type Row = Prisma.ComplaintTicketGetPayload<{ include: typeof INCLUDE }>;

const transitionsFor = (viewer: AuthUser, status: ComplaintStatus) =>
  [...(viewer.role === 'student' ? STUDENT_COMPLAINT_TRANSITIONS : STAFF_COMPLAINT_TRANSITIONS)[status]];

/**
 * Students raise tickets about their own hostel; wardens (their hostels) and admins work them.
 * Every reply and status change goes into the ticket's thread and the audit log.
 */
@Injectable()
export class ComplaintsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  private async toView(viewer: AuthUser, t: Row, withUpdates = false): Promise<ComplaintView> {
    const [alloc, updates] = await Promise.all([
      this.prisma.allocation.findFirst({ where: { studentId: t.studentId, hostelId: t.hostelId, status: 'active' }, select: { room: { select: { roomNumber: true } } } }),
      withUpdates
        ? this.prisma.complaintUpdate.findMany({ where: { ticketId: t.id }, include: { author: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } })
        : null,
    ]);
    return {
      id: t.id,
      category: t.category as ComplaintCategory,
      subject: t.subject,
      description: t.description,
      photoUrl: t.photoUrl,
      status: t.status,
      student: { id: t.student.id, name: t.student.name, rollNo: t.student.studentProfile?.rollNo ?? null },
      hostel: t.hostel,
      roomNumber: alloc?.room.roomNumber ?? null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      allowedTransitions: transitionsFor(viewer, t.status),
      ...(updates && {
        updates: updates.map((u) => ({ id: u.id, author: u.author, message: u.message, fromStatus: u.fromStatus, toStatus: u.toStatus, createdAt: u.createdAt.toISOString() })),
      }),
    };
  }

  private notify(t: Pick<ComplaintTicket, 'id' | 'status' | 'studentId' | 'hostelId'>) {
    this.live.userEvent(t.studentId, 'complaint:updated', { complaintId: t.id, status: t.status });
    this.live.staffEvent(t.hostelId, 'complaint:updated', { complaintId: t.id, status: t.status });
  }

  /** Loads a ticket the viewer may see: students their own (else 404), staff their hostels (else 403). */
  private async load(viewer: AuthUser, id: string): Promise<Row> {
    const t = await this.prisma.complaintTicket.findUnique({ where: { id }, include: INCLUDE });
    if (!t || (viewer.role === 'student' && t.studentId !== viewer.id)) throw new NotFoundException('Complaint not found');
    if (viewer.role !== 'student') await this.access.assertCanAccess(viewer, t.hostelId);
    return t;
  }

  async create(student: AuthUser, dto: CreateComplaintDto, photo?: Express.Multer.File) {
    const alloc = await this.prisma.allocation.findFirst({ where: { studentId: student.id, status: 'active' } });
    if (!alloc) throw new BadRequestException('You can raise a complaint once you have a room');
    const img = photo ? checkImage(photo, { maxMb: UPLOAD_LIMITS.photoMb }) : null;

    const id = randomUUID();
    const photoUrl = img ? await this.storage.put(`complaints/${id}/${randomUUID()}.${img.ext}`, photo!.buffer, img.mime) : null;
    try {
      const t = await this.prisma.$transaction(async (tx) => {
        const created = await tx.complaintTicket.create({
          data: { id, studentId: student.id, hostelId: alloc.hostelId, category: dto.category, subject: dto.subject, description: dto.description, photoUrl },
          include: INCLUDE,
        });
        await this.audit.log({ actorId: student.id, action: 'complaint.create', entityType: 'ComplaintTicket', entityId: id, after: { hostelId: alloc.hostelId, category: dto.category, subject: dto.subject } }, tx);
        return created;
      });
      this.notify(t);
      return this.toView(student, t, true);
    } catch (e) {
      await this.storage.remove(photoUrl); // don't leave an orphaned photo behind
      throw e;
    }
  }

  async mine(student: AuthUser) {
    const rows = await this.prisma.complaintTicket.findMany({ where: { studentId: student.id }, include: INCLUDE, orderBy: { updatedAt: 'desc' } });
    return Promise.all(rows.map((t) => this.toView(student, t)));
  }

  async list(staff: AuthUser, q: ListComplaintsDto): Promise<Paged<ComplaintView>> {
    const ids = await this.access.accessibleHostelIds(staff); // null = admin
    if (q.hostelId && ids && !ids.includes(q.hostelId)) await this.access.assertCanAccess(staff, q.hostelId); // 403 for another warden's hostel
    const where: Prisma.ComplaintTicketWhereInput = {
      status: q.status,
      category: q.category,
      hostelId: q.hostelId ?? (ids ? { in: ids } : undefined),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.complaintTicket.findMany({ where, include: INCLUDE, orderBy: [{ updatedAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.complaintTicket.count({ where }),
    ]);
    return { items: await Promise.all(rows.map((t) => this.toView(staff, t))), total, page: q.page, pageSize: q.pageSize };
  }

  async get(viewer: AuthUser, id: string) {
    return this.toView(viewer, await this.load(viewer, id), true);
  }

  async comment(viewer: AuthUser, id: string, message: string) {
    const t = await this.load(viewer, id);
    if (t.status === 'closed') throw new ConflictException('This complaint is closed');
    await this.prisma.$transaction(async (tx) => {
      const u = await tx.complaintUpdate.create({ data: { ticketId: id, authorId: viewer.id, message } });
      await tx.complaintTicket.update({ where: { id }, data: { updatedAt: new Date() } });
      await this.audit.log({ actorId: viewer.id, action: 'complaint.comment', entityType: 'ComplaintTicket', entityId: id, after: { updateId: u.id, message } }, tx);
    });
    this.notify(t);
    return this.get(viewer, id);
  }

  async changeStatus(viewer: AuthUser, id: string, to: ComplaintStatus, message?: string) {
    const t = await this.load(viewer, id);
    const updated = await this.prisma.$transaction(async (tx) => {
      // Lock the ticket so two people can't make conflicting changes at once.
      const [current] = await tx.$queryRaw<{ status: ComplaintStatus }[]>`SELECT status FROM complaint_tickets WHERE id = ${id}::uuid FOR UPDATE`;
      const allowed = transitionsFor(viewer, current.status);
      if (!allowed.includes(to)) {
        throw new ConflictException(`Can't change from ${current.status} to ${to}.${allowed.length ? ` Allowed: ${allowed.join(', ')}` : ''}`);
      }
      const row = await tx.complaintTicket.update({ where: { id }, data: { status: to } });
      await tx.complaintUpdate.create({ data: { ticketId: id, authorId: viewer.id, fromStatus: current.status, toStatus: to, message: message || null } });
      await this.audit.log(
        { actorId: viewer.id, action: 'complaint.status_change', entityType: 'ComplaintTicket', entityId: id, before: { status: current.status }, after: { status: to, message: message ?? null } },
        tx,
      );
      return row;
    });
    this.notify({ ...updated, studentId: t.studentId });
    return this.get(viewer, id);
  }
}
