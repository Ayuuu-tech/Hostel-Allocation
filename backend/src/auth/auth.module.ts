import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OtpService } from './otp.service';
import { TokensService } from './tokens.service';
import { TrustedDevicesService } from './trusted-devices.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: { algorithm: 'HS256', issuer: 'haas' },
        verifyOptions: { algorithms: ['HS256'], issuer: 'haas' },
      }),
    }),
    // Only applied where @UseGuards(ThrottlerGuard) is used (the auth endpoints). Two buckets:
    //  - "account": per IP + email, tight. Stops password guessing against one account.
    //  - "ip": per IP, generous. A whole campus can sit behind one NAT address, so a tight
    //    per-IP limit would lock everyone out during the allocation rush.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const ttl = Number(config.get('AUTH_RATE_TTL_SECONDS', 60)) * 1000;
        return [
          {
            name: 'account',
            ttl,
            limit: Number(config.get('AUTH_RATE_LIMIT', 10)),
            getTracker: (req: { ip?: string; body?: { email?: unknown } }) =>
              `${req.ip}|${String(req.body?.email ?? '').trim().toLowerCase()}`,
          },
          { name: 'ip', ttl, limit: Number(config.get('AUTH_IP_RATE_LIMIT', 300)) },
        ];
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokensService,
    OtpService,
    TrustedDevicesService,
    // Order matters: authenticate first, then check roles. Every route is protected unless @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokensService, OtpService, TrustedDevicesService],
})
export class AuthModule {}
