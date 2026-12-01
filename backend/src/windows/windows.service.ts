import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AllocationWindowView } from '@haas/shared';
import { AllocationWindow, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { LiveGateway } from '../live/live.gateway';
import { lockHostel } from '../common/locks';
import { PrismaService } from '../prisma/prisma.service';
import { effectiveStatus } from './window-status';

type Db = PrismaService | Prisma.TransactionClient;

export const toWindowView = (w: AllocationWindow, now = new Date()): AllocationWindowView => ({
  id: w.id,
  hostelId: w.hostelId,
  status: w.status,
  effectiveStatus: effectiveStatus(w, now),
  startAt: w.startAt.toISOString(),
  endAt: w.endAt.toISOString(),
});

const snapshot = (w: AllocationWindow) => ({ status: w.status, startAt: w.startAt.toISOString(), endAt: w.endAt.toISOString() });

@Injectable()
export class WindowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
  ) {}

  /** True if students may pick rooms in this hostel right now. Use inside the selection transaction. */
  async isOpen(hostelId: string, db: Db = this.prisma, now = new Date()) {
    const live = await db.allocationWindow.findMany({ where: { hostelId, status: { not: 'closed' }, endAt: { gt: now } } });
    return live.some((w) => effectiveStatus(w, now) === 'open');
  }

  /** The window open now, else the next scheduled one, for each hostel. */
  async currentByHostel(hostelIds: string[], now = new Date()) {
    const live = await this.prisma.allocationWindow.findMany({
      where: { hostelId: { in: hostelIds }, status: { not: 'closed' }, endAt: { gt: now } },
      orderBy: { startAt: 'asc' },
    });
    const result = new Map<string, AllocationWindowView>();
    for (const w of live) {
      const view = toWindowView(w, now);
      const prev = result.get(w.hostelId);
      if (!prev || (view.effectiveStatus === 'open' && prev.effectiveStatus !== 'open')) result.set(w.hostelId, view);
    }
    return result;
  }

  async list(hostelId: string) {
    const rows = await this.prisma.allocationWindow.findMany({ where: { hostelId }, orderBy: { startAt: 'desc' }, take: 50 });
    const now = new Date();
    return rows.map((w) => toWindowView(w, now));
  }

  private async assertNoOverlap(tx: Prisma.TransactionClient, hostelId: string, startAt: Date, endAt: Date, exceptId?: string) {
    const clash = await tx.allocationWindow.findFirst({
      where: { hostelId, status: { not: 'closed' }, id: exceptId ? { not: exceptId } : undefined, startAt: { lt: endAt }, endAt: { gt: startAt } },
    });
    if (clash) {
      throw new ConflictException(
        `Overlaps another window (${clash.startAt.toISOString()} – ${clash.endAt.toISOString()}). Close or change it first.`,
      );
    }
  }

  async create(actorId: string, hostelId: string, startAt: Date, endAt: Date) {
    const now = new Date();
    if (endAt <= startAt) throw new BadRequestException('endAt must be after startAt');
    if (endAt <= now) throw new BadRequestException('endAt must be in the future');

    return this.broadcast(await this.prisma.$transaction(async (tx) => {
      await lockHostel(tx, hostelId); // serializes window changes per hostel
      await this.assertNoOverlap(tx, hostelId, startAt, endAt);
      const w = await tx.allocationWindow.create({ data: { hostelId, startAt, endAt, status: 'scheduled' } });
      await this.audit.log({ actorId, action: 'window.create', entityType: 'AllocationWindow', entityId: w.id, after: snapshot(w) }, tx);
      return toWindowView(w);
    }));
  }

  private async lockWindow(tx: Prisma.TransactionClient, hostelId: string, windowId: string) {
    await lockHostel(tx, hostelId);
    const w = await tx.allocationWindow.findFirst({ where: { id: windowId, hostelId } });
    if (!w) throw new NotFoundException('Allocation window not found');
    return w;
  }

  /** Opens a scheduled window immediately (its start moves to now). */
  async open(actorId: string, hostelId: string, windowId: string) {
    return this.broadcast(await this.prisma.$transaction(async (tx) => {
      const w = await this.lockWindow(tx, hostelId, windowId);
      const now = new Date();
      if (w.status !== 'scheduled') throw new ConflictException(`Window is already ${w.status}`);
      if (w.endAt <= now) throw new BadRequestException('Window has already ended');
      const startAt = w.startAt > now ? now : w.startAt;
      await this.assertNoOverlap(tx, hostelId, startAt, w.endAt, w.id);
      const updated = await tx.allocationWindow.update({ where: { id: w.id }, data: { status: 'open', startAt } });
      await this.audit.log(
        { actorId, action: 'window.open', entityType: 'AllocationWindow', entityId: w.id, before: snapshot(w), after: snapshot(updated) },
        tx,
      );
      return toWindowView(updated);
    }));
  }

  /** Closes an open window now, or cancels a scheduled one. */
  async close(actorId: string, hostelId: string, windowId: string) {
    return this.broadcast(await this.prisma.$transaction(async (tx) => {
      const w = await this.lockWindow(tx, hostelId, windowId);
      const now = new Date();
      if (w.status === 'closed') throw new ConflictException('Window is already closed');
      const endAt = w.startAt < now && w.endAt > now ? now : w.endAt;
      const updated = await tx.allocationWindow.update({ where: { id: w.id }, data: { status: 'closed', endAt } });
      await this.audit.log(
        { actorId, action: 'window.close', entityType: 'AllocationWindow', entityId: w.id, before: snapshot(w), after: snapshot(updated) },
        tx,
      );
      return toWindowView(updated);
    }));
  }

  /**
   * Persists clock-driven transitions (scheduled → open at startAt, → closed at endAt) so stored
   * status matches reality. Audited as system actions (actorId null).
   */
  async syncScheduled(now = new Date()) {
    const changed = await this.prisma.$transaction(async (tx) => {
      const opened = await tx.allocationWindow.updateManyAndReturn({
        where: { status: 'scheduled', startAt: { lte: now }, endAt: { gt: now } },
        data: { status: 'open' },
      });
      const closed = await tx.allocationWindow.updateManyAndReturn({
        where: { status: { in: ['scheduled', 'open'] }, endAt: { lte: now } },
        data: { status: 'closed' },
      });
      for (const [rows, action] of [[opened, 'window.auto_open'], [closed, 'window.auto_close']] as const) {
        for (const w of rows) {
          await this.audit.log({ actorId: null, action, entityType: 'AllocationWindow', entityId: w.id, after: snapshot(w) }, tx);
        }
      }
      return { opened, closed };
    });
    [...changed.opened, ...changed.closed].forEach((w) => this.live.windowChanged(toWindowView(w, now)));
    return { opened: changed.opened.length, closed: changed.closed.length };
  }

  /** Pushes a window change to everyone watching the hostel. Called after commit. */
  private broadcast(view: AllocationWindowView) {
    this.live.windowChanged(view);
    return view;
  }
}
