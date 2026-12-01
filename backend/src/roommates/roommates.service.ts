import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  compatibility,
  MAX_GROUP_SIZE,
  type LifestyleInput,
  type RoommatePerson,
  type RoommateRequestView,
  type RoommatesOverview,
  type RoommateSuggestion,
  type RoommateFeedbackStatus,
} from '@haas/shared';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { matchesRules } from '../hostels/eligibility';
import { LiveGateway } from '../live/live.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { LifestyleService, toInput } from './lifestyle.service';

const PERSON_SELECT = {
  id: true,
  name: true,
  email: true,
  gender: true,
  status: true,
  role: true,
  studentProfile: { select: { year: true, stream: true, batch: true } },
  lifestyleProfile: true,
  roommateGroup: { select: { groupId: true } },
  allocations: { where: { status: 'active' as const }, select: { id: true }, take: 1 },
} satisfies Prisma.UserSelect;

type Person = Prisma.UserGetPayload<{ select: typeof PERSON_SELECT }>;
type Tx = Prisma.TransactionClient;

const SUGGESTIONS = 10;

/**
 * "Find a roommate": suggestions ranked by lifestyle match, requests, and roommate groups
 * (up to 3, the size of a triple room). Groups book rooms together in live selection.
 */
@Injectable()
export class RoommatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifestyle: LifestyleService,
    private readonly audit: AuditService,
    private readonly live: LiveGateway,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  private person(p: Person, me: LifestyleInput | null): RoommatePerson {
    const c = me && p.lifestyleProfile ? compatibility(me, toInput(p.lifestyleProfile)) : { score: null, notAMatch: false, reasons: [] };
    return { userId: p.id, name: p.name, year: p.studentProfile?.year ?? null, stream: p.studentProfile?.stream ?? null, ...c };
  }

  private async load(userId: string): Promise<Person> {
    const p = await this.prisma.user.findUnique({ where: { id: userId }, select: PERSON_SELECT });
    if (!p) throw new NotFoundException('Student not found');
    return p;
  }

  private groupSize(groupId: string | undefined, tx: Tx | PrismaService = this.prisma) {
    return groupId ? tx.roommateGroupMember.count({ where: { groupId } }) : Promise.resolve(1);
  }

  /** Hostels both could live in (gender + eligibility rules): no shared hostel, no point rooming together. */
  private async shareAHostel(a: Person, b: Person) {
    if (!a.gender || a.gender !== b.gender || !a.studentProfile || !b.studentProfile) return false;
    const hostels = await this.prisma.hostel.findMany({ where: { gender: a.gender }, select: { eligibilityRules: { select: { stream: true, year: true, batch: true } } } });
    return hostels.some((h) => matchesRules(a.studentProfile!, h.eligibilityRules) && matchesRules(b.studentProfile!, h.eligibilityRules));
  }

  async overview(user: AuthUser): Promise<RoommatesOverview> {
    const me = await this.load(user.id);
    const mine = me.lifestyleProfile ? toInput(me.lifestyleProfile) : null;
    const groupMembers = me.roommateGroup
      ? await this.prisma.roommateGroupMember.findMany({ where: { groupId: me.roommateGroup.groupId, userId: { not: me.id } }, select: { user: { select: PERSON_SELECT } }, orderBy: { joinedAt: 'asc' } })
      : [];
    const requests = await this.prisma.roommateRequest.findMany({
      where: { status: 'pending', OR: [{ fromId: me.id }, { toId: me.id }] },
      include: { from: { select: PERSON_SELECT }, to: { select: PERSON_SELECT } },
      orderBy: { createdAt: 'desc' },
    });
    const view = (r: (typeof requests)[number]): RoommateRequestView => {
      const incoming = r.toId === me.id;
      return { id: r.id, direction: incoming ? 'incoming' : 'outgoing', person: this.person(incoming ? r.from : r.to, mine), createdAt: r.createdAt.toISOString() };
    };
    return {
      hasProfile: !!mine,
      hasRoom: me.allocations.length > 0,
      group: me.roommateGroup ? { id: me.roommateGroup.groupId, members: groupMembers.map((m) => this.person(m.user, mine)) } : null,
      incoming: requests.filter((r) => r.toId === me.id).map(view),
      outgoing: requests.filter((r) => r.fromId === me.id).map(view),
    };
  }

  /** Best matches first. Only students looking for a roommate, of the same gender, without a room, who could share a hostel. */
  async suggestions(user: AuthUser): Promise<{ hasProfile: boolean; suggestions: RoommateSuggestion[] }> {
    const me = await this.load(user.id);
    if (!me.lifestyleProfile || !me.gender || !me.studentProfile) return { hasProfile: !!me.lifestyleProfile, suggestions: [] };
    const mine = toInput(me.lifestyleProfile);

    const candidates = await this.prisma.user.findMany({
      where: {
        id: { not: me.id },
        role: 'student',
        status: 'active',
        gender: me.gender,
        lifestyleProfile: { is: { discoverable: true } },
        allocations: { none: { status: 'active' } },
        ...(me.roommateGroup && { OR: [{ roommateGroup: { is: null } }, { roommateGroup: { is: { groupId: { not: me.roommateGroup.groupId } } } }] }),
      },
      select: PERSON_SELECT,
      take: 500,
    });
    const hostels = await this.prisma.hostel.findMany({ where: { gender: me.gender }, select: { eligibilityRules: { select: { stream: true, year: true, batch: true } } } });
    const myHostels = hostels.filter((h) => matchesRules(me.studentProfile!, h.eligibilityRules));
    const sizes = new Map(
      (await this.prisma.roommateGroupMember.groupBy({ by: ['groupId'], _count: true, where: { groupId: { in: candidates.map((c) => c.roommateGroup?.groupId).filter((x): x is string => !!x) } } })).map((g) => [g.groupId, g._count]),
    );
    const mySize = await this.groupSize(me.roommateGroup?.groupId);
    const pending = await this.prisma.roommateRequest.findMany({ where: { status: 'pending', OR: [{ fromId: me.id }, { toId: me.id }] } });

    // Ties go to whoever answered more of the same questions: a match on more answers is better evidence.
    const overlap = (c: Person) => (c.lifestyleProfile ? Object.keys(c.lifestyleProfile.answers as object).filter((k) => k in mine.answers).length : 0);
    const overlaps = new Map(candidates.map((c) => [c.id, overlap(c)]));
    const ranked = candidates
      .filter((c) => c.studentProfile && myHostels.some((h) => matchesRules(c.studentProfile!, h.eligibilityRules)))
      .map((c) => {
        const groupSize = c.roommateGroup ? (sizes.get(c.roommateGroup.groupId) ?? 1) : 1;
        const req = pending.find((r) => r.fromId === c.id || r.toId === c.id);
        return { ...this.person(c, mine), groupSize, requestId: req?.id ?? null, requestDirection: req ? (req.toId === me.id ? ('incoming' as const) : ('outgoing' as const)) : null };
      })
      .filter((s) => !s.notAMatch && s.score !== null && mySize + s.groupSize <= MAX_GROUP_SIZE)
      .sort((a, b) => b.score! - a.score! || overlaps.get(b.userId)! - overlaps.get(a.userId)! || a.name.localeCompare(b.name));
    return { hasProfile: true, suggestions: ranked.slice(0, SUGGESTIONS) };
  }

  async request(user: AuthUser, toId: string) {
    if (toId === user.id) throw new BadRequestException("You can't send a request to yourself");
    const [me, them] = await Promise.all([this.load(user.id), this.load(toId)]);
    if (them.role !== 'student' || them.status !== 'active') throw new NotFoundException('Student not found');
    if (them.gender !== me.gender) throw new ForbiddenException('Roommates must be in the same hostels: same gender only');
    if (!them.lifestyleProfile?.discoverable) throw new BadRequestException("This student isn't looking for a roommate");
    if (me.allocations.length) throw new ConflictException('You already have a room. Roommate groups are for booking a room together.');
    if (them.allocations.length) throw new ConflictException(`${them.name} already has a room`);
    if (me.roommateGroup && me.roommateGroup.groupId === them.roommateGroup?.groupId) throw new ConflictException(`${them.name} is already your roommate`);
    if ((await this.groupSize(me.roommateGroup?.groupId)) + (await this.groupSize(them.roommateGroup?.groupId)) > MAX_GROUP_SIZE) {
      throw new ConflictException(`Together you'd be more than ${MAX_GROUP_SIZE}: a room holds at most ${MAX_GROUP_SIZE}`);
    }
    if (!(await this.shareAHostel(me, them))) throw new ConflictException(`You and ${them.name} can't live in the same hostel (eligibility rules)`);

    const existing = await this.prisma.roommateRequest.findFirst({ where: { status: 'pending', OR: [{ fromId: me.id, toId }, { fromId: toId, toId: me.id }] } });
    if (existing) throw new ConflictException(existing.fromId === me.id ? 'You already sent a request' : `${them.name} already sent you a request: accept it instead`);

    const req = await this.prisma.roommateRequest.create({ data: { fromId: me.id, toId } });
    await this.audit.log({ actorId: me.id, action: 'roommate.request', entityType: 'RoommateRequest', entityId: req.id, after: { toId } });
    this.live.userEvent(toId, 'roommate:updated');
    const score = me.lifestyleProfile && them.lifestyleProfile ? compatibility(toInput(me.lifestyleProfile), toInput(them.lifestyleProfile)).score : null;
    await this.notifications.notify('roommate.request', them.email, { name: them.name, otherName: me.name, score });
    return this.overview(user);
  }

  /** Accept: both join one group (merging groups if needed), atomically and within the size limit. */
  async respond(user: AuthUser, id: string, accept: boolean) {
    const req = await this.prisma.roommateRequest.findUnique({ where: { id } });
    if (!req || req.toId !== user.id) throw new NotFoundException('Request not found');
    if (req.status !== 'pending') throw new ConflictException(`This request was already ${req.status}`);

    if (!accept) {
      await this.prisma.roommateRequest.update({ where: { id }, data: { status: 'declined', respondedAt: new Date() } });
      await this.audit.log({ actorId: user.id, action: 'roommate.decline', entityType: 'RoommateRequest', entityId: id });
      this.live.userEvent(req.fromId, 'roommate:updated');
      return this.overview(user);
    }

    await this.prisma.$transaction(async (tx) => {
      // Lock both students (id order, so two crossing accepts can't deadlock) before touching groups.
      for (const uid of [req.fromId, req.toId].sort()) await tx.$queryRaw`SELECT id FROM users WHERE id = ${uid}::uuid FOR UPDATE`;
      const [fromM, toM] = await Promise.all([tx.roommateGroupMember.findUnique({ where: { userId: req.fromId } }), tx.roommateGroupMember.findUnique({ where: { userId: req.toId } })]);
      if (fromM && toM && fromM.groupId === toM.groupId) throw new ConflictException('You are already roommates');
      const size = (await this.groupSize(fromM?.groupId, tx)) + (await this.groupSize(toM?.groupId, tx));
      if (size > MAX_GROUP_SIZE) throw new ConflictException(`That would make a group of ${size}: a room holds at most ${MAX_GROUP_SIZE}`);
      if (await tx.allocation.findFirst({ where: { studentId: { in: [req.fromId, req.toId] }, status: 'active' } })) throw new ConflictException('One of you already has a room');

      const groupId = fromM?.groupId ?? toM?.groupId ?? (await tx.roommateGroup.create({ data: {} })).id;
      if (toM && toM.groupId !== groupId) {
        await tx.roommateGroupMember.updateMany({ where: { groupId: toM.groupId }, data: { groupId } });
        await tx.roommateGroup.delete({ where: { id: toM.groupId } });
      }
      if (fromM && fromM.groupId !== groupId) {
        await tx.roommateGroupMember.updateMany({ where: { groupId: fromM.groupId }, data: { groupId } });
        await tx.roommateGroup.delete({ where: { id: fromM.groupId } });
      }
      for (const uid of [req.fromId, req.toId]) {
        if (!(await tx.roommateGroupMember.findUnique({ where: { userId: uid } }))) await tx.roommateGroupMember.create({ data: { userId: uid, groupId } });
      }
      await tx.roommateRequest.update({ where: { id }, data: { status: 'accepted', respondedAt: new Date() } });
      await this.audit.log({ actorId: user.id, action: 'roommate.accept', entityType: 'RoommateRequest', entityId: id, after: { groupId } }, tx);
    });

    const [me, them] = await Promise.all([this.load(user.id), this.load(req.fromId)]);
    this.live.userEvent(req.fromId, 'roommate:updated');
    await this.notifications.notify('roommate.accepted', them.email, { name: them.name, otherName: me.name });
    return this.overview(user);
  }

  async cancel(user: AuthUser, id: string) {
    const req = await this.prisma.roommateRequest.findUnique({ where: { id } });
    if (!req || req.fromId !== user.id) throw new NotFoundException('Request not found');
    if (req.status !== 'pending') throw new ConflictException(`This request was already ${req.status}`);
    await this.prisma.roommateRequest.update({ where: { id }, data: { status: 'cancelled', respondedAt: new Date() } });
    this.live.userEvent(req.toId, 'roommate:updated');
    return this.overview(user);
  }

  /** Leave your group. A group left with one person is dissolved. */
  async leave(user: AuthUser) {
    const m = await this.prisma.roommateGroupMember.findUnique({ where: { userId: user.id } });
    if (!m) throw new NotFoundException("You're not in a roommate group");
    const others = await this.prisma.$transaction(async (tx) => {
      await tx.roommateGroupMember.delete({ where: { userId: user.id } });
      const rest = await tx.roommateGroupMember.findMany({ where: { groupId: m.groupId } });
      if (rest.length <= 1) await tx.roommateGroup.delete({ where: { id: m.groupId } }); // cascades the last member
      await this.audit.log({ actorId: user.id, action: 'roommate.leave', entityType: 'RoommateGroup', entityId: m.groupId }, tx);
      return rest;
    });
    others.forEach((o) => this.live.userEvent(o.userId, 'roommate:updated'));
    return this.overview(user);
  }

  /** Group members (including the student) who still need a room. */
  async bookingParty(userId: string): Promise<string[]> {
    const m = await this.prisma.roommateGroupMember.findUnique({ where: { userId } });
    if (!m) return [userId];
    const members = await this.prisma.roommateGroupMember.findMany({ where: { groupId: m.groupId }, select: { userId: true, user: { select: { allocations: { where: { status: 'active' }, select: { id: true }, take: 1 } } } } });
    return members.filter((x) => x.userId === userId || x.user.allocations.length === 0).map((x) => x.userId);
  }

  /** The student's current room, if they share it, and whether it's time to ask about it. */
  private async feedbackTarget(userId: string) {
    const allocation = await this.prisma.allocation.findFirst({ where: { studentId: userId, status: 'active' }, select: { id: true, roomId: true, allocatedAt: true } });
    if (!allocation) return null;
    const roommates = await this.prisma.allocation.count({ where: { roomId: allocation.roomId, status: 'active', studentId: { not: userId } } });
    const days = Number(this.config.get('ROOMMATE_FEEDBACK_AFTER_DAYS', 21));
    const settled = Date.now() - allocation.allocatedAt.getTime() >= days * 86_400_000;
    return { allocation, ready: roommates > 0 && settled };
  }

  async feedbackStatus(user: AuthUser): Promise<RoommateFeedbackStatus> {
    const t = await this.feedbackTarget(user.id);
    if (!t) return { due: false, given: null };
    const given = await this.prisma.roommateFeedback.findUnique({ where: { userId_allocationId: { userId: user.id, allocationId: t.allocation.id } } });
    return { due: t.ready && !given, given: given && { rating: given.rating, comment: given.comment } };
  }

  async giveFeedback(user: AuthUser, rating: number, comment?: string): Promise<RoommateFeedbackStatus> {
    const t = await this.feedbackTarget(user.id);
    if (!t?.ready) throw new BadRequestException("You can rate living together once you've shared a room for a few weeks.");
    try {
      await this.prisma.roommateFeedback.create({ data: { userId: user.id, allocationId: t.allocation.id, rating, comment: comment?.trim() || null } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('You already rated this room');
      throw e;
    }
    await this.audit.log({ actorId: user.id, action: 'roommate.feedback', entityType: 'Allocation', entityId: t.allocation.id, after: { rating } });
    return this.feedbackStatus(user);
  }
}
