import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import {
  Controller,
  Post,
  Body,
  Req,
  Res,
  Get,
  UseGuards,
  Param,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from '../../common/decorators/public.decorator';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ElevationGuard } from '../../common/guards/elevation.guard';
import { Throttle } from '@nestjs/throttler';
import {
  AuthenticatedUser,
  AuthenticatedRequest,
} from '../../common/types/security.types';

const loginLimit = process.env.THROTTLE_LOGIN_LIMIT
  ? parseInt(process.env.THROTTLE_LOGIN_LIMIT, 10)
  : 15;

function extractClientIp(req: Request): string {
  const realIp = req.headers['x-real-ip'];
  if (realIp) {
    const clean = (Array.isArray(realIp) ? realIp[0] : String(realIp))
      .trim()
      .replace(/^::ffff:/i, '');
    if (clean) return clean;
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const first = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded))
      .split(',')[0]
      .trim()
      .replace(/^::ffff:/i, '');
    if (first) return first;
  }
  return String(req.ip || req.socket?.remoteAddress || 'unknown')
    .trim()
    .replace(/^::ffff:/i, '');
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: { limit: loginLimit, ttl: 60000 } })
  @Post('login')
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    const userAgent =
      (req.headers['x-client-user-agent'] as string) ||
      (req.headers['user-agent'] as string) ||
      undefined;
    const ip = extractClientIp(req);

    // Correct arg order: (loginDto, ipAddress, userAgent)
    const result = await this.authService.login(loginDto, ip, userAgent);

    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    res.cookie('refreshToken', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: thirtyDaysMs,
      expires: new Date(Date.now() + thirtyDaysMs),
    });

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Public()
  @UseGuards(JwtRefreshGuard)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('refresh')
  async refreshTokens(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const reqWithMeta = req as Request & {
      cookies?: Record<string, string>;
      user?: AuthenticatedUser;
    };
    const refreshToken = reqWithMeta.cookies?.refreshToken;

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token missing from cookie');
    }

    const userAgent =
      (req.headers['x-client-user-agent'] as string) ||
      (req.headers['user-agent'] as string) ||
      undefined;
    const ip = extractClientIp(req);
    const userId = reqWithMeta.user?.sub || '';

    const result = await this.authService.refreshTokens(
      userId,
      refreshToken,
      ip,
      userAgent,
    );

    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    res.cookie('refreshToken', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: thirtyDaysMs,
      expires: new Date(Date.now() + thirtyDaysMs),
    });

    return { accessToken: result.accessToken, user: result.user };
  }

  @Public()
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const reqWithMeta = req as Request & {
      cookies?: Record<string, string>;
      user?: AuthenticatedUser;
    };
    const refreshToken = reqWithMeta.cookies?.refreshToken;
    const authHeader = req.headers.authorization;
    const accessToken =
      (typeof authHeader === 'string'
        ? authHeader.replace(/^Bearer\s+/i, '').trim()
        : '') ||
      reqWithMeta.cookies?.accessToken ||
      reqWithMeta.cookies?.token ||
      reqWithMeta.cookies?.himalaya_token;

    if (refreshToken || accessToken) {
      await this.authService.logout(
        reqWithMeta.user?.sub || '',
        refreshToken,
        accessToken,
      );
    }

    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/auth/refresh',
    });

    return { success: true };
  }

  @RequirePermissions('admin.auth.read')
  @UseGuards(JwtAuthGuard)
  @Get('me')
  getProfile(@CurrentUser() user: Record<string, unknown>) {
    return user;
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 3600000 } })
  @Post('forgot-password')
  async forgotPassword(@Body() dto: { email: string }) {
    await this.authService.requestPasswordReset(dto.email);
    return {
      success: true,
      message: 'If the email exists, a reset link has been sent.',
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('reset-password')
  async resetPassword(@Body() dto: { token: string; newPassword: string }) {
    await this.authService.confirmPasswordReset(dto.token, dto.newPassword);
    return { success: true };
  }

  @RequirePermissions('admin.users.unlock')
  @UseGuards(JwtAuthGuard, ElevationGuard)
  @Post('unlock/:userId')
  async unlockAccount(@Param('userId') userId: string) {
    await this.authService.unlockAccount(userId);
    return { success: true, message: 'Account unlocked successfully.' };
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('elevate')
  async elevate(
    @Body() dto: { password: string },
    @Req() req: Record<string, unknown>,
  ) {
    const authenticatedReq = req as unknown as AuthenticatedRequest;
    return this.authService.createElevationSession(
      authenticatedReq.user.sub,
      dto.password,
    );
  }
}
