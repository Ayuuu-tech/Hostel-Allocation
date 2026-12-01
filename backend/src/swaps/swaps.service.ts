import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Paged, SwapView } from '@haas/shared';
import { Prisma, SwapRequest } from '@prisma/client';
import { endAllocation, placeStudent, roomSnapshot } from '../allocations/allocation-ops';
import { AuditService } from '../audit/audit.service';
import { AUTH_USER_SELECT, AuthUser } from '../auth/auth.types';
import { lockRooms } from '../common/locks';
import { HostelAccessService, OPPOSITE_GENDER_MESSAGE } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSwapDto, ListSwapsDto } from './dto/swap.dto';

type Tx = Prisma.TransactionClient;

const ROOM = { select: { id: true, roomNumber: true, floor: true, hostel: { select: { id: true, code: true, name: true } } } } as const;
const PARTY = { select: { id: true, name: true, studentProfile: { select: { rollNo: true } } } } as const;
const SWAP_INCLUDE = {
  requester: PARTY,
  requesterRoom: ROOM,
  targetRoom: ROOM,
  targetStudent: PARTY,
  admin: { select: { id: true, name: true } },
} as const satisfies Prisma.SwapRequestInclude;
type SwapRow = Prisma.SwapRequestGetPayload<{ include: typeof SWAP_INCLUDE }>;

const party = (p: SwapRow['requester']) => ({ id: p.id, name: p.name, rollNo: p.studentProfile?.rollNo ?? null });
const toView = (s: SwapRow): SwapView => ({
  id: s.id,
  kind: s.targetStudentId ? 'exchange' : 'move',
  status: s.status,
  reason: s.reason,
  requester: party(s.requester),
  requesterRoom: s.requesterRoom,
  targetRoom: s.targetStudentId ? null : s.targetRoom,
  targetStudent: s.targetStudent && { ...party(s.targetStudent), room: s.targetRoom },
  admin: s.admin,
  adminRemarks: s.adminRemarks,
  createdAt: s.createdAt.toISOString(),
  resolvedAt: s.resolvedAt?.toISOString() ?? null,
});

const hostelsOf = (v: SwapView) => [v.requesterRoom.hostel.id, (v.targetRoom ?? v.targetStudent?.room)?.hostel.id];

const NO_SWAP_PARTNER = 'No student you can swap with has that roll number and a room.';

/**
 * Students raise swap requests; admins approve or reject them. Approval re-validates
 * everything under row locks and applies both sides in one transaction.
 */
