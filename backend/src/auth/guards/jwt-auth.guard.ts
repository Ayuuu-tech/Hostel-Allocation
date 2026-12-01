import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessTokenPayload, AUTH_USER_SELECT } from '../auth.types';
import { ALLOW_PENDING, IS_PUBLIC } from '../decorators';
import { accountLocked, lockThreshold, STATUS_DENIED_MESSAGE } from '../status-policy';

/**
 * Global guard. Verifies the bearer token, then loads the user fresh from the DB so
 * role and status changes (e.g. a suspension) take effect on the very next request.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.lockAfter = lockThreshold(config.get('LOGIN_LOCK_THRESHOLD'));
  }

  private readonly lockAfter: number;

  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true; // sockets are authenticated by LiveGateway
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: unknown }>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Missing access token');

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    const found = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { ...AUTH_USER_SELECT, lockedAt: true } });
    if (!found) throw new UnauthorizedException('Invalid or expired access token');
    const { lockedAt, ...user } = found;
    if (lockedAt) throw accountLocked(this.lockAfter);

    const allowPending = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING, targets);
    if (user.status !== 'active' && !(allowPending && user.status === 'pending_verification')) {
      throw new ForbiddenException(STATUS_DENIED_MESSAGE[user.status]);
    }

    req.user = { ...user, sessionId: payload.fid };
    return true;
  }
}
