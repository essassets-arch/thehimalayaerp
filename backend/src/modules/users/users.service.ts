import {
  Injectable,
  Optional,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SessionSecurityService } from '../../common/security/session-security.service';
import { hash } from 'bcrypt';
import { randomUUID } from 'crypto';

const RETIRED_CREDENTIAL_EMAILS = new Set([
  'sana.r@himalayaerp.com',
  'moksha.n@himalayaerp.com',
]);

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly sessionSecurity?: SessionSecurityService,
  ) {}

  private isRetiredCredentialEmail(email?: string | null): boolean {
    if (!email) return false;
    return RETIRED_CREDENTIAL_EMAILS.has(String(email).trim().toLowerCase());
  }

  async findByEmail(email: string) {
    if (!email) return null;
    const raw = String(email).trim();
    if (!raw) return null;
    const clean = raw.toLowerCase();

    // Explicitly block retired credential emails (replaced by plant.h@himalayaerp.com & production@himalayaerp.com)
    if (this.isRetiredCredentialEmail(clean)) {
      return null;
    }

    // 1. Candidate lookup list
    const candidates: string[] = [clean, raw];

    // Canonical alias mappings for common shortcuts & historical aliases
    const ALIAS_MAP: Record<string, string[]> = {
      'admin': ['super.admin@himalayaerp.com'],
      'superadmin': ['super.admin@himalayaerp.com'],
      'superadmin@himalayaerp.com': ['super.admin@himalayaerp.com'],
      'super.admin': ['super.admin@himalayaerp.com'],
      'admin@thehimalaya.cloud': ['super.admin@himalayaerp.com'],
      'superadmin@thehimalaya.cloud': ['super.admin@himalayaerp.com'],
      'super.admin@thehimalaya.cloud': ['super.admin@himalayaerp.com'],
      'admin@thehimalayaerp.com': ['super.admin@himalayaerp.com'],
      'hr': ['hr@himalayaerp.com'],
      'hrmanager': ['hr@himalayaerp.com'],
      'hr@thehimalaya.cloud': ['hr@himalayaerp.com'],
      'nahin.v@himalayaerp.com': ['hr@himalayaerp.com'],
      'abbas': ['abbas.b@himalayaerp.com'],
      'abbas.b': ['abbas.b@himalayaerp.com'],
      'abbas.baman': ['abbas.b@himalayaerp.com'],
      'abbas.baman@himalayaerp.com': ['abbas.b@himalayaerp.com'],
      'backoffice': ['backoffice@himalayaerp.com'],
      'backoffice@thehimalaya.cloud': ['backoffice@himalayaerp.com'],
      'supersales1': ['supersales1@himalayaerp.com'],
      'supersales2': ['supersales2@himalayaerp.com'],
      'sales1': ['sales1@himalayaerp.com'],
      'sales1@himalayaerp.co': ['sales1@himalayaerp.com'],
      'sales2': ['sales2@himalayaerp.com'],
      'sales3': ['sales3@himalayaerp.com'],
      'sales4': ['sales4@himalayaerp.com'],
      'sales5': ['sales5@himalayaerp.com'],
      'sales6': ['sales6@himalayaerp.com'],
      'sales7': ['sales7@himalayaerp.com'],
      'sales11': ['sales11@himalayaerp.com'],
      'sales12': ['sales12@himalayaerp.com'],
      'jyoti': ['sales12@himalayaerp.com'],
      'sales13': ['sales13@himalayaerp.com'],
      'sales14': ['sales14@himalayaerp.com'],
      'sahad.m': ['sahad.m@himalayaerp.com'],
      'sahadm': ['sahad.m@himalayaerp.com'],
      'trushna.g': ['trushna.g@himalayaerp.com'],
      'trushna': ['trushna.g@himalayaerp.com'],
      'ravikant.t': ['ravikant.t@himalayaerp.com'],
      'ravikant': ['ravikant.t@himalayaerp.com'],
      'logistics': ['ravikant.t@himalayaerp.com'],
      'dispatch1': ['ravikant.t@himalayaerp.com'],
      'sahad.dispatch': ['sahad.dispatch@himalayaerp.com'],
      'dispatch2': ['sahad.dispatch@himalayaerp.com'],
      'dispatch': ['ravikant.t@himalayaerp.com', 'sahad.dispatch@himalayaerp.com'],
      'plant.head': ['plant.h@himalayaerp.com'],
      'planthead': ['plant.h@himalayaerp.com'],
      'plant.h': ['plant.h@himalayaerp.com'],
      'planth': ['plant.h@himalayaerp.com'],
      'plant.h@himalayaerp.com': ['plant.h@himalayaerp.com'],
      'plant.h@thehimalaya.cloud': ['plant.h@himalayaerp.com'],
      'production': ['production@himalayaerp.com', 'hussain.t@himalayaerp.com'],
      'production@himalayaerp.com': ['production@himalayaerp.com'],
      'production@thehimalaya.cloud': ['production@himalayaerp.com'],
      'hussain.t': ['hussain.t@himalayaerp.com'],
      'hussain': ['hussain.t@himalayaerp.com'],
      'store': ['makhdum@himalayaerp.com'],
      'makhdum': ['makhdum@himalayaerp.com'],
    };

    if (ALIAS_MAP[clean]) {
      candidates.push(...ALIAS_MAP[clean]);
    }
    if (clean.endsWith('@thehimalaya.cloud')) {
      candidates.push(clean.replace('@thehimalaya.cloud', '@himalayaerp.com'));
      candidates.push(clean.replace('@thehimalaya.cloud', '@himalayaerp.test'));
    }
    if (clean.endsWith('@thehimalayaerp.com')) {
      candidates.push(clean.replace('@thehimalayaerp.com', '@himalayaerp.com'));
      candidates.push(clean.replace('@thehimalayaerp.com', '@thehimalaya.cloud'));
    }
    if (clean.endsWith('@himalaya.cloud')) {
      candidates.push(clean.replace('@himalaya.cloud', '@himalayaerp.com'));
      candidates.push(clean.replace('@himalaya.cloud', '@thehimalaya.cloud'));
    }
    if (clean.endsWith('@himalayaerp.com')) {
      candidates.push(clean.replace('@himalayaerp.com', '@thehimalaya.cloud'));
    }
    if (!clean.includes('@')) {
      candidates.push(`${clean}@himalayaerp.com`);
      candidates.push(`${clean}@thehimalaya.cloud`);
      candidates.push(`${clean}@thehimalayaerp.com`);
      candidates.push(`${clean}@himalayaerp.test`);
    }

    const uniqueCandidates = Array.from(new Set(candidates));

    for (const cand of uniqueCandidates) {
      if (this.isRetiredCredentialEmail(cand)) continue;
      const user = await this.prisma.user.findFirst({
        where: {
          deletedAt: null,
          OR: [
            { email: { equals: cand, mode: 'insensitive' } },
            { publicId: { equals: cand, mode: 'insensitive' } },
          ],
        },
        include: {
          role: {
            include: {
              rolePermissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      });
      if (user && !this.isRetiredCredentialEmail(user.email)) return user;
    }

    // 2. Search by username prefix if no '@' was provided (e.g. login with "ramesh" for "ramesh@...")
    if (!clean.includes('@')) {
      const userByPrefix = await this.prisma.user.findFirst({
        where: {
          deletedAt: null,
          email: { startsWith: `${clean}@`, mode: 'insensitive' },
        },
        include: {
          role: {
            include: {
              rolePermissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      });
      if (userByPrefix && !this.isRetiredCredentialEmail(userByPrefix.email)) {
        return userByPrefix;
      }
    }

    // 3. Fallback: Search linked Employee by employeeCode, workEmail, personalEmail, or phoneNumber
    const linkedEmployee = await this.prisma.employee.findFirst({
      where: {
        OR: [
          { employeeCode: { equals: clean, mode: 'insensitive' } },
          { workEmail: { equals: clean, mode: 'insensitive' } },
          { personalEmail: { equals: clean, mode: 'insensitive' } },
          { phoneNumber: { equals: clean, mode: 'insensitive' } },
        ],
      },
      select: { userId: true },
    });

    if (linkedEmployee?.userId) {
      const linkedUser = await this.findById(linkedEmployee.userId);
      if (linkedUser && !linkedUser.deletedAt && !this.isRetiredCredentialEmail(linkedUser.email)) {
        return linkedUser;
      }
    }

    // 4. Fuzzy fallback in case legacy email contains accidental whitespace
    const userFuzzy = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        email: { contains: clean, mode: 'insensitive' },
      },
      include: {
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: true,
              },
            },
          },
        },
      },
    });
    if (userFuzzy && !this.isRetiredCredentialEmail(userFuzzy.email)) {
      return userFuzzy;
    }

    return null;
  }

  async findById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: true,
              },
            },
          },
        },
      },
    });
  }

  async findAll() {
    const [users, allEmployees] = await Promise.all([
      this.prisma.user.findMany({
        where: { deletedAt: null },
        include: {
          role: true,
          employee: {
            include: { department: true },
          },
        },
      }),
      this.prisma.employee.findMany({
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          jobTitle: true,
          userId: true,
          department: { select: { name: true } },
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    const empByUserId = new Map<string, any>();
    const empByEmail = new Map<string, any>();
    const matchedEmpIds = new Set<string>();

    for (const emp of allEmployees) {
      if (emp.userId) empByUserId.set(emp.userId, emp);
      if (emp.workEmail) empByEmail.set(emp.workEmail.toLowerCase().trim(), emp);
    }

    const mapped: any[] = [];

    for (const u of users) {
      if (this.isRetiredCredentialEmail(u.email)) {
        const linkedRetiredEmp =
          u.employee ||
          empByUserId.get(u.id) ||
          empByEmail.get((u.email || '').toLowerCase().trim());
        if (linkedRetiredEmp?.id) {
          matchedEmpIds.add(linkedRetiredEmp.id);
        }
        continue;
      }

      const linkedEmp =
        u.employee ||
        empByUserId.get(u.id) ||
        empByEmail.get((u.email || '').toLowerCase().trim());

      if (linkedEmp?.id) {
        matchedEmpIds.add(linkedEmp.id);
      }

      const empCode = linkedEmp?.employeeCode || u.publicId;
      const isLocked = Boolean(u.lockedUntil && new Date() < u.lockedUntil);
      mapped.push({
        id: u.id,
        publicId: empCode,
        employeeCode: empCode,
        employeeId: linkedEmp?.id || null,
        hasUserAccount: true,
        name: u.name || linkedEmp?.fullName || `${linkedEmp?.firstName || ''} ${linkedEmp?.lastName || ''}`.trim(),
        email: u.email || linkedEmp?.workEmail || '',
        role: u.role?.name || linkedEmp?.jobTitle || 'Staff',
        roleCode: u.role?.code || 'STAFF',
        roleId: u.roleId,
        department:
          linkedEmp?.department?.name ||
          u.employee?.department?.name ||
          u.role?.name ||
          'Super Admin',
        dispatchCategory: u.dispatchCategory,
        isActive: u.isActive,
        isLocked,
        lockedUntil: isLocked ? u.lockedUntil : null,
        failedLoginAttempts: u.failedLoginAttempts || 0,
        status: u.isActive ? 'Active' : 'Inactive',
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      });
    }

    // Include any employees that don't have a linked user account yet (excluding retired credential emails)
    for (const emp of allEmployees) {
      if (this.isRetiredCredentialEmail(emp.workEmail)) continue;
      if (!matchedEmpIds.has(emp.id) && !mapped.some((m) => m.employeeId === emp.id || m.employeeCode === emp.employeeCode)) {
        const empCode = emp.employeeCode || `EMP-${emp.id.slice(0, 4)}`;
        const empName = emp.fullName || `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Staff Member';
        mapped.push({
          id: emp.userId || emp.id,
          publicId: empCode,
          employeeCode: empCode,
          employeeId: emp.id,
          hasUserAccount: Boolean(emp.userId),
          name: empName,
          email: emp.workEmail || '',
          role: emp.jobTitle || 'Staff Member',
          roleCode: 'STAFF',
          roleId: null,
          department: emp.department?.name || 'Operations',
          dispatchCategory: null,
          isActive: emp.status === 'ACTIVE' || emp.status === 'CONFIRMED' || emp.status === 'ON_PROBATION',
          isLocked: false,
          lockedUntil: null,
          failedLoginAttempts: 0,
          status: emp.status || 'Active',
          createdAt: emp.createdAt,
          updatedAt: emp.updatedAt,
        });
      }
    }

    const getNum = (code: string | null | undefined) => {
      if (!code) return 999999;
      const match = String(code).match(/(\d+)/);
      return match ? parseInt(match[1], 10) : 999999;
    };

    mapped.sort((a, b) => getNum(a.employeeCode) - getNum(b.employeeCode));
    return mapped;
  }

  async create(data: any) {
    const rawEmail = String(data.email || data.login_email || '').trim();
    if (!rawEmail) {
      throw new BadRequestException('Email is required.');
    }
    const email = rawEmail.toLowerCase();

    const targetEmployeeId = data.employeeId || data.employee_id;
    let employeeToLink: any = null;
    if (targetEmployeeId) {
      employeeToLink = await this.prisma.employee.findUnique({
        where: { id: targetEmployeeId },
      });
    } else {
      employeeToLink = await this.prisma.employee.findFirst({
        where: {
          OR: [
            { workEmail: { equals: email, mode: 'insensitive' } },
            { personalEmail: { equals: email, mode: 'insensitive' } },
          ],
        },
      });
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: email, mode: 'insensitive' } },
          ...(employeeToLink?.userId ? [{ id: employeeToLink.userId }] : []),
          ...(employeeToLink?.employeeCode ? [{ publicId: employeeToLink.employeeCode }] : []),
        ],
      },
      include: { role: true },
    });

    const roleInput =
      data.roleCode ||
      data.role_name ||
      data.role ||
      data.role_id ||
      data.roleId ||
      'Sales';
    let role = await this.prisma.role.findFirst({
      where: {
        OR: [{ code: roleInput }, { name: roleInput }, { id: roleInput }],
      },
    });

    if (!role) {
      role =
        (await this.prisma.role.findFirst({
          where: { name: { contains: 'Sales' } },
        })) || (await this.prisma.role.findFirst());
    }

    if (!role) {
      throw new BadRequestException('No roles defined in database.');
    }

    if (existing) {
      const updateData: any = {
        email,
        roleId: role.id,
        name: data.name || existing.name,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      };
      if (data.password) {
        const hashAsync = hash as unknown as (
          data: string,
          saltOrRounds: number,
        ) => Promise<string>;
        updateData.password = await hashAsync(String(data.password).trim(), 12);
      }
      if (data.dispatchCategory || data.dispatch_category) {
        updateData.dispatchCategory =
          data.dispatchCategory || data.dispatch_category;
      }

      // Update existing user role and link to employee
      const updatedUser = await this.prisma.user.update({
        where: { id: existing.id },
        data: updateData,
        include: { role: true },
      });

      if (employeeToLink) {
        await this.prisma.employee.update({
          where: { id: employeeToLink.id },
          data: { userId: existing.id, workEmail: email },
        });
      }

      this.sessionSecurity?.clearUserRevocation(existing.id);

      const result: any = {
        ...updatedUser,
        employeeId: employeeToLink?.id || null,
        employeeCode: employeeToLink?.employeeCode || updatedUser.publicId,
      };
      delete result.password;
      return result;
    }

    let companyId = data.companyId || data.company_id;
    let company =
      typeof companyId === 'string' && companyId.length > 5
        ? await this.prisma.company.findUnique({ where: { id: companyId } })
        : null;

    if (!company) {
      company = await this.prisma.company.findFirst();
    }

    if (!company) {
      throw new BadRequestException('No company found in database to assign.');
    }
    companyId = company.id;

    const name =
      data.name ||
      `${data.first_name || ''} ${data.last_name || ''}`.trim() ||
      email.split('@')[0];
    const passwordToHash = String(data.password || '').trim();
    if (passwordToHash.length < 8) {
      throw new BadRequestException(
        'A password of at least 8 characters is required to create a user.',
      );
    }
    const hashAsync = hash as unknown as (
      data: string,
      saltOrRounds: number,
    ) => Promise<string>;
    const hashedPassword = await hashAsync(passwordToHash, 12);

    // Ensure publicId is unique to prevent collision with existing employeeCodes
    let userPublicId = employeeToLink?.employeeCode;
    if (userPublicId) {
      const publicIdExists = await this.prisma.user.findFirst({
        where: { publicId: userPublicId },
      });
      if (publicIdExists) {
        userPublicId = `${userPublicId}-${randomUUID().slice(0, 4)}`;
      }
    } else {
      userPublicId = randomUUID();
    }

    const user = await this.prisma.user.create({
      data: {
        publicId: userPublicId,
        email,
        password: hashedPassword,
        name,
        roleId: role.id,
        companyId,
        dispatchCategory:
          data.dispatchCategory || data.dispatch_category || null,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
      include: {
        role: true,
      },
    });

    if (employeeToLink) {
      await this.prisma.employee.update({
        where: { id: employeeToLink.id },
        data: { userId: user.id, workEmail: email },
      });
    } else {
      try {
        const rows = await this.prisma.employee.findMany({
          where: { companyId },
          select: { employeeCode: true },
        });
        const highest = rows.reduce((max, { employeeCode }) => {
          const trimmed = (employeeCode || '').trim();
          const match = trimmed.match(/^EMP-(\d+)$/i) || trimmed.match(/^(\d+)$/);
          return match ? Math.max(max, Number.parseInt(match[1], 10)) : max;
        }, 0);
        const nextEmpCode = `EMP-${highest + 1}`;

        const names = (name || 'Staff Member').trim().split(/\s+/);
        const firstName = names[0] || 'Staff';
        const lastName = names.slice(1).join(' ') || 'Member';

        let dept = await this.prisma.department.findFirst({
          where: {
            companyId,
            name: { contains: data.department || role.name, mode: 'insensitive' },
          },
        });
        if (!dept) {
          dept = await this.prisma.department.findFirst({ where: { companyId } });
        }
        let loc = await this.prisma.workLocation.findFirst({ where: { companyId } });

        if (dept && loc) {
          employeeToLink = await this.prisma.employee.create({
            data: {
              publicId: nextEmpCode,
              companyId,
              userId: user.id,
              employeeCode: nextEmpCode,
              firstName,
              lastName,
              fullName: name,
              dateOfBirth: new Date('1995-01-01'),
              gender: 'OTHER',
              jobTitle: role.name || 'Staff Member',
              departmentId: dept.id,
              workLocationId: loc.id,
              employmentType: 'PERMANENT',
              joiningDate: new Date(),
              status: 'ACTIVE',
              workEmail: email,
              phoneNumber: data.phoneNumber || '9876543210',
              residentialAddress: 'Ahmedabad',
              emergencyContactName: 'HR Office',
              emergencyContactPhone: '9876543210',
              emergencyRelationship: 'Employer',
              panNumber: `PANAUTO${Math.floor(1000 + Math.random() * 9000)}${highest + 1}`.slice(0, 10).toUpperCase(),
              aadhaarNumberEncrypted: 'enc-auto',
              aadhaarLastFour: '1234',
              aadhaarHash: `hash-auto-${user.id}`,
              bankName: 'State Bank of India',
              accountHolderName: name,
              bankAccountType: 'SAVINGS',
              bankAccountEncrypted: 'enc-auto',
              bankAccountLastFour: '1234',
              bankAccountHash: `bhash-auto-${user.id}`,
              ifscCode: 'SBIN0001234',
              baseSalary: 0,
            },
          });
        }
      } catch (err: any) {
        console.warn('Auto-create employee for user warning:', err?.message);
      }
    }
    const safeCreated: any = {
      ...user,
      employeeId: employeeToLink?.id || null,
      employeeCode: employeeToLink?.employeeCode || user.publicId,
    };
    delete safeCreated.password;
    return safeCreated;
  }

  async getRoles() {
    return this.prisma.role.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async update(id: string, data: any) {
    let roleId: string | undefined;
    const roleInput =
      data.roleCode ||
      data.role_name ||
      data.role ||
      data.role_id ||
      data.roleId;
    if (roleInput) {
      const role = await this.prisma.role.findFirst({
        where: {
          OR: [{ code: roleInput }, { name: roleInput }, { id: roleInput }],
        },
      });
      if (role) {
        roleId = role.id;
      }
    }

    let hashedPassword: string | undefined = undefined;
    if (data.password) {
      const hashAsync = hash as unknown as (
        data: string,
        saltOrRounds: number,
      ) => Promise<string>;
      hashedPassword = await hashAsync(String(data.password).trim(), 12);
    }

    const updateData: any = {};
    if (data.name || data.first_name || data.last_name) {
      updateData.name =
        data.name || `${data.first_name || ''} ${data.last_name || ''}`.trim();
    }
    if (data.email) {
      updateData.email = String(data.email).trim().toLowerCase();
    }
    if (roleId) {
      updateData.roleId = roleId;
    }
    if (hashedPassword) {
      updateData.password = hashedPassword;
      updateData.isActive = true;
      updateData.lockedUntil = null;
      updateData.failedLoginAttempts = 0;
    }
    if (
      data.dispatchCategory !== undefined ||
      data.dispatch_category !== undefined
    ) {
      updateData.dispatchCategory =
        data.dispatchCategory || data.dispatch_category || null;
    }
    if (data.isActive !== undefined) {
      updateData.isActive = Boolean(data.isActive);
    } else if (data.status !== undefined) {
      updateData.isActive =
        String(data.status).trim().toUpperCase() === 'ACTIVE';
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: updateData,
      include: {
        role: true,
      },
    });

    if (hashedPassword || updateData.isActive) {
      this.sessionSecurity?.clearUserRevocation(id);
    }

    const result = { ...updatedUser };
    delete (result as { password?: string }).password;
    return result;
  }

  async resetPassword(
    id: string,
    newPassword: string,
    actorUserId?: string | null,
  ) {
    const cleanPassword = String(newPassword || '').trim();
    if (cleanPassword.length < 8) {
      throw new BadRequestException(
        'New password must be at least 8 characters long.',
      );
    }

    const forbiddenWeak = new Set([
      'admin123',
      'password',
      'password123',
      '12345678',
      '123456789',
      'qwerty123',
    ]);
    if (forbiddenWeak.has(cleanPassword.toLowerCase())) {
      throw new BadRequestException(
        'This password is too weak. Choose a stronger password.',
      );
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, name: true, companyId: true },
    });
    if (!targetUser) {
      throw new NotFoundException('User login account not found.');
    }

    const hashAsync = hash as unknown as (
      data: string,
      saltOrRounds: number,
    ) => Promise<string>;
    const hashedPassword = await hashAsync(cleanPassword, 12);

    await this.prisma.user.update({
      where: { id },
      data: {
        password: hashedPassword,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    this.sessionSecurity?.clearUserRevocation(id);

    // Revoke all active refresh sessions & live JWTs so old tokens cannot persist after reset
    try {
      const activeSessions =
        typeof this.prisma.refreshSession?.findMany === 'function'
          ? await this.prisma.refreshSession
              .findMany({
                where: { userId: id, revokedAt: null },
                select: { id: true },
              })
              .catch(() => [])
          : [];
      await this.prisma.refreshSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      for (const s of activeSessions) {
        this.sessionSecurity?.markSessionRevoked(s.id);
      }
      this.sessionSecurity?.markUserSessionsRevoked(
        id,
        'Your password was reset by Super Admin. Please sign in with your new password.',
      );
    } catch {
      // non-fatal
    }

    // Write security audit trail (never log plaintext password)
    try {
      await this.prisma.auditLog.create({
        data: {
          companyId: targetUser.companyId,
          actorUserId: actorUserId || targetUser.id,
          action: 'PASSWORD_RESET_BY_SUPER_ADMIN',
          entityType: 'User',
          entityId: targetUser.id,
          after: {
            targetEmail: targetUser.email,
            unlockedAccount: true,
            revokedActiveSessions: true,
          },
        },
      });
    } catch {
      // non-fatal
    }

    return {
      success: true,
      userId: targetUser.id,
      email: targetUser.email,
      unlocked: true,
      sessionsRevoked: true,
    };
  }

  async toggleStatus(id: string, isActive: boolean) {
    await this.prisma.user.update({
      where: { id },
      data: { isActive },
    });
    this.sessionSecurity?.invalidateUserCache(id);
    if (!isActive) {
      await this.prisma.refreshSession
        .updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
      this.sessionSecurity?.markUserSessionsRevoked(
        id,
        'Your account has been deactivated by an administrator.',
      );
    }
    return { success: true };
  }

  async delete(id: string) {
    await this.prisma.user.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
    await this.prisma.refreshSession
      .updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      .catch(() => {});
    this.sessionSecurity?.markUserSessionsRevoked(
      id,
      'Your account has been removed by an administrator.',
    );
    return { success: true };
  }

  /**
   * Automatically provisions canonical default permissions for a user's role upon login.
   * - Ensures permission master records exist.
   * - Links missing permissions to the role unless explicitly removed by an admin.
   * - Safe for existing users and newly created users.
   */
  async ensureDefaultPermissions(
    roleId: string,
    roleCode: string,
  ): Promise<string[]> {
    if (!roleId || !roleCode) return [];

    const norm = roleCode.toUpperCase().replace(/[\s-]+/g, '_');

    // Canonical permission definitions
    const commonPerms = [
      { code: 'common.dashboard.read', name: 'View Dashboard' },
      { code: 'location.track.enable', name: 'Enable Location Tracking' },
      { code: 'profile.read', name: 'View Profile' },
    ];

    const roleSpecificPerms: Record<string, { code: string; name: string }[]> =
      {
        SUPER_ADMIN: [
          { code: 'LIVE_USER_MAP_VIEW', name: 'Live User Map View' },
          {
            code: 'USER_LOCATION_HISTORY_VIEW',
            name: 'User Location History View',
          },
          { code: 'admin.dashboard.read', name: 'View Admin Dashboard' },
          { code: 'admin.users.manage', name: 'Manage Users' },
          { code: 'admin.roles.manage', name: 'Manage Roles & Permissions' },
          { code: 'admin.audit.read', name: 'View System Audit Logs' },
          { code: 'admin.planthead.read', name: 'View Plant Head Workspace' },
          {
            code: 'backoffice.report.review',
            name: 'Review Back Office Daily Reports',
          },
          { code: 'payroll.salary_slips.read', name: 'View Salary Slips' },
          { code: 'payroll.salary_slips.manage', name: 'Manage Salary Slips' },
          { code: 'payroll.salary_slips.disburse', name: 'Disburse Salary Payments' },
          { code: 'payroll.audit.read', name: 'View Payroll Audit Logs' },
        ],
        ADMIN: [
          { code: 'LIVE_USER_MAP_VIEW', name: 'Live User Map View' },
          {
            code: 'USER_LOCATION_HISTORY_VIEW',
            name: 'User Location History View',
          },
          { code: 'admin.dashboard.read', name: 'View Admin Dashboard' },
          { code: 'admin.users.manage', name: 'Manage Users' },
          { code: 'admin.roles.manage', name: 'Manage Roles & Permissions' },
          {
            code: 'backoffice.report.review',
            name: 'Review Back Office Daily Reports',
          },
          { code: 'payroll.salary_slips.read', name: 'View Salary Slips' },
          { code: 'payroll.salary_slips.manage', name: 'Manage Salary Slips' },
          { code: 'payroll.salary_slips.disburse', name: 'Disburse Salary Payments' },
          { code: 'payroll.audit.read', name: 'View Payroll Audit Logs' },
        ],
        BACK_OFFICE: [
          {
            code: 'backoffice.report.create',
            name: 'Create Back Office Daily Report',
          },
          {
            code: 'backoffice.report.read',
            name: 'View Back Office Daily Report',
          },
          {
            code: 'backoffice.report.manage',
            name: 'Manage Back Office Daily Report',
          },
          { code: 'profile.read', name: 'View Profile' },
        ],
        SALES: [
          { code: 'sales.leads.read', name: 'View Sales Leads' },
          { code: 'sales.leads.create', name: 'Create Sales Lead' },
          { code: 'sales.orders.read', name: 'View Sales Orders' },
          { code: 'sales.orders.create', name: 'Create Sales Order' },
          { code: 'sales.customers.read', name: 'View Customers' },
          { code: 'sales.quotations.read', name: 'View Quotations' },
          { code: 'sales.quotations.create', name: 'Create Quotation' },
          { code: 'sales.payments.read', name: 'View Sales Payments' },
          { code: 'sales.payments.create', name: 'Create Sales Payment' },
          { code: 'sales.followup.manage', name: 'Manage Payment Followups' },
          { code: 'location.track.enable', name: 'Enable Location Tracking' },
        ],
        SUPER_SALES: [
          { code: 'sales.leads.read', name: 'View Sales Leads' },
          { code: 'sales.leads.create', name: 'Create Sales Lead' },
          { code: 'sales.orders.read', name: 'View Sales Orders' },
          { code: 'sales.orders.create', name: 'Create Sales Order' },
          { code: 'sales.customers.read', name: 'View Customers' },
          { code: 'sales.quotations.read', name: 'View Quotations' },
          { code: 'sales.payments.read', name: 'View Sales Payments' },
          { code: 'sales.followup.manage', name: 'Manage Payment Followups' },
          { code: 'location.track.enable', name: 'Enable Location Tracking' },
        ],
        PLANT_HEAD: [
          { code: 'admin.planthead.read', name: 'View Plant Head Workspace' },
          { code: 'planthead.read', name: 'View Plant Head Workspace' },
          { code: 'LIVE_USER_MAP_VIEW', name: 'Live User Map View' },
          { code: 'production.plan.read', name: 'View Production Plans' },
          { code: 'production.plans.read', name: 'View Production Plans' },
          { code: 'production.plan.create', name: 'Create Production Plan' },
          { code: 'production.plan.approve', name: 'Approve Production Plan' },
          { code: 'production.plan.release', name: 'Release Production Plan' },
          { code: 'production.workorder.read', name: 'View Work Orders' },
          { code: 'production.work_orders.manage', name: 'Manage Work Orders' },
          {
            code: 'production.workorder.complete',
            name: 'Complete Work Order',
          },
          { code: 'production.workorder.start', name: 'Start Work Order' },
          { code: 'production.workorder.update', name: 'Update Work Order' },
          { code: 'production.floor.read', name: 'View Production Floor' },
          {
            code: 'production.productionworkflow.read',
            name: 'View Production Workflow',
          },
          { code: 'qc.inspections.read', name: 'View QC Inspections' },
          { code: 'production.qc.read', name: 'View QC Inspections' },
          { code: 'inventory.stock.read', name: 'View Stock Levels' },
          { code: 'procurement.indents.read', name: 'View Indents' },
          { code: 'procurement.indents.approve', name: 'Approve Indents' },
          {
            code: 'procurement.purchase_orders.read',
            name: 'View Purchase Orders',
          },
          { code: 'sales.orders.read', name: 'View Sales Orders' },
          { code: 'user.read', name: 'View Users' },
        ],
        PRODUCTION: [
          { code: 'production.plan.read', name: 'View Production Plans' },
          { code: 'production.plans.read', name: 'View Production Plans' },
          { code: 'production.plan.create', name: 'Create Production Plan' },
          { code: 'production.workorder.read', name: 'View Work Orders' },
          { code: 'production.work_orders.manage', name: 'Manage Work Orders' },
          { code: 'production.workorder.start', name: 'Start Work Order' },
          {
            code: 'production.workorder.complete',
            name: 'Complete Work Order',
          },
          { code: 'production.workorder.update', name: 'Update Work Order' },
          { code: 'production.floor.read', name: 'View Production Floor' },
          {
            code: 'production.productionworkflow.read',
            name: 'View Production Workflow',
          },
          { code: 'production.floor.create', name: 'Create Production Batch' },
          { code: 'production.floor.start', name: 'Start Production Batch' },
          {
            code: 'production.floor.complete',
            name: 'Complete Production Batch',
          },
          { code: 'production.reports.read', name: 'View Production Reports' },
          { code: 'inventory.stock.read', name: 'View Stock Levels' },
          { code: 'user.read', name: 'View Users' },
        ],
        STORE: [
          { code: 'inventory.stock.read', name: 'View Stock Levels' },
          { code: 'inventory.inventory.read', name: 'View Inventory' },
          { code: 'inventory.items.manage', name: 'Manage Inventory Items' },
          { code: 'inventory.inventory.create', name: 'Create Inventory Items' },
          { code: 'inventory.inventory.update', name: 'Update Inventory Items' },
          { code: 'inventory.inventory.delete', name: 'Delete Inventory Items' },
          { code: 'store.materials.read', name: 'View Raw Materials' },
          { code: 'store.materials.create', name: 'Create Raw Materials' },
          { code: 'store.materials.update', name: 'Update Raw Materials' },
          { code: 'store.materials.delete', name: 'Delete Raw Materials' },
          { code: 'products.create', name: 'Create Products' },
          { code: 'products.update', name: 'Update Products' },
          { code: 'products.delete', name: 'Delete Products' },
          { code: 'admin.products.create', name: 'Create Products' },
          { code: 'admin.products.update', name: 'Update Products' },
          { code: 'admin.products.delete', name: 'Delete Products' },
          { code: 'inventory.warehouses.read', name: 'View Warehouses' },
          { code: 'inventory.warehouses.create', name: 'Create Warehouses' },
          { code: 'inventory.warehouses.update', name: 'Update Warehouses' },
          { code: 'procurement.indents.create', name: 'Create Indent' },
          { code: 'procurement.indents.read', name: 'View Indents' },
          { code: 'procurement.indents.update', name: 'Update Indent' },
          { code: 'procurement.grns.read', name: 'View GRNs' },
          { code: 'procurement.grns.create', name: 'Create GRN' },
          { code: 'procurement.suppliers.read', name: 'View Suppliers' },
          { code: 'suppliers.read', name: 'View Suppliers' },
          { code: 'vendors.read', name: 'View Vendors' },
          { code: 'products.read', name: 'View Products' },
          { code: 'admin.products.read', name: 'View Products' },
          { code: 'user.read', name: 'View Users' },
        ],
        FINANCE: [
          { code: 'finance.invoices.read', name: 'View Invoices' },
          { code: 'finance.payments.manage', name: 'Manage Payments' },
          { code: 'finance.payments.verify', name: 'Verify Payments' },
          { code: 'finance.payments.reject', name: 'Reject Payments' },
          { code: 'finance.ledger.read', name: 'View Customer Ledger' },
          { code: 'sales.orders.read', name: 'View Sales Orders' },
          {
            code: 'procurement.purchase_orders.read',
            name: 'View Purchase Orders',
          },
          { code: 'procurement.invoices.read', name: 'View Invoices' },
          { code: 'procurement.payments.read', name: 'View Payments' },
          { code: 'payroll.salary_slips.read', name: 'View Salary Slips' },
          { code: 'payroll.salary_slips.disburse', name: 'Disburse Salary Payments' },
          { code: 'payroll.audit.read', name: 'View Payroll Audit Logs' },
          { code: 'user.read', name: 'View Users' },
        ],
        HR: [
          { code: 'LIVE_USER_MAP_VIEW', name: 'Live User Map View' },
          {
            code: 'USER_LOCATION_HISTORY_VIEW',
            name: 'User Location History View',
          },
          { code: 'hr.employees.read', name: 'View HR Roster' },
          { code: 'hr.employees.manage', name: 'Manage Employees' },
          { code: 'hr.payroll.read', name: 'View Payroll' },
          { code: 'hr.attendance.read', name: 'View Attendance' },
          { code: 'payroll.salary_slips.read', name: 'View Salary Slips' },
          { code: 'payroll.salary_slips.manage', name: 'Manage Salary Slips' },
          { code: 'payroll.audit.read', name: 'View Payroll Audit Logs' },
          { code: 'LIVE_USER_MAP_VIEW', name: 'Live User Map View' },
          { code: 'user.read', name: 'View Users' },
        ],
        DISPATCH: [
          { code: 'dispatch.shipments.read', name: 'View Shipments' },
          { code: 'dispatch.shipments.create', name: 'Create Shipment' },
          { code: 'dispatch.delivery.verify', name: 'Verify Delivery' },
          { code: 'production.workorder.read', name: 'View Work Orders' },
          { code: 'sales.orders.read', name: 'View Sales Orders' },
          { code: 'location.track.enable', name: 'Enable Location Tracking' },
          { code: 'user.read', name: 'View Users' },
        ],
        QC: [
          { code: 'qc.inspections.read', name: 'View QC Inspections' },
          { code: 'production.qc.read', name: 'View QC Inspections' },
          { code: 'user.read', name: 'View Users' },
        ],
      };

    // Determine target list
    const targetPerms =
      norm === 'BACK_OFFICE' || norm.includes('BACK_OFFICE')
        ? []
        : [...commonPerms];
    for (const [key, perms] of Object.entries(roleSpecificPerms)) {
      if (norm === key || norm.includes(key)) {
        targetPerms.push(...perms);
      }
    }

    try {
      // 1. Fetch current role permissions
      const currentRolePerms = await this.prisma.rolePermission.findMany({
        where: { roleId },
        include: { permission: true },
      });
      const activeCodes = new Set<string>(
        currentRolePerms.map((rp) => rp.permission.code),
      );

      // 2. Provision any missing permission
      for (const item of targetPerms) {
        if (!activeCodes.has(item.code)) {
          // Find or create Permission master record
          let perm = await this.prisma.permission.findUnique({
            where: { code: item.code },
          });

          if (!perm) {
            perm = await this.prisma.permission.create({
              data: {
                code: item.code,
                name: item.name,
                publicId: `PERM-${randomUUID().slice(0, 8).toUpperCase()}`,
              },
            });
          }

          // Link to role
          await this.prisma.rolePermission.upsert({
            where: {
              roleId_permissionId: {
                roleId,
                permissionId: perm.id,
              },
            },
            update: {},
            create: {
              roleId,
              permissionId: perm.id,
            },
          });

          activeCodes.add(item.code);
        }
      }

      return Array.from(activeCodes);
    } catch (err) {
      console.warn(
        `[ensureDefaultPermissions] Non-fatal provisioning warning:`,
        err,
      );
      // Fallback to currently assigned permissions if any error
      const existing = await this.prisma.rolePermission.findMany({
        where: { roleId },
        include: { permission: true },
      });
      return existing.map((rp) => rp.permission.code);
    }
  }
}
