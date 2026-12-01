import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { NoticeView } from '@haas/shared';
import { Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsISO8601, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class NoticeDto {
  @Transform(trim)
  @IsString()
  @Length(3, 120, { message: 'Title must be 3–120 characters' })
  title: string;

  @Transform(trim)
  @IsString()
  @Length(5, 4000, { message: 'Write the notice in 5–4000 characters' })
  body: string;

  /** Leave out for every hostel (admins only). */
  @IsOptional()
  @IsUUID()
  hostelId?: string;

  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() urgent?: boolean;

  /** After this moment students stop seeing it. */
  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  /** Also email it to the students it is for. */
  @IsOptional() @IsBoolean() email?: boolean;
}

const INCLUDE = {
  hostel: { select: { id: true, code: true, name: true } },
  author: { select: { id: true, name: true, role: true } },
  _count: { select: { reads: true } },
} as const satisfies Prisma.NoticeInclude;
type Row = Prisma.NoticeGetPayload<{ include: typeof INCLUDE }>;

/** Emails per second when a notice is mailed out, to stay under the mail provider's limit. */
const MAILS_PER_SECOND = 4;
const MAX_NOTICE_EMAILS = 300;

/**
 * Notices from the hostel office. Students see notices for their own hostel (and for everyone);
 * wardens post to their hostels, admins to any hostel or to all.
 */
@Injectable()
export class NoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
    private readonly notifications: NotificationsService,
  ) {}

  private async canEdit(u: AuthUser, n: { hostelId: string | null; authorId: string }, staffHostels?: string[] | null) {
    if (u.role === 'admin') return true;
    if (u.role !== 'warden' || !n.hostelId) return false;
    const ids = staffHostels === undefined ? await this.access.accessibleHostelIds(u) : staffHostels;
    return ids === null || ids.includes(n.hostelId);
  }

  private view(u: AuthUser, n: Row, read: boolean, canEdit: boolean): NoticeView {
    return {
      id: n.id,
      title: n.title,
      body: n.body,
      pinned: n.pinned,
      urgent: n.urgent,
      hostel: n.hostel,
      author: n.author,
      createdAt: n.createdAt.toISOString(),
      expiresAt: n.expiresAt?.toISOString() ?? null,
      read,
      ...(u.role !== 'student' && { readCount: n._count.reads }),
      canEdit,
    };
  }

  /** What this person may see. Students: their hostel + site-wide, unexpired. Staff: their hostels + site-wide, including expired. */
  private async where(u: AuthUser): Promise<Prisma.NoticeWhereInput> {
    if (u.role === 'admin') return {};
    if (u.role === 'warden') {
      const ids = (await this.access.accessibleHostelIds(u)) ?? [];
      return { OR: [{ hostelId: null }, { hostelId: { in: ids } }] };
    }
    const alloc = await this.prisma.allocation.findFirst({ where: { studentId: u.id, status: 'active' }, select: { hostelId: true } });
    return {
      AND: [
        { OR: [{ hostelId: null }, ...(alloc ? [{ hostelId: alloc.hostelId }] : [])] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      ],
    };
  }

  async list(u: AuthUser): Promise<NoticeView[]> {
    const rows = await this.prisma.notice.findMany({
      where: await this.where(u),
      include: { ...INCLUDE, reads: { where: { userId: u.id }, select: { userId: true } } },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const staffHostels = u.role === 'warden' ? await this.access.accessibleHostelIds(u) : null;
    return Promise.all(rows.map(async (n) => this.view(u, n, n.reads.length > 0 || n.authorId === u.id, await this.canEdit(u, n, staffHostels))));
  }

  async unreadCount(u: AuthUser) {
    const count = await this.prisma.notice.count({
      where: { AND: [await this.where(u), { reads: { none: { userId: u.id } } }, { authorId: { not: u.id } }, { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }] },
    });
    return { count };
  }

  /** Marks everything the person can see as read. */
  async markAllRead(u: AuthUser) {
    const rows = await this.prisma.notice.findMany({ where: { AND: [await this.where(u), { reads: { none: { userId: u.id } } }] }, select: { id: true } });
    if (rows.length) await this.prisma.noticeRead.createMany({ data: rows.map((r) => ({ noticeId: r.id, userId: u.id })), skipDuplicates: true });
    return { count: 0 };
  }

  private async assertTarget(u: AuthUser, hostelId: string | undefined) {
    if (!hostelId) {
      if (u.role !== 'admin') throw new ForbiddenException('Choose one of your hostels. Only admins can post to every hostel.');
      return null;
    }
    return this.access.assertCanAccess(u, hostelId);
  }

  async create(u: AuthUser, dto: NoticeDto) {
    const hostel = await this.assertTarget(u, dto.hostelId);
    const n = await this.prisma.$transaction(async (tx) => {
      const created = await tx.notice.create({
        data: { title: dto.title, body: dto.body, hostelId: hostel?.id ?? null, authorId: u.id, pinned: !!dto.pinned, urgent: !!dto.urgent, expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null },
        include: INCLUDE,
      });
      await this.audit.log({ actorId: u.id, action: 'notice.create', entityType: 'Notice', entityId: created.id, after: { title: created.title, hostel: hostel?.code ?? 'all', emailed: !!dto.email } }, tx);
      return created;
    });
    this.live.broadcast('notice:updated');
    if (dto.email) void this.emailOut(n).catch(() => undefined);
    return this.view(u, n, true, true);
  }

  /** Sent in the background, paced, so posting a notice returns at once. */
  private async emailOut(n: Row) {
    const students = await this.prisma.user.findMany({
      where: { role: 'student', status: 'active', allocations: { some: { status: 'active', ...(n.hostelId && { hostelId: n.hostelId }) } } },
      select: { email: true, name: true },
      take: MAX_NOTICE_EMAILS,
    });
    for (const s of students) {
      await this.notifications.notify('notice.posted', s.email, { name: s.name, title: n.title, body: n.body, hostelName: n.hostel?.name ?? 'BMU Hostels office' });
      if (process.env.NODE_ENV !== 'test') await new Promise((r) => setTimeout(r, 1000 / MAILS_PER_SECOND));
    }
  }

  private async loadEditable(u: AuthUser, id: string) {
    const n = await this.prisma.notice.findUnique({ where: { id }, include: INCLUDE });
    if (!n) throw new NotFoundException('Notice not found');
    if (!(await this.canEdit(u, n))) throw new ForbiddenException('You can only change notices for your own hostels');
    return n;
  }

  async update(u: AuthUser, id: string, dto: NoticeDto) {
    const before = await this.loadEditable(u, id);
    const hostel = await this.assertTarget(u, dto.hostelId);
    const n = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.notice.update({
        where: { id },
        data: { title: dto.title, body: dto.body, hostelId: hostel?.id ?? null, pinned: !!dto.pinned, urgent: !!dto.urgent, expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null },
        include: INCLUDE,
      });
      await this.audit.log({ actorId: u.id, action: 'notice.update', entityType: 'Notice', entityId: id, before: { title: before.title }, after: { title: updated.title } }, tx);
      return updated;
    });
    this.live.broadcast('notice:updated');
    return this.view(u, n, true, true);
  }

  async remove(u: AuthUser, id: string) {
    const n = await this.loadEditable(u, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.notice.delete({ where: { id } });
      await this.audit.log({ actorId: u.id, action: 'notice.delete', entityType: 'Notice', entityId: id, before: { title: n.title, hostel: n.hostel?.code ?? 'all' } }, tx);
    });
    this.live.broadcast('notice:updated');
  }
}
