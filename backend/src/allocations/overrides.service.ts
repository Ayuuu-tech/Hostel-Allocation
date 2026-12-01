import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { lockRooms } from '../common/locks';
import { HostelAccessService, OPPOSITE_GENDER_MESSAGE } from '../hostels/hostel-access.service';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { endAllocation, placeStudent, roomSnapshot } from './allocation-ops';
import { AssignDto } from './dto/override.dto';

/** Staff changes to allocations. All audited; all keep occupancy consistent under row locks. */
@Injectable()
export class OverridesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  /** Ends an active allocation (student moved out). Wardens: own hostels only. */
  async vacate(actor: AuthUser, allocationId: string, reason?: string) {
    const target = await this.prisma.allocation.findUnique({ where: { id: allocationId } });
    if (!target) throw new NotFoundException('Allocation not found');
    await this.access.assertCanAccess(actor, target.hostelId);

    await this.prisma.$transaction(async (tx) => {
      const rooms = await lockRooms(tx, [target.roomId]);
      const allocation = await tx.allocation.findUniqueOrThrow({ where: { id: allocationId } }); // re-read under lock
      if (allocation.status !== 'active') throw new ConflictException(`Allocation is already ${allocation.status}`);
      const room = rooms.get(allocation.roomId)!;
      const before = roomSnapshot(room);
      await endAllocation(tx, allocation, room, 'vacated');
      await this.audit.log(
        {
          actorId: actor.id,
          action: 'allocation.vacate',
          entityType: 'Allocation',
          entityId: allocationId,
          before: { status: 'active', studentId: allocation.studentId, room: before },
          after: { status: 'vacated', room: roomSnapshot(room), reason: reason ?? null },
        },
        tx,
      );
    });
    await this.live.roomChanged(target.hostelId, target.roomId);
  }

  /**
   * Admin override: put a student in a room, moving them out of their current room if they have
   * one. Ignores allocation windows and eligibility rules; never ignores the gender rule, capacity
   * or maintenance.
   */
  async assign(actor: AuthUser, dto: AssignDto) {
    const [student, room] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: dto.studentId }, include: { studentProfile: true } }),
      this.prisma.room.findUnique({ where: { id: dto.roomId }, include: { hostel: true } }),
    ]);
    if (!room) throw new NotFoundException('Room not found');
    if (!student || student.role !== 'student') throw new NotFoundException('Student not found');
    if (student.status !== 'active' || !student.studentProfile?.antiRaggingAck) {
      throw new BadRequestException('Student has not completed registration or is not active');
    }
    if (student.gender !== room.hostel.gender) throw new ForbiddenException(OPPOSITE_GENDER_MESSAGE);

    const current = await this.prisma.allocation.findFirst({ where: { studentId: student.id, status: 'active' } });
    let allocationId: string;
    try {
      allocationId = await this.prisma.$transaction(async (tx) => {
        const rooms = await lockRooms(tx, [dto.roomId, ...(current ? [current.roomId] : [])]);
        // Re-read under the locks: the student may have picked or lost a room meanwhile.
        const active = await tx.allocation.findFirst({ where: { studentId: student.id, status: 'active' } });
        if (active && active.roomId !== current?.roomId) throw new ConflictException('Student’s allocation just changed. Try again.');
        if (active?.roomId === dto.roomId) throw new ConflictException('Student is already in this room');

        const to = rooms.get(dto.roomId)!;
        const from = active ? rooms.get(active.roomId)! : null;
        const before = { allocationId: active?.id ?? null, from: from && roomSnapshot(from), to: roomSnapshot(to) };
        if (active && from) await endAllocation(tx, active, from, 'vacated');
        const created = await placeStudent(tx, student.id, to);
        await this.audit.log(
          {
            actorId: actor.id,
            action: 'allocation.override',
            entityType: 'Allocation',
            entityId: created.id,
            before,
            after: { allocationId: created.id, studentId: student.id, from: from && roomSnapshot(from), to: roomSnapshot(to), reason: dto.reason },
          },
          tx,
        );
        return created.id;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Student’s allocation just changed. Try again.');
      }
      throw e;
    }
    if (current) await this.live.roomChanged(current.hostelId, current.roomId);
    await this.live.roomChanged(room.hostelId, room.id);
    return { allocationId };
  }
}
