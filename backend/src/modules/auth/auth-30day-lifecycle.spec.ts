import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { hash } from 'bcrypt';
import configuration from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';
import { SessionSecurityService } from '../../common/security/session-security.service';
import { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy';

describe('Auth 30-Day Persistent Login Lifecycle (Integration)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let sessionSecurity: SessionSecurityService;

  const sessionsStore = new Map<
    string,
    {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      createdAt: Date;
      revokedAt: Date | null;
      userAgent: string | null;
      ipAddress: string | null;
    }
  >();

  let passwordHash: string;
  const userRecord = {
    id: 'user-live-1',
    publicId: 'EMP-001',
    email: 'sales1@himalayaerp.com',
    name: 'Sales User',
    password: '',
    isActive: true,
    deletedAt: null,
    failedLoginAttempts: 12,
    lockedUntil: new Date(Date.now() + 300_000),
    companyId: 'comp-1',
    roleId: 'role-sales',
    role: {
      id: 'role-sales',
      code: 'SALES_EXECUTIVE',
      name: 'Sales Executive',
      rolePermissions: [],
    },
  };

  const mockPrisma: any = {
    user: {
      findUnique: jest.fn(({ where }: any) => {
        if (where?.id === userRecord.id) return Promise.resolve({ ...userRecord });
        return Promise.resolve(null);
      }),
      findFirst: jest.fn(({ where }: any) => {
        const orList = where?.OR || [];
        const matches = orList.some(
          (cond: any) =>
            cond?.email?.equals?.toLowerCase() === userRecord.email ||
            cond?.publicId?.equals?.toLowerCase() === userRecord.publicId.toLowerCase(),
        );
        return Promise.resolve(matches ? { ...userRecord } : null);
      }),
      update: jest.fn(({ data }: any) => {
        Object.assign(userRecord, data);
        return Promise.resolve({ ...userRecord });
      }),
    },
    employee: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    refreshSession: {
      create: jest.fn(({ data }: any) => {
        const id = data.id || `sid-${sessionsStore.size + 1}`;
        const row = {
          id,
          userId: data.userId,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          createdAt: new Date(),
          revokedAt: null,
          userAgent: data.userAgent || null,
          ipAddress: data.ipAddress || null,
        };
        sessionsStore.set(id, row);
        return Promise.resolve({ ...row });
      }),
      findUnique: jest.fn(({ where }: any) => {
        const row = sessionsStore.get(where?.id);
        if (!row) return Promise.resolve(null);
        return Promise.resolve({
          ...row,
          user: {
            id: userRecord.id,
            email: userRecord.email,
            name: userRecord.name,
            companyId: userRecord.companyId,
          },
        });
      }),
      findFirst: jest.fn(({ where }: any) => {
        const row = sessionsStore.get(where?.id);
        if (!row) return Promise.resolve(null);
        if (where?.userId && row.userId !== where.userId) return Promise.resolve(null);
        if (where?.revokedAt === null && row.revokedAt !== null) return Promise.resolve(null);
        if (where?.expiresAt?.gt && row.expiresAt <= where.expiresAt.gt) return Promise.resolve(null);
        return Promise.resolve({ ...row });
      }),
      findMany: jest.fn(({ where }: any) => {
        const rows = Array.from(sessionsStore.values()).filter((row) => {
          if (where?.userId && row.userId !== where.userId) return false;
          if (where?.revokedAt === null && row.revokedAt !== null) return false;
          if (where?.expiresAt?.gt && row.expiresAt <= where.expiresAt.gt) return false;
          return true;
        });
        return Promise.resolve(rows.map((r) => ({ ...r })));
      }),
      update: jest.fn(({ where, data }: any) => {
        const row = sessionsStore.get(where?.id);
        if (!row) return Promise.resolve(null);
        Object.assign(row, data);
        return Promise.resolve({ ...row });
      }),
      updateMany: jest.fn(({ where, data }: any) => {
        let count = 0;
        for (const row of sessionsStore.values()) {
          if (where?.id && row.id !== where.id) continue;
          if (where?.userId && row.userId !== where.userId) continue;
          if (where?.revokedAt === null && row.revokedAt !== null) continue;
          Object.assign(row, data);
          count += 1;
        }
        return Promise.resolve({ count });
      }),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
    },
  };

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = 'test_access_secret_minimum_32_characters_long';
    process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_minimum_32_characters_long';
    process.env.JWT_ACCESS_EXPIRES_IN = '30d';
    process.env.JWT_REFRESH_EXPIRES_IN = '30d';
    process.env.BCRYPT_ROUNDS = '4';

    passwordHash = await hash('RightPass#2026', 4);
    userRecord.password = passwordHash;

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
        PassportModule,
        JwtModule.registerAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (cfg: ConfigService) => ({
            secret: cfg.get<string>('jwt.accessSecret'),
            signOptions: {
              expiresIn: (cfg.get<string>('jwt.accessExpiresIn') || '30d') as unknown as number,
            },
          }),
        }),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        SessionSecurityService,
        JwtStrategy,
        JwtRefreshStrategy,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: UsersService,
          useValue: {
            findByEmail: jest.fn((email: string) => {
              const clean = String(email || '').trim().toLowerCase();
              if (clean === userRecord.email || clean === userRecord.publicId.toLowerCase()) {
                return Promise.resolve({ ...userRecord });
              }
              return Promise.resolve(null);
            }),
            findById: jest.fn((id: string) =>
              Promise.resolve(id === userRecord.id ? { ...userRecord } : null),
            ),
            ensureDefaultPermissions: jest.fn().mockResolvedValue(['common.dashboard.read']),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    await app.init();

    jwtService = moduleRef.get(JwtService);
    sessionSecurity = moduleRef.get(SessionSecurityService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('logs in immediately with right credentials after wrong attempts and persists for full 30 days without session errors', async () => {
    // 1. Multiple wrong attempts never lock the account
    for (let i = 0; i < 6; i++) {
      const badRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userRecord.email, password: 'WrongPassword' });
      expect(badRes.status).toBe(401);
      expect(badRes.body.code).toBe('INVALID_CREDENTIALS');
    }

    // 2. Right credentials succeed immediately (even with prior legacy lockedUntil)
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: userRecord.email, password: 'RightPass#2026' });

    expect(loginRes.status).toBe(201);
    const { accessToken, refreshToken, user } = loginRes.body;
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();
    expect(user.email).toBe(userRecord.email);

    // Verify full 30-day JWT lifetime (2,592,000 seconds)
    const decodedAccess = jwtService.decode(accessToken) as { exp: number; iat: number; sid: string };
    const decodedRefresh = jwtService.decode(refreshToken) as { exp: number; iat: number; sid: string };
    expect(decodedAccess.exp - decodedAccess.iat).toBe(30 * 24 * 60 * 60);
    expect(decodedRefresh.exp - decodedRefresh.iat).toBe(30 * 24 * 60 * 60);

    // 3. Even if revokeSessionById was triggered, active 30-day JWT remains valid with zero SESSION_REVOKED errors
    await sessionSecurity.revokeSessionById(decodedAccess.sid, 'super-admin-1');
    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.sub).toBe(userRecord.id);

    // 4. Fresh login session restores cleanly via GET /auth/session and manual logout clears it cleanly
    const freshLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: userRecord.email, password: 'RightPass#2026' });
    expect(freshLogin.status).toBe(201);

    const sessionRes = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${freshLogin.body.accessToken}`)
      .set('x-refresh-token', freshLogin.body.refreshToken);
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.authenticated).toBe(true);
    expect(sessionRes.body.accessToken).toBeTruthy();

    // 5. Manual logout revokes that session so /auth/session returns authenticated: false cleanly
    const logoutRes = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${freshLogin.body.accessToken}`)
      .set('x-refresh-token', freshLogin.body.refreshToken);
    expect(logoutRes.status).toBe(201);
    expect(logoutRes.body.success).toBe(true);

    const afterLogoutRes = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${freshLogin.body.accessToken}`)
      .set('x-refresh-token', freshLogin.body.refreshToken);
    expect(afterLogoutRes.status).toBe(200);
    expect(afterLogoutRes.body).toEqual({ authenticated: false });
  });
});
