import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EligibilityRuleView } from '@haas/shared';
import { AuditService } from '../audit/audit.service';
import { lockHostel } from '../common/locks';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRuleDto } from './dto/rule.dto';

const RULE_SELECT = {
  id: true,
  hostelId: true,
  stream: true,
  year: true,
  batch: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} as const;

/**
 * Rule changes only affect who can see / pick rooms from now on. Existing allocations stay.
 */
@Injectable()
export class RulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(hostelId: string): Promise<EligibilityRuleView[]> {
    const rules = await this.prisma.eligibilityRule.findMany({ where: { hostelId }, select: RULE_SELECT, orderBy: { createdAt: 'asc' } });
    return rules.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async create(actorId: string, hostelId: string, dto: CreateRuleDto): Promise<EligibilityRuleView> {
    const criteria = { stream: dto.stream ?? null, year: dto.year ?? null, batch: dto.batch ?? null };
    return this.prisma.$transaction(async (tx) => {
      await lockHostel(tx, hostelId);
      if (await tx.eligibilityRule.findFirst({ where: { hostelId, ...criteria } })) {
        throw new ConflictException('An identical rule already exists for this hostel');
      }
      const rule = await tx.eligibilityRule.create({ data: { hostelId, createdById: actorId, ...criteria }, select: RULE_SELECT });
      await this.audit.log({ actorId, action: 'eligibility_rule.create', entityType: 'EligibilityRule', entityId: rule.id, after: { hostelId, ...criteria } }, tx);
      return { ...rule, createdAt: rule.createdAt.toISOString() };
    });
  }

  async remove(actorId: string, hostelId: string, ruleId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockHostel(tx, hostelId);
      const rule = await tx.eligibilityRule.findFirst({ where: { id: ruleId, hostelId } });
      if (!rule) throw new NotFoundException('Rule not found');
      await tx.eligibilityRule.delete({ where: { id: ruleId } });
      await this.audit.log(
        {
          actorId,
          action: 'eligibility_rule.delete',
          entityType: 'EligibilityRule',
          entityId: ruleId,
          before: { hostelId, stream: rule.stream, year: rule.year, batch: rule.batch },
        },
        tx,
      );
    });
  }
}
