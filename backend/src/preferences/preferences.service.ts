import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PreferenceView } from '@haas/shared';
import { Preference, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PreferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
    private readonly audit: AuditService,
  ) {}

  async toView(p: Preference): Promise<PreferenceView> {
    const [hostels, allocation] = await Promise.all([
      this.prisma.hostel.findMany({ where: { id: { in: p.rankedHostelIds } }, select: { id: true, code: true, name: true } }),
      p.allocationId
        ? this.prisma.allocation.findUnique({ where: { id: p.allocationId }, select: { room: { select: { roomNumber: true } }, hostel: { select: { name: true } } } })
        : null,
    ]);
    return {
      id: p.id,
      rankedHostels: p.rankedHostelIds.map((id) => hostels.find((h) => h.id === id)).filter((h): h is NonNullable<typeof h> => !!h),
      submittedAt: p.submittedAt.toISOString(),
      processed: p.processed,
      processedAt: p.processedAt?.toISOString() ?? null,
      outcome: p.outcome,
      allocation: allocation && { hostelName: allocation.hostel.name, roomNumber: allocation.room.roomNumber },
    };
  }

  /** The open preference if there is one, otherwise the most recent processed one. */
  async mine(studentId: string) {
    const p =
      (await this.prisma.preference.findFirst({ where: { studentId, processed: false } })) ??
      (await this.prisma.preference.findFirst({ where: { studentId }, orderBy: { submittedAt: 'desc' } }));
    return p ? this.toView(p) : null;
  }

  /** Creates or replaces the student's open preference. Only hostels they may see can be ranked. */
  async submit(user: AuthUser, rankedHostelIds: string[]) {
    for (const id of rankedHostelIds) await this.access.assertCanAccess(user, id); // 403 gender / eligibility, 404 unknown
    try {
      const saved = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
        if (await tx.allocation.findFirst({ where: { studentId: user.id, status: 'active' } })) {
          throw new ConflictException('You already have a room. Use a swap request to change it.');
        }
        const open = await tx.preference.findFirst({ where: { studentId: user.id, processed: false } });
        const p = open
          ? await tx.preference.update({ where: { id: open.id }, data: { rankedHostelIds, submittedAt: new Date() } })
          : await tx.preference.create({ data: { studentId: user.id, rankedHostelIds } });
        await this.audit.log(
          { actorId: user.id, action: 'preference.submit', entityType: 'Preference', entityId: p.id, before: open && { rankedHostelIds: open.rankedHostelIds }, after: { rankedHostelIds } },
          tx,
        );
        return p;
      });
      return this.toView(saved);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Your preference just changed. Try again.');
      throw e;
    }
  }

  async withdraw(user: AuthUser) {
    const p = await this.prisma.$transaction(async (tx) => {
      const open = await tx.preference.findFirst({ where: { studentId: user.id, processed: false } });
      if (!open) throw new NotFoundException('You have no pending preference');
      const done = await tx.preference.updateMany({
        where: { id: open.id, processed: false }, // the batch may have just taken it
        data: { processed: true, processedAt: new Date(), outcome: 'withdrawn' },
      });
      if (!done.count) throw new ConflictException('Your preference was just processed by an allocation run');
      await this.audit.log({ actorId: user.id, action: 'preference.withdraw', entityType: 'Preference', entityId: open.id, before: { rankedHostelIds: open.rankedHostelIds } }, tx);
      return tx.preference.findUniqueOrThrow({ where: { id: open.id } });
    });
    return this.toView(p);
  }
}
