import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { AuthUser } from '../auth.types';
import { IS_PUBLIC, ROLES } from '../decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true; // sockets are authenticated by LiveGateway
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    if (!roles?.length) return true;

    const user: AuthUser = ctx.switchToHttp().getRequest().user;
    if (!roles.includes(user.role)) throw new ForbiddenException('You do not have access to this resource');
    return true;
  }
}
