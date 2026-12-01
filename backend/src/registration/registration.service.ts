import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Category, RegistrationState, Stream } from '@haas/shared';
import { Prisma, StudentProfile } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUTH_USER_SELECT, AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AcademicDto } from './dto/academic.dto';

type Tx = Prisma.TransactionClient;

const toState = (gender: AuthUser['gender'], p: StudentProfile | null): RegistrationState => ({
  step: !p ? 'academic' : p.antiRaggingAck ? 'complete' : 'consent',
  profile: p && {
    gender: gender!,
    rollNo: p.rollNo,
    batch: p.batch,
    year: p.year,
    stream: p.stream as Stream, // validated against STREAMS on write
    category: (p.category ?? undefined) as Category | undefined,
    antiRaggingAck: p.antiRaggingAck,
    antiRaggingAckAt: p.antiRaggingAckAt?.toISOString() ?? null,
  },
});

/**
 * Steps 2 and 3 of student registration. Step 1 (personal details) is POST /auth/register.
 * Academic details (including gender) stay editable until consent is given; after that they
 * are locked, because gender decides which hostels a student can ever see.
 */
@Injectable()
export class RegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async state(user: AuthUser) {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: user.id } });
    return toState(user.gender, profile);
  }

  /** Locks the user row so concurrent registration calls for the same student serialize. */
  private async lockUser(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    return tx.studentProfile.findUnique({ where: { userId } });
  }

  async saveAcademic(user: AuthUser, dto: AcademicDto) {
    const [start, end] = dto.batch.split('-').map(Number);
    if (dto.year > end - start) {
      throw new BadRequestException(`year ${dto.year} is beyond the length of batch ${dto.batch}`);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await this.lockUser(tx, user.id);
        if (existing?.antiRaggingAck) {
          throw new ConflictException('Registration is complete. Contact the hostel office to change academic details.');
        }
        const data = { rollNo: dto.rollNo, batch: dto.batch, year: dto.year, stream: dto.stream, category: dto.category ?? null };
        const profile = await tx.studentProfile.upsert({
          where: { userId: user.id },
          create: { userId: user.id, ...data },
          update: data,
        });
        await tx.user.update({ where: { id: user.id }, data: { gender: dto.gender } });
        await this.audit.log(
          {
            actorId: user.id,
            action: 'registration.academic',
            entityType: 'StudentProfile',
            entityId: user.id,
            before: existing ? { ...pick(existing), gender: user.gender } : null,
            after: { ...data, gender: dto.gender },
          },
          tx,
        );
        return toState(dto.gender, profile);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This roll number is already registered');
      }
      throw e;
    }
  }

  /** Records consent and completes registration; a pending student becomes active. */
  async consent(user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const profile = await this.lockUser(tx, user.id);
      if (!profile) throw new BadRequestException('Complete your academic details first');
      if (profile.antiRaggingAck) throw new ConflictException('Registration is already complete');

      const ackAt = new Date();
      const updated = await tx.studentProfile.update({
        where: { userId: user.id },
        data: { antiRaggingAck: true, antiRaggingAckAt: ackAt },
      });
      await this.audit.log(
        {
          actorId: user.id,
          action: 'registration.consent',
          entityType: 'StudentProfile',
          entityId: user.id,
          before: { antiRaggingAck: false },
          after: { antiRaggingAck: true, antiRaggingAckAt: ackAt.toISOString() },
        },
        tx,
      );

      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: AUTH_USER_SELECT });
      let sessionUser = current;
      if (current.status === 'pending_verification') {
        sessionUser = await tx.user.update({ where: { id: user.id }, data: { status: 'active' }, select: AUTH_USER_SELECT });
        await this.audit.log(
          {
            actorId: user.id,
            action: 'user.status_change',
            entityType: 'User',
            entityId: user.id,
            before: { status: current.status },
            after: { status: 'active', reason: 'registration completed' },
          },
          tx,
        );
      }
      return { user: sessionUser, registration: toState(sessionUser.gender, updated) };
    });
  }
}

const pick = ({ rollNo, batch, year, stream, category }: StudentProfile) => ({ rollNo, batch, year, stream, category });
