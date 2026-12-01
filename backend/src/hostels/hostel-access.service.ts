import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Hostel, Prisma } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { matchesRules } from './eligibility';

export const OPPOSITE_GENDER_MESSAGE = 'Hostels are gender-segregated. You cannot access this hostel.';
export const NOT_ELIGIBLE_MESSAGE = 'You are not eligible for this hostel.';
export const NOT_ASSIGNED_MESSAGE = 'This hostel is not assigned to you.';

/**
 * The single place that decides which hostels a user may see. Every hostel/room endpoint
 * (and later, room selection) goes through here, so the gender filter can't be skipped.
 *
 * - student: hostels of their own gender whose eligibility rules they match
 * - warden:  their assigned hostels
 * - admin:   everything
 */
@Injectable()
export class HostelAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Hostel ids the user may access, or `null` for "all" (admins). */
  async accessibleHostelIds(user: AuthUser): Promise<string[] | null> {
    if (user.role === 'admin') return null;

    if (user.role === 'warden') {
      const profile = await this.prisma.wardenProfile.findUnique({ where: { userId: user.id } });
      return profile?.assignedHostelIds ?? [];
    }

    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: user.id } });
    if (!profile || !user.gender) return [];
    const hostels = await this.prisma.hostel.findMany({
      where: { gender: user.gender },
      select: { id: true, eligibilityRules: { select: { stream: true, year: true, batch: true } } },
    });
    return hostels.filter((h) => matchesRules(profile, h.eligibilityRules)).map((h) => h.id);
  }

  /** Prisma filter restricting hostel queries to what the user may access. */
  async hostelWhere(user: AuthUser): Promise<Prisma.HostelWhereInput> {
    const ids = await this.accessibleHostelIds(user);
    return ids === null ? {} : { id: { in: ids } };
  }

  /** Throws 404 if the hostel doesn't exist, 403 if the user may not access it. */
  async assertCanAccess(user: AuthUser, hostelId: string): Promise<Hostel> {
    const hostel = await this.prisma.hostel.findUnique({ where: { id: hostelId } });
    if (!hostel) throw new NotFoundException('Hostel not found');

    const ids = await this.accessibleHostelIds(user);
    if (ids === null || ids.includes(hostelId)) return hostel;

    if (user.role === 'student') {
      throw new ForbiddenException(hostel.gender !== user.gender ? OPPOSITE_GENDER_MESSAGE : NOT_ELIGIBLE_MESSAGE);
    }
    throw new ForbiddenException(NOT_ASSIGNED_MESSAGE);
  }
}