@Injectable()
export class SwapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  private get(id: string, db: Tx | PrismaService = this.prisma) {
    return db.swapRequest.findUnique({ where: { id }, include: SWAP_INCLUDE });
  }

  // ------------------------------------------------------------------ student side

  async create(user: AuthUser, dto: CreateSwapDto): Promise<SwapView> {
    if (!dto.targetRoomId === !dto.targetRollNo) {
      throw new BadRequestException('Give either a room to move to or a roll number to exchange with, not both');
    }
    const mine = await this.prisma.allocation.findFirst({ where: { studentId: user.id, status: 'active' } });
    if (!mine) throw new BadRequestException('You need a room before you can request a swap');

    let data: Prisma.SwapRequestUncheckedCreateInput;
    if (dto.targetRoomId) {
      const room = await this.prisma.room.findUnique({ where: { id: dto.targetRoomId } });
      if (!room) throw new NotFoundException('Room not found');
      if (room.id === mine.roomId) throw new BadRequestException('You are already in this room');
      await this.access.assertCanAccess(user, room.hostelId); // 403: gender / eligibility
      if (room.status === 'maintenance') throw new ConflictException('That room is under maintenance');
      if (room.currentOccupancy >= room.capacity) throw new ConflictException('That room has no free bed right now');
      data = { requesterId: user.id, requesterRoomId: mine.roomId, targetRoomId: room.id, reason: dto.reason };
    } else {
      // Exchange. Every "can't" answer is the same message so roll numbers can't be probed.
      const profile = await this.prisma.studentProfile.findUnique({ where: { rollNo: dto.targetRollNo! }, include: { user: { select: AUTH_USER_SELECT } } });
      const partner = profile?.user;
      if (!partner || partner.id === user.id || partner.gender !== user.gender || partner.status !== 'active') {
        throw new BadRequestException(NO_SWAP_PARTNER);
      }
      const theirs = await this.prisma.allocation.findFirst({ where: { studentId: partner.id, status: 'active' } });
      if (!theirs) throw new BadRequestException(NO_SWAP_PARTNER);
      if (theirs.roomId === mine.roomId) throw new BadRequestException('You are already roommates');
      const [mineOk, theirsOk] = await Promise.all([this.access.accessibleHostelIds(user), this.access.accessibleHostelIds(partner)]);
      if (!mineOk?.includes(theirs.hostelId) || !theirsOk?.includes(mine.hostelId)) {
        throw new BadRequestException('One of you is not eligible for the other’s hostel');
      }
      data = { requesterId: user.id, requesterRoomId: mine.roomId, targetStudentId: partner.id, targetRoomId: theirs.roomId, reason: dto.reason };
    }

    const created = await this.prisma.$transaction(async (tx) => {
      // One open request per student. Lock the student's row so two parallel submits can't both pass.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      if (await tx.swapRequest.findFirst({ where: { requesterId: user.id, status: 'pending' } })) {
        throw new ConflictException('You already have a pending swap request. Cancel it first.');
      }
      const s = await tx.swapRequest.create({ data });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'swap.create',
          entityType: 'SwapRequest',
          entityId: s.id,
          after: { requesterRoomId: s.requesterRoomId, targetRoomId: s.targetRoomId, targetStudentId: s.targetStudentId, reason: s.reason },
        },
        tx,
      );
      return s;
    });
    const view = toView((await this.get(created.id))!);
    this.live.swapChanged({ swapId: view.id, status: view.status }, [view.requester.id, view.targetStudent?.id], hostelsOf(view));
    return view;
  }

  async mine(userId: string) {
    const rows = await this.prisma.swapRequest.findMany({
      where: { OR: [{ requesterId: userId }, { targetStudentId: userId }] },
      include: SWAP_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toView);
  }

  async cancel(user: AuthUser, id: string) {
    return this.resolve(id, async (swap, tx) => {
      if (swap.requesterId !== user.id) throw new ForbiddenException('Only the student who raised this request can cancel it');
      await this.finish(tx, swap, 'cancelled', user.id, 'swap.cancel', { adminId: undefined });
    });
  }

  // ------------------------------------------------------------------ admin side

  /**
   * Admins see every request. Wardens see requests touching any of their hostels, and may
   * decide only those where every room involved is in their hostels.
   */
  async list(viewer: AuthUser, { status, actionable, page, pageSize }: ListSwapsDto): Promise<Paged<SwapView>> {
    const ids = await this.access.accessibleHostelIds(viewer); // null = admin (all)
    const inScope = (field: 'requesterRoom' | 'targetRoom') => ({ [field]: { hostelId: { in: ids ?? [] } } });
    const where: Prisma.SwapRequestWhereInput = {
      status,
      ...(ids && (actionable ? { AND: [inScope('requesterRoom'), inScope('targetRoom')] } : { OR: [inScope('requesterRoom'), inScope('targetRoom')] })),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.swapRequest.findMany({ where, include: SWAP_INCLUDE, orderBy: { createdAt: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.swapRequest.count({ where }),
    ]);
    const canDecide = (s: SwapRow) => !ids || (ids.includes(s.requesterRoom.hostel.id) && !!s.targetRoom && ids.includes(s.targetRoom.hostel.id));
    return { items: rows.map((s) => ({ ...toView(s), canDecide: canDecide(s) })), total, page, pageSize };
  }

  /** Admins decide anything; a warden only swaps whose rooms are all in their hostels. */
  private async assertCanDecide(tx: Tx, viewer: AuthUser, swap: SwapRequest) {
    const ids = await this.access.accessibleHostelIds(viewer);
    if (!ids) return;
    const rooms = await tx.room.findMany({ where: { id: { in: [swap.requesterRoomId, swap.targetRoomId!] } }, select: { hostelId: true } });
    if (rooms.length === 0 || !rooms.every((r) => ids.includes(r.hostelId))) {
      throw new ForbiddenException('This swap involves a hostel you don’t manage. An admin must decide it.');
    }
  }

  async reject(staff: AuthUser, id: string, remarks: string) {
    return this.resolve(id, async (swap, tx) => {
      await this.assertCanDecide(tx, staff, swap);
      await this.finish(tx, swap, 'rejected', staff.id, 'swap.reject', { adminId: staff.id, adminRemarks: remarks });
    });
  }

  /**
   * Applies the swap atomically. Re-checks under locks that both students are still where the
   * request says, the gender rule, capacity and maintenance. If anything changed, nothing is
   * applied and the request stays pending (the admin can reject it).
   */
  async approve(admin: AuthUser, id: string, remarks?: string) {
    const changed: { hostelId: string; roomId: string }[] = [];
    const result = await this.resolve(id, async (swap, tx) => {
      await this.assertCanDecide(tx, admin, swap);
      const rooms = await lockRooms(tx, [swap.requesterRoomId, swap.targetRoomId!]);
      const from = rooms.get(swap.requesterRoomId)!;
      const to = rooms.get(swap.targetRoomId!)!;

      const [requester, partner] = await Promise.all([
        tx.user.findUniqueOrThrow({ where: { id: swap.requesterId }, select: AUTH_USER_SELECT }),
        swap.targetStudentId ? tx.user.findUniqueOrThrow({ where: { id: swap.targetStudentId }, select: AUTH_USER_SELECT }) : null,
      ]);
      const [fromHostel, toHostel] = await Promise.all([
        tx.hostel.findUniqueOrThrow({ where: { id: from.hostelId } }),
        tx.hostel.findUniqueOrThrow({ where: { id: to.hostelId } }),
      ]);
      if (requester.gender !== toHostel.gender || (partner && partner.gender !== fromHostel.gender)) {
        throw new ForbiddenException(OPPOSITE_GENDER_MESSAGE);
      }

      const reqAlloc = await tx.allocation.findFirst({ where: { studentId: requester.id, status: 'active' } });
      if (reqAlloc?.roomId !== from.id) throw new ConflictException(`${requester.name} is no longer in room ${from.roomNumber}. Reject this request.`);
      const partnerAlloc = partner && (await tx.allocation.findFirst({ where: { studentId: partner.id, status: 'active' } }));
      if (partner && partnerAlloc?.roomId !== to.id) throw new ConflictException(`${partner.name} is no longer in room ${to.roomNumber}. Reject this request.`);

      const before = { from: roomSnapshot(from), to: roomSnapshot(to), allocations: partnerAlloc ? [reqAlloc.id, partnerAlloc.id] : [reqAlloc.id] };
      // End old allocations first: the one-active-allocation index forbids overlap.
      await endAllocation(tx, reqAlloc, from, 'swapped_out');
      if (partnerAlloc) await endAllocation(tx, partnerAlloc, to, 'swapped_out');
      const placed = [await placeStudent(tx, requester.id, to)];
      if (partner) placed.push(await placeStudent(tx, partner.id, from));

      await this.finish(tx, swap, 'applied', admin.id, 'swap.approve', { adminId: admin.id, adminRemarks: remarks ?? null }, {
        before,
        after: { from: roomSnapshot(from), to: roomSnapshot(to), newAllocations: placed.map((a) => ({ id: a.id, studentId: a.studentId, roomId: a.roomId })) },
      });
      changed.push({ hostelId: from.hostelId, roomId: from.id }, { hostelId: to.hostelId, roomId: to.id });
    });
    for (const c of changed) await this.live.roomChanged(c.hostelId, c.roomId);
    return result;
  }

  // ------------------------------------------------------------------ shared

  /** Locks the request row, requires it to be pending, runs `fn`, returns the updated view. */
  private async resolve(id: string, fn: (swap: SwapRequest, tx: Tx) => Promise<void>): Promise<SwapView> {
    await this.prisma.$transaction(async (tx) => {
      const [swap] = await tx.$queryRaw<SwapRequest[]>`SELECT * FROM swap_requests WHERE id = ${id}::uuid FOR UPDATE`;
      if (!swap) throw new NotFoundException('Swap request not found');
      if (swap.status !== 'pending') throw new ConflictException(`This request is already ${swap.status}`);
      await fn(swap, tx);
    });
    const view = toView((await this.get(id))!);
    this.live.swapChanged({ swapId: view.id, status: view.status }, [view.requester.id, view.targetStudent?.id], hostelsOf(view));
    return view;
  }

  private async finish(
    tx: Tx,
    swap: SwapRequest,
    status: 'applied' | 'rejected' | 'cancelled',
    actorId: string,
    action: string,
    fields: { adminId?: string; adminRemarks?: string | null },
    extra: { before?: Prisma.InputJsonValue; after?: Prisma.InputJsonValue } = {},
  ) {
    await tx.swapRequest.update({ where: { id: swap.id }, data: { status, resolvedAt: new Date(), ...fields } });
    await this.audit.log(
      {
        actorId,
        action,
        entityType: 'SwapRequest',
        entityId: swap.id,
        before: { status: 'pending', ...(extra.before as object) },
        after: { status, remarks: fields.adminRemarks ?? null, ...(extra.after as object) },
      },
      tx,
    );
  }
}
