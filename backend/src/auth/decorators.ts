import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthUser } from './auth.types';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const ALLOW_PENDING = 'allowPending';

/** Skips authentication entirely. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given roles. Without it, any authenticated user passes. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Lets users still in `pending_verification` through (e.g. to finish registration). */
export const AllowPending = () => SetMetadata(ALLOW_PENDING, true);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
