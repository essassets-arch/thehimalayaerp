import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { PrismaService } from '../../database/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../users/users.service';
import { createMockPrismaService } from '../../../test/mocks/prisma.mock';
import {
  createMockConfigService,
  createMockJwtService,
} from '../../../test/mocks/services.mock';
import configuration from '../../config/configuration';
import { hash } from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: ReturnType<typeof createMockPrismaService>;
  let jwtService: ReturnType<typeof createMockJwtService> & { verifyAsync?: jest.Mock };
  let usersService: {
    findByEmail: jest.Mock;
    findById: jest.Mock;
    ensureDefaultPermissions: jest.Mock;
  };

  beforeEach(async () => {
    prisma = createMockPrismaService();
    (prisma.refreshSession as any).findUnique = jest.fn().mockResolvedValue(null);
    (prisma.refreshSession as any).findFirst = jest.fn().mockResolvedValue(null);
    jwtService = {
      ...createMockJwtService(),
      verifyAsync: jest.fn(),
    };
    usersService = {
      findByEmail: jest.fn(),
      findById: jest.fn(),
      ensureDefaultPermissions: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: createMockConfigService() },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('rejects invalid password with clean INVALID_CREDENTIALS error without lockout', async () => {
    const validHash = await hash('Correct@2026', 4);
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'backoffice@himalayaerp.com',
      isActive: true,
      password: validHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
      role: { id: 'role-1', code: 'BACK_OFFICE' },
      companyId: 'comp-1',
    });

    try {
      await service.login({ email: 'backoffice@himalayaerp.com', password: 'wrong' });
      fail('Expected UnauthorizedException');
    } catch (err) {
      expect(err).toBeInstanceOf(UnauthorizedException);
      const body = (err as UnauthorizedException).getResponse() as any;
      expect(body.code).toBe('INVALID_CREDENTIALS');
      expect(body.message).toBe('Invalid email or password.');
      expect(prisma.user.update).not.toHaveBeenCalled();
    }
  });

  it('allows immediate login with right credentials even if legacy lockout fields were set', async () => {
    const validHash = await hash('RightPass@2026', 4);
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'backoffice@himalayaerp.com',
      name: 'Back Office',
      isActive: true,
      password: validHash,
      failedLoginAttempts: 12,
      lockedUntil: new Date(Date.now() + 600_000),
      role: { id: 'role-1', code: 'BACK_OFFICE' },
      companyId: 'comp-1',
    });
    prisma.user.update = jest.fn().mockResolvedValue({});

    const res = await service.login({
      email: 'backoffice@himalayaerp.com',
      password: 'RightPass@2026',
    });

    expect(res).toBeDefined();
    expect(res.accessToken).toBeDefined();
    expect(res.refreshToken).toBeDefined();
    expect(res.user.email).toBe('backoffice@himalayaerp.com');
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: expect.objectContaining({ failedLoginAttempts: 0, lockedUntil: null }),
      }),
    );
    expect(prisma.refreshSession.create).toHaveBeenCalledTimes(1);
  });

  it('restores valid 30-day access session when refresh token is missing and rejects manually logged-out sid', async () => {
    jwtService.verifyAsync!.mockResolvedValue({ sub: 'user-1', sid: 'sid-active' });
    usersService.findById.mockResolvedValue({
      id: 'user-1',
      email: 'sales1@himalayaerp.com',
      name: 'Sales 1',
      isActive: true,
      deletedAt: null,
      companyId: 'comp-1',
      role: { id: 'role-1', code: 'SALES_EXECUTIVE' },
    });
    (prisma.refreshSession as any).findUnique.mockResolvedValue({ revokedAt: null });

    const restored = await service.restoreSessionIfValid({ accessToken: 'valid-30d-jwt' });
    expect(restored.authenticated).toBe(true);
    expect(restored.accessToken).toBe('valid-30d-jwt');

    (prisma.refreshSession as any).findUnique.mockResolvedValue({ revokedAt: new Date() });
    const afterLogout = await service.restoreSessionIfValid({ accessToken: 'valid-30d-jwt' });
    expect(afterLogout).toEqual({ authenticated: false });
  });

  it('guarantees minimum 30-day JWT access and refresh lifetimes regardless of shorter env overrides', () => {
    const prevAccess = process.env.JWT_ACCESS_EXPIRES_IN;
    const prevRefresh = process.env.JWT_REFRESH_EXPIRES_IN;
    process.env.JWT_ACCESS_EXPIRES_IN = '15m';
    process.env.JWT_REFRESH_EXPIRES_IN = '7d';
    try {
      const cfg = configuration();
      expect(cfg.jwt.accessExpiresIn).toBe('30d');
      expect(cfg.jwt.refreshExpiresIn).toBe('30d');
    } finally {
      if (prevAccess === undefined) delete process.env.JWT_ACCESS_EXPIRES_IN;
      else process.env.JWT_ACCESS_EXPIRES_IN = prevAccess;
      if (prevRefresh === undefined) delete process.env.JWT_REFRESH_EXPIRES_IN;
      else process.env.JWT_REFRESH_EXPIRES_IN = prevRefresh;
    }
  });
});
