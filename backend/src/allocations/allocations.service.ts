import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AllocationView, deriveRoomStatus, SELECTION_ERRORS } from '@haas/shared';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUTH_USER_SELECT, AuthUser } from '../auth/auth.types';
import { lockRoom } from '../common/locks';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { WindowsService } from '../windows/windows.service';

const ALLOCATION_SELECT = {
  id: true,
  status: true,
  allocatedAt: true,
  room: { select: { id: true, floor: true, roomNumber: true, type: true, capacity: true, currentOccupancy: true } },
  hostel: { select: { id: true, code: true, name: true } },
} as const satisfies Prisma.AllocationSelect;

const refuse = (code: keyof typeof SELECTION_ERRORS, message: string) => new ConflictException({ statusCode: 409, code, message });

// Many students can queue on the same room lock during a rush; give the queue time to drain.
const SELECTION_TX = { maxWait: 15_000, timeout: 15_000 };

@Injectable()
export class AllocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly windows: WindowsService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  /** All of a student's allocations, newest first (active, vacated and swapped out). */
  async history(studentId: string): Promise<AllocationView[]> {
    const rows = await this.prisma.allocation.findMany({ where: { studentId }, select: ALLOCATION_SELECT, orderBy: { allocatedAt: 'desc' } });
    return rows.map((a) => ({ ...a, allocatedAt: a.allocatedAt.toISOString() }));
  }

  async mine(studentId: string): Promise<AllocationView | null> {
    const a = await this.prisma.allocation.findFirst({ where: { studentId, status: 'active' }, select: ALLOCATION_SELECT });
    return a && { ...a, allocatedAt: a.allocatedAt.toISOString() };
  }

  /**
   * Books one bed in a room for the student. Concurrency-safe:
   *
   *   1. SELECT the room FOR UPDATE: every selection of this room queues here, one at a time,
   *      and each sees the occupancy committed by the one before it.
   *   2. Re-check window, existing allocation, maintenance and capacity against that locked row.
   *   3. Insert the allocation and increment occupancy, then commit (or roll back everything).
   *
   * Backstops if application logic is ever wrong: a CHECK constraint keeps occupancy ≤ capacity,
   * and a partial unique index allows one active allocation per student.
   */
  async select(user: AuthUser, roomId: string, opts: { withGroup?: boolean } = {}): Promise<AllocationView> {
    const target = await this.prisma.room.findUnique({ where: { id: roomId }, select: { hostelId: true } });
    if (!target) throw new NotFoundException('Room not found');
    await this.access.assertCanAccess(user, target.hostelId); // 403: opposite gender / not eligible

    // Booking for a roommate group: every member still without a room gets a bed here, or nobody does.
    const party = opts.withGroup ? await this.groupParty(user.id) : [user];
    for (const member of party.filter((m) => m.id !== user.id)) {
      try {
        await this.access.assertCanAccess(member, target.hostelId);
      } catch {
        throw new ForbiddenException(`${member.name} can't live in this hostel (gender or eligibility rules).`);
      }
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const room = await lockRoom(tx, roomId);

        if (!(await this.windows.isOpen(room.hostelId, tx))) {
          throw new ForbiddenException({ statusCode: 403, code: SELECTION_ERRORS.WINDOW_CLOSED, message: 'Room selection is not open for this hostel right now.' });
        }
        for (const m of party) {
          if (await tx.allocation.findFirst({ where: { studentId: m.id, status: 'active' }, select: { id: true } })) {
            throw refuse('ALREADY_ALLOCATED', m.id === user.id ? 'You already have a room. Request a swap to change it.' : `${m.name} already has a room. Book for yourself, or ask them to leave the group.`);
          }
        }
        if (room.status === 'maintenance') {
          throw refuse('ROOM_MAINTENANCE', 'This room is under maintenance. Please pick another.');
        }
        const free = room.capacity - room.currentOccupancy;
        if (free < party.length) {
          throw refuse(
            'ROOM_FULL',
            party.length === 1 ? 'Sorry, this room just got taken. Please pick another.' : `This room has ${free} free bed${free === 1 ? '' : 's'}; your group needs ${party.length}. Please pick another.`,
          );
        }

        let occupancy = room.currentOccupancy;
        for (const m of party) {
          const before = { currentOccupancy: occupancy, status: deriveRoomStatus(occupancy, room.capacity, false) };
          occupancy += 1;
          const status = deriveRoomStatus(occupancy, room.capacity, false);
          const allocation = await tx.allocation.create({ data: { studentId: m.id, roomId, hostelId: room.hostelId }, select: { id: true } });
          await this.audit.log(
            {
              actorId: user.id,
              action: 'allocation.create',
              entityType: 'Allocation',
              entityId: allocation.id,
              before: { roomId, ...before },
              after: { roomId, hostelId: room.hostelId, studentId: m.id, currentOccupancy: occupancy, status, source: party.length > 1 ? 'group_booking' : 'live_selection' },
            },
            tx,
          );
        }
        await tx.room.update({ where: { id: roomId }, data: { currentOccupancy: occupancy, status: deriveRoomStatus(occupancy, room.capacity, false) } });
      }, SELECTION_TX);
    } catch (e) {
      // Same student racing two rooms: the partial unique index rejects the second insert.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw refuse('ALREADY_ALLOCATED', party.length === 1 ? 'You already have a room. Request a swap to change it.' : 'Someone in your group just got a room. Please try again.');
      }
      throw e;
    }

    for (const m of party.filter((x) => x.id !== user.id)) this.live.userEvent(m.id, 'allocation:updated', { source: 'group_booking' });
    await this.live.roomChanged(target.hostelId, roomId); // after commit, so viewers never see a rolled-back state
    return (await this.mine(user.id))!;
  }

  /** The student plus their roommate-group members who don't have a room yet. */
  private async groupParty(userId: string): Promise<AuthUser[]> {
    const m = await this.prisma.roommateGroupMember.findUnique({ where: { userId } });
    const ids = m ? (await this.prisma.roommateGroupMember.findMany({ where: { groupId: m.groupId }, select: { userId: true } })).map((x) => x.userId) : [userId];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: AUTH_USER_SELECT });
    const me = users.find((u) => u.id === userId)!;
    const housed = new Set((await this.prisma.allocation.findMany({ where: { studentId: { in: ids }, status: 'active' }, select: { studentId: true } })).map((a) => a.studentId));
    // Members who already have a room are left out; the booker always counts (checked in the transaction).
    return [me, ...users.filter((u) => u.id !== userId && !housed.has(u.id))];
  }
}
