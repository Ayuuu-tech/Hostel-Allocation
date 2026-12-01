import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService } from './auth.service';
import { AuthUser } from './auth.types';
import { AllowPending, CurrentUser, Public } from './decorators';
import { LoginDto } from './dto/login.dto';
import { OtpResendDto, OtpVerifyDto } from './dto/otp.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password.dto';
import { RegisterDto } from './dto/register.dto';
import { OtpService } from './otp.service';
import { IssuedTokens } from './tokens.service';

export const REFRESH_COOKIE = 'haas_rt';
export const TRUSTED_COOKIE = 'haas_td';

const metaOf = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('NODE_ENV') === 'production',
      path: '/api/auth',
    };
  }

  /** Refresh token travels only in an httpOnly cookie; the access token is returned in the body. */
  private respond(res: Response, user: AuthUser, tokens: IssuedTokens) {
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...this.cookieOptions(), expires: tokens.refreshTokenExpiresAt });
    return { user, accessToken: tokens.accessToken, expiresIn: tokens.accessTokenExpiresIn };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto, { ...metaOf(req), trustedToken: req.cookies?.[TRUSTED_COOKIE] });
    return 'otp' in result ? result.otp : this.respond(res, result.user, result.tokens);
  }

  // Refresh needs the secret httpOnly cookie, so there is nothing to guess: only the generous
  // per-IP limit applies. (Every full page load calls this once to restore the session.)
  @Public()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ account: true })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token: string | undefined = req.cookies?.[REFRESH_COOKIE];
    if (!token) throw new UnauthorizedException('Session expired. Please sign in again.');
    try {
      const { user, tokens } = await this.auth.refresh(token, metaOf(req));
      return this.respond(res, user, tokens);
    } catch (e) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw e;
    }
  }

  // Code endpoints skip the throttler: a challenge can only be created through the throttled
  // endpoints, and each one allows 5 wrong codes and 5 sends with a 60 s gap.
  @Public()
  @SkipThrottle()
  @Post('otp/verify')
  @HttpCode(200)
  async verifyOtp(@Body() dto: OtpVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, tokens, trusted } = await this.auth.completeOtp(dto, metaOf(req));
    if (trusted) res.cookie(TRUSTED_COOKIE, trusted.token, { ...this.cookieOptions(), expires: trusted.expiresAt });
    return this.respond(res, user, tokens);
  }

  @Public()
  @SkipThrottle()
  @Post('otp/resend')
  @HttpCode(200)
  resendOtp(@Body() dto: OtpResendDto) {
    return this.otp.resend(dto.challengeId);
  }

  // Both are throttled per IP + email like login, on top of the OTP limits.
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('password/forgot')
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('password/reset')
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @AllowPending()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
