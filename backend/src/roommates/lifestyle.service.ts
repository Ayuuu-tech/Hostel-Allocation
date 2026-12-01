import { BadRequestException, Injectable } from '@nestjs/common';
import {
  LANGUAGES,
  LIFESTYLE_QUESTIONS,
  MAX_DEALBREAKERS,
  roomCompatibility,
  type HostelMatches,
  type LifestyleAnswers,
  type LifestyleInput,
  type LifestyleProfileView,
  type LifestyleQuestionId,
} from '@haas/shared';
import { LifestyleProfile, Prisma } from '@prisma/client';
import type { GroupFit } from '../bulk/bulk-planner';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { LifestyleDto } from './dto/lifestyle.dto';

export const toInput = (p: Pick<LifestyleProfile, 'answers' | 'dealbreakers' | 'languages'>): LifestyleInput => ({
  answers: p.answers as LifestyleAnswers,
  dealbreakers: p.dealbreakers as LifestyleQuestionId[],
  languages: p.languages,
});

/**
 * Roommate matching: fit of students with a room's current occupants (read with `db`, inside the
 * upload's transaction when there is one) plus anyone the plan already put there. The worst fit
 * in a group counts; students or rooms without preferences have no opinion.
 */
export async function roommateFit(db: Prisma.TransactionClient | PrismaService, roomIds: string[], studentIds: string[]): Promise<GroupFit> {
  const occupants = await db.allocation.findMany({ where: { roomId: { in: roomIds }, status: 'active' }, select: { roomId: true, studentId: true } });
  const ids = [...new Set([...occupants.map((o) => o.studentId), ...studentIds])];
  const profiles = new Map((await db.lifestyleProfile.findMany({ where: { userId: { in: ids } } })).map((p) => [p.userId, toInput(p)]));
  const inRoom = new Map<string, string[]>();
  occupants.forEach((o) => inRoom.set(o.roomId, [...(inRoom.get(o.roomId) ?? []), o.studentId]));
  return (members, roomId, planned) => {
    const others = [...(inRoom.get(roomId) ?? []), ...planned].map((id) => profiles.get(id)).filter((p): p is LifestyleInput => !!p);
    const fits = members
      .map((id) => profiles.get(id))
      .filter((p): p is LifestyleInput => !!p)
      .map((me) => roomCompatibility(me, others))
      .filter((f) => f.score !== null);
    if (!fits.length) return null;
    if (fits.some((f) => f.notAMatch)) return { score: 0, notAMatch: true };
    return { score: Math.min(...fits.map((f) => f.score!)), notAMatch: false };
  };
}

const toView = (p: LifestyleProfile): LifestyleProfileView => ({ ...toInput(p), discoverable: p.discoverable, updatedAt: p.updatedAt.toISOString() });

/** Lifestyle questionnaire answers and room match scores. Raw answers never leave their owner. */
@Injectable()
export class LifestyleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: HostelAccessService,
  ) {}

  async mine(userId: string) {
    const p = await this.prisma.lifestyleProfile.findUnique({ where: { userId } });
    return { profile: p && toView(p) };
  }

  async save(user: AuthUser, dto: LifestyleDto): Promise<LifestyleProfileView> {
    const answers: LifestyleAnswers = {};
    for (const [key, value] of Object.entries(dto.answers)) {
      const q = LIFESTYLE_QUESTIONS.find((x) => x.id === key);
      if (!q) throw new BadRequestException(`Unknown question "${key}"`);
      if (!(q.options as readonly { id: string }[]).some((o) => o.id === value)) throw new BadRequestException(`"${value}" is not an answer to "${q.label}"`);
      answers[q.id] = value;
    }
    if (!Object.keys(answers).length) throw new BadRequestException('Answer at least one question');
    const dealbreakers = [...new Set(dto.dealbreakers)];
    if (dealbreakers.length > MAX_DEALBREAKERS) throw new BadRequestException(`Pick at most ${MAX_DEALBREAKERS} must-haves`);
    if (dealbreakers.some((d) => !(d in answers))) throw new BadRequestException('A must-have needs an answer');
    const languages = [...new Set(dto.languages)];
    if (languages.some((l) => !(LANGUAGES as readonly string[]).includes(l))) throw new BadRequestException('Unknown language');

    const data = { answers, dealbreakers, languages, discoverable: dto.discoverable ?? true };
    const saved = await this.prisma.lifestyleProfile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    // Privacy: the audit log records that preferences changed, not what they are.
    await this.audit.log({ actorId: user.id, action: 'lifestyle.update', entityType: 'LifestyleProfile', entityId: user.id, after: { answered: Object.keys(answers).length, discoverable: data.discoverable } });
    return toView(saved);
  }

  async remove(user: AuthUser) {
    await this.prisma.lifestyleProfile.deleteMany({ where: { userId: user.id } });
    await this.audit.log({ actorId: user.id, action: 'lifestyle.delete', entityType: 'LifestyleProfile', entityId: user.id });
  }

  /** Profiles of these users, as scoring input. */
  async inputs(userIds: string[]): Promise<Map<string, LifestyleInput>> {
    const rows = await this.prisma.lifestyleProfile.findMany({ where: { userId: { in: userIds } } });
    return new Map(rows.map((r) => [r.userId, toInput(r)]));
  }

  /** For each occupied room in a hostel: how well the student would fit with the people in it. */
  async hostelMatches(user: AuthUser, hostelId: string): Promise<HostelMatches> {
    await this.access.assertCanAccess(user, hostelId);
    const me = (await this.inputs([user.id])).get(user.id);
    if (!me) return { hasProfile: false, rooms: [] };

    const occupants = await this.prisma.allocation.findMany({ where: { hostelId, status: 'active', studentId: { not: user.id } }, select: { roomId: true, studentId: true } });
    const profiles = await this.inputs(occupants.map((o) => o.studentId));
    const byRoom = new Map<string, string[]>();
    occupants.forEach((o) => byRoom.set(o.roomId, [...(byRoom.get(o.roomId) ?? []), o.studentId]));

    const rooms = [...byRoom].map(([roomId, ids]) => {
      const known = ids.map((id) => profiles.get(id)).filter((p): p is LifestyleInput => !!p);
      return { roomId, occupants: ids.length, profiled: known.length, ...roomCompatibility(me, known) };
    });
    return { hasProfile: true, rooms };
  }
}
