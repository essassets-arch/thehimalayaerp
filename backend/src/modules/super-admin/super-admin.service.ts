import { loadCentralizedReport, reportSections, centralizedCsv } from './centralized-reports';
import { loadBusinessRegister, registerCatalog, registerCsv } from './business-report-registers';
import { BadRequestException, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { computeSuperAdminDashboardStats } from './super-admin-dashboard-stats';
import { computeSuperAdminCommandCenter } from './super-admin-command-center';
import { computeSuperAdminProductionAnalytics } from './super-admin-production-analytics';
import { computeSuperAdminHrAnalytics } from './super-admin-hr-analytics';
import { computeSuperAdminInventoryAnalytics } from './super-admin-inventory-analytics';
import { computeSuperAdminDispatchAnalytics } from './super-admin-dispatch-analytics';
import { computeSuperAdminSalesAnalytics } from './super-admin-sales-analytics';
import { computeSuperAdminFinanceAnalytics } from './super-admin-finance-analytics';

const ANALYTICS_CACHE_TTL_MS = 30_000;
const ANALYTICS_CACHE_MAX_ENTRIES = 160;

@Injectable()
export class SuperAdminService implements OnApplicationBootstrap {
  private readonly analyticsCache = new Map<
    string,
    { data: any; expiresAt: number }
  >();
  private readonly inFlightQueries = new Map<string, Promise<any>>();

  constructor(private prisma: PrismaService) {}

  private async cachedQuery<T>(
    key: string,
    loader: () => Promise<T>,
    ttlMs = ANALYTICS_CACHE_TTL_MS,
  ): Promise<T> {
    const now = Date.now();
    const cached = this.analyticsCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.data as T;
    }

    const existing = this.inFlightQueries.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = loader()
      .then((result) => {
        if (this.analyticsCache.size >= ANALYTICS_CACHE_MAX_ENTRIES) {
          const oldestKey = this.analyticsCache.keys().next().value;
          if (oldestKey) this.analyticsCache.delete(oldestKey);
        }
        this.analyticsCache.set(key, {
          data: result,
          expiresAt: Date.now() + ttlMs,
        });
        return result;
      })
      .finally(() => {
        this.inFlightQueries.delete(key);
      });

    this.inFlightQueries.set(key, promise);
    return promise;
  }

  private async runBatched<T>(
    tasks: Array<() => Promise<T>>,
    concurrency = 4,
  ): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    for (let i = 0; i < tasks.length; i += concurrency) {
      const batch = tasks.slice(i, i + concurrency);
      const batchResults = await Promise.all(batch.map((fn) => fn()));
      for (let j = 0; j < batchResults.length; j++) {
        results[i + j] = batchResults[j];
      }
    }
    return results;
  }

  async onApplicationBootstrap() {
    try {
      await this.reconcileMismatchedCustomers();
    } catch (err: any) {
      console.error('[SuperAdminService] Customer reconciliation error:', err?.message || err);
    }
  }

  async getDashboardStats(query: any = {}) {
    const cacheKey = `dashboard-stats:${JSON.stringify({
      period: query?.period || 'This Month',
      branch: query?.branchId || query?.branch || 'All',
      from: query?.from || query?.startDate || '',
      to: query?.to || query?.endDate || '',
    })}`;
    return this.cachedQuery(cacheKey, () => this.computeDashboardStats(query));
  }

  private async computeDashboardStats(query: any = {}) {
    return computeSuperAdminDashboardStats(this.prisma, (tasks, c) => this.runBatched(tasks, c), query);
  }

  async getUserTypes() {
    const roles = await this.prisma.role.findMany({
      include: {
        _count: { select: { users: true, rolePermissions: true } },
      },
    });

    return roles.map((r) => ({
      id: r.id,
      publicId: r.publicId,
      name: r.name,
      code: r.code,
      assignedUsersCount: r._count.users,
      permissionsCount: r._count.rolePermissions,
      isSystemType: true,
      isActive: true,
      createdAt: r.createdAt,
    }));
  }

  async getPermissionsCatalog() {
    const permissions = await this.prisma.permission.findMany({
      orderBy: { code: 'asc' },
    });
    return permissions;
  }

  async getCompanies() {
    const list = await this.prisma.company.findMany({
      where: { deletedAt: null },
      include: {
        _count: {
          select: { branches: true },
        },
      },
    });
    return list.map((c) => ({
      id: c.id,
      publicId: c.publicId,
      name: c.name,
      industry: 'General Manufacturing',
      domain: c.name.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com',
      branchesCount: c._count.branches,
      status: 'Active',
      createdAt: c.createdAt,
    }));
  }

  async createCompany(dto: any) {
    const { randomUUID } = await import('crypto');
    const company = await this.prisma.company.create({
      data: {
        publicId: randomUUID(),
        name: dto.name,
      },
    });
    return {
      id: company.id,
      publicId: company.publicId,
      name: company.name,
      industry: dto.industry || 'General Manufacturing',
      domain:
        dto.domain ||
        company.name.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com',
      branchesCount: 0,
      status: 'Active',
      createdAt: company.createdAt,
    };
  }

  async updateCompany(id: string, dto: any) {
    const company = await this.prisma.company.update({
      where: { id },
      data: {
        name: dto.name,
      },
    });
    return {
      id: company.id,
      publicId: company.publicId,
      name: company.name,
      industry: dto.industry || 'General Manufacturing',
      domain:
        dto.domain ||
        company.name.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com',
      branchesCount: 0,
      status: 'Active',
      createdAt: company.createdAt,
    };
  }

  async deleteCompany(id: string) {
    await this.prisma.company.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return { success: true };
  }

  async getRoles() {
    const list = await this.prisma.role.findMany({
      where: { deletedAt: null },
      include: {
        _count: {
          select: { users: true },
        },
        rolePermissions: {
          include: { permission: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    return list.map((r) => ({
      id: r.id,
      publicId: r.publicId,
      name: r.name,
      code: r.code,
      assignedUsersCount: r._count.users,
      permissions: r.rolePermissions.map((rp) => rp.permission.code),
      isSystemType: true,
      isActive: true,
      createdAt: r.createdAt,
    }));
  }

  async createRole(dto: any, actorUserId?: string) {
    const name = String(dto?.name || '').trim();
    if (!name) {
      throw new BadRequestException('Role name is required.');
    }
    const rawCode = String(dto?.code || name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!rawCode) {
      throw new BadRequestException('Role code could not be derived from name.');
    }

    const existing = await this.prisma.role.findUnique({ where: { code: rawCode } });
    if (existing && !existing.deletedAt) {
      throw new BadRequestException(`Role with code '${rawCode}' already exists.`);
    }

    const { randomUUID } = await import('crypto');
    const created = existing
      ? await this.prisma.role.update({
          where: { id: existing.id },
          data: {
            name,
            deletedAt: null,
            updatedById: actorUserId || null,
            version: { increment: 1 },
          },
        })
      : await this.prisma.role.create({
          data: {
            publicId: `ROLE-${rawCode}-${randomUUID().slice(0, 6).toUpperCase()}`,
            name,
            code: rawCode,
            createdById: actorUserId || null,
          },
        });

    if (Array.isArray(dto?.permissionCodes) && dto.permissionCodes.length > 0) {
      const perms = await this.prisma.permission.findMany({
        where: { code: { in: dto.permissionCodes }, deletedAt: null },
      });
      if (perms.length > 0) {
        await this.prisma.rolePermission.createMany({
          data: perms.map((p) => ({ roleId: created.id, permissionId: p.id })),
          skipDuplicates: true,
        });
      }
    }

    return created;
  }

  async updateRole(id: string, dto: any, actorUserId?: string) {
    const existing = await this.prisma.role.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new BadRequestException('Role not found.');
    }

    const data: Record<string, any> = {
      updatedById: actorUserId || existing.updatedById,
      version: { increment: 1 },
    };
    if (dto?.name && String(dto.name).trim()) {
      data.name = String(dto.name).trim();
    }
    if (dto?.code && String(dto.code).trim()) {
      data.code = String(dto.code)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_');
    }

    const updated = await this.prisma.role.update({
      where: { id: existing.id },
      data,
    });

    if (Array.isArray(dto?.permissionCodes)) {
      const perms = await this.prisma.permission.findMany({
        where: { code: { in: dto.permissionCodes }, deletedAt: null },
      });
      await this.prisma.$transaction(async (tx) => {
        await tx.rolePermission.deleteMany({ where: { roleId: existing.id } });
        if (perms.length > 0) {
          await tx.rolePermission.createMany({
            data: perms.map((p) => ({ roleId: existing.id, permissionId: p.id })),
            skipDuplicates: true,
          });
        }
      });
    }

    return updated;
  }

  async deleteRole(id: string, actorUserId?: string) {
    const role = await this.prisma.role.findFirst({
      where: { id, deletedAt: null },
      include: { _count: { select: { users: true } } },
    });
    if (!role) {
      throw new BadRequestException('Role not found.');
    }
    if (role._count.users > 0) {
      throw new BadRequestException(
        `Cannot delete role '${role.name}': ${role._count.users} users are still assigned to it.`,
      );
    }

    await this.prisma.role.update({
      where: { id: role.id },
      data: {
        deletedAt: new Date(),
        updatedById: actorUserId || null,
        version: { increment: 1 },
      },
    });
    return { success: true };
  }

  async getWorkspaces(companyId?: string) {
    const locations = await this.prisma.workLocation.findMany({
      where: {
        isActive: true,
        ...(companyId ? { companyId } : {}),
      },
      orderBy: { name: 'asc' },
    });
    return { success: true, data: locations };
  }

  private readonly defaultPortalModules = [
    'admin',
    'dispatch',
    'finance',
    'finance-executive',
    'hr',
    'notifications',
    'plant-head',
    'production',
    'purchase',
    'qc',
    'sales',
    'sales-admin',
    'store',
  ];

  async getModules(companyId?: string) {
    const targetCompany = String(companyId || 'global');
    const latest = await this.prisma.auditLog.findFirst({
      where: {
        entityType: 'PORTAL_MODULE_CONFIG',
        entityId: targetCompany,
      },
      orderBy: { createdAt: 'desc' },
    });

    const savedMap =
      latest?.after && typeof latest.after === 'object'
        ? (latest.after as Record<string, boolean>)
        : {};

    const list = this.defaultPortalModules.map((key) => {
      const enabled = savedMap[key] !== undefined ? Boolean(savedMap[key]) : true;
      return {
        id: key,
        module_name: key,
        is_enabled: enabled ? 1 : 0,
      };
    });

    return { success: true, data: list };
  }

  async toggleModule(
    moduleId: string,
    companyId?: string,
    actorUserId?: string,
  ) {
    const key = String(moduleId || '').trim().toLowerCase();
    if (!key) {
      throw new BadRequestException('module_id is required.');
    }
    const targetCompany = String(companyId || 'global');
    const currentRes = await this.getModules(targetCompany);
    const nextState: Record<string, boolean> = {};
    for (const m of currentRes.data) {
      nextState[m.module_name] = Boolean(m.is_enabled);
    }
    nextState[key] = !(nextState[key] ?? true);

    await this.prisma.auditLog.create({
      data: {
        actorUserId: actorUserId || null,
        companyId: companyId && companyId !== '1' ? companyId : null,
        action: nextState[key] ? 'MODULE_ENABLED' : 'MODULE_DISABLED',
        entityType: 'PORTAL_MODULE_CONFIG',
        entityId: targetCompany,
        after: nextState,
      },
    });

    return this.getModules(targetCompany);
  }

  async getSettings(companyId?: string) {
    const targetCompany = String(companyId || 'global');
    const latest = await this.prisma.auditLog.findFirst({
      where: {
        entityType: 'PORTAL_SYSTEM_SETTINGS',
        entityId: targetCompany,
      },
      orderBy: { createdAt: 'desc' },
    });
    const settings =
      latest?.after && typeof latest.after === 'object'
        ? latest.after
        : {};
    return { success: true, data: settings };
  }

  async updateSettings(
    body: { settings?: Array<{ setting_key: string; setting_value: any }> | Record<string, any> },
    companyId?: string,
    actorUserId?: string,
  ) {
    const targetCompany = String(companyId || 'global');
    const existing = await this.getSettings(targetCompany);
    const nextSettings: Record<string, any> = {
      ...(existing.data as Record<string, any>),
    };

    if (Array.isArray(body?.settings)) {
      for (const entry of body.settings) {
        if (entry?.setting_key) {
          nextSettings[String(entry.setting_key)] = entry.setting_value;
        }
      }
    } else if (body?.settings && typeof body.settings === 'object') {
      Object.assign(nextSettings, body.settings);
    }

    await this.prisma.auditLog.create({
      data: {
        actorUserId: actorUserId || null,
        companyId: companyId && companyId !== '1' ? companyId : null,
        action: 'SYSTEM_SETTINGS_UPDATED',
        entityType: 'PORTAL_SYSTEM_SETTINGS',
        entityId: targetCompany,
        before: existing.data,
        after: nextSettings,
      },
    });

    return { success: true, data: nextSettings };
  }

  async getEmployees() {
    const items = await this.prisma.employee.findMany({
      include: {
        department: true,
        user: {
          include: { role: true },
        },
        workLocation: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const getNum = (code?: string | null) => {
      const m = (code || '').match(/(\d+)/);
      return m ? parseInt(m[1], 10) : 999999;
    };
    items.sort((a, b) => getNum(a.employeeCode) - getNum(b.employeeCode));

    return {
      items: items.map((e) => ({
        id: e.id,
        employeeCode: e.employeeCode,
        name: e.fullName,
        fullName: e.fullName,
        email: e.user?.email || e.workEmail,
        department: e.department?.name || 'Operations',
        role: e.user?.role?.name || e.jobTitle || 'Staff',
        designation: e.jobTitle,
        salary: Number(e.baseSalary || 0),
        status: e.status === 'ACTIVE' ? 'Active' : 'Inactive',
        phone: e.phoneNumber,
        joiningDate: e.joiningDate
          ? e.joiningDate.toISOString().slice(0, 10)
          : '',
      })),
      total: items.length,
    };
  }

  async getUsers() {
    const retiredEmails = new Set([
      'sana.r@himalayaerp.com',
      'moksha.n@himalayaerp.com',
    ]);
    const users = await this.prisma.user.findMany({
      where: { deletedAt: null },
      include: {
        role: true,
        employee: {
          include: { department: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return users
      .filter((u) => !retiredEmails.has(String(u.email || '').trim().toLowerCase()))
      .map((u) => ({
        id: u.id,
        publicId: u.publicId,
        name: u.name,
        email: u.email,
        role: u.role?.name || 'Staff',
        roleCode: u.role?.code,
        roleId: u.roleId,
        department: u.employee?.department?.name || u.role?.name || 'General',
        dispatchCategory: u.dispatchCategory,
        isActive: u.isActive,
        status: u.isActive ? 'Active' : 'Disabled',
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      }));
  }

  /**
   * Read-only command-center projection.  Values intentionally remain raw
   * numbers so presentation/formatting is exclusively a frontend concern.
   */
  async getExecutiveCommandCenter(query: any, companyId: string) {
    const cacheKey = `ecc:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      this.computeExecutiveCommandCenter(query, companyId),
    );
  }

  private async computeExecutiveCommandCenter(query: any, companyId: string) {
    return computeSuperAdminCommandCenter(this.prisma, (tasks, c) => this.runBatched(tasks, c), query, companyId);
  }

  async getProductionAnalytics(query: any, companyId: string) {
    const cacheKey = `prod-analytics:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      computeSuperAdminProductionAnalytics(this.prisma, query, companyId),
    );
  }

  async getHrAnalytics(query: any, companyId: string) {
    if (!companyId || companyId === 'null' || companyId === 'undefined') throw new BadRequestException('Company context is required');
    const cacheKey = `hr-analytics:${companyId}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      computeSuperAdminHrAnalytics(this.prisma, query, companyId),
    );
  }

  async getInventoryAnalytics(query: any, companyId: string) {
    const cacheKey = `inv-analytics:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      computeSuperAdminInventoryAnalytics(this.prisma, query, companyId),
    );
  }


  async getCentralizedReports(query: any, companyId: string) {
    const cacheKey = `centralized-reports:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, async () => {
      const report = await this.prisma.$transaction(
        db => loadCentralizedReport(db, query, companyId),
        { isolationLevel: 'RepeatableRead', timeout: 60000 },
      );
      const result = { ...report, sections: reportSections(report, query?.department) };
      return { ...result, registers: registerCatalog(query?.department), csv: centralizedCsv(result) };
    });
  }

  async getBusinessRegister(query: any, companyId: string, exporting = false) {
    const cacheKey = `business-register:${companyId || 'all'}:${exporting ? 'csv' : 'json'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      this.prisma.$transaction(async db => {
        const report = await loadBusinessRegister(db, query, companyId, exporting);
        return exporting ? { ...report, csv: registerCsv(report) } : report;
      }, { isolationLevel: 'RepeatableRead', timeout: 60000 }),
    );
  }

  async exportBusinessWorkbook(query: any, companyId: string) {
    return this.prisma.$transaction(async db => {
      const reports: Awaited<ReturnType<typeof loadBusinessRegister>>[] = [];
      for (const register of registerCatalog(query.department)) {
        reports.push(await loadBusinessRegister(db, { ...query, dataset: register.key }, companyId, true));
      }
      return { generatedAt: new Date().toISOString(), reports };
    }, { isolationLevel: 'RepeatableRead', timeout: 120000 });
  }

  async getDispatchAnalytics(query: any, companyId: string) {
    const cacheKey = `dispatch-analytics:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      this.computeDispatchAnalytics(query, companyId),
    );
  }

  private async computeDispatchAnalytics(query: any, companyId: string) {
    return computeSuperAdminDispatchAnalytics(this.prisma, query, companyId);
  }


  async getSalesAnalytics(query: any, companyId: string) {
    const cacheKey = `sales-analytics:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      this.computeSalesAnalytics(query, companyId),
    );
  }

  private async computeSalesAnalytics(query: any, companyId: string) {
    return computeSuperAdminSalesAnalytics(this.prisma, query, companyId);
  }


  async getFinanceAnalytics(query: any, companyId: string) {
    const cacheKey = `finance-analytics:${companyId || 'all'}:${JSON.stringify(query || {})}`;
    return this.cachedQuery(cacheKey, () =>
      this.computeFinanceAnalytics(query, companyId),
    );
  }

  private async computeFinanceAnalytics(query: any, companyId: string) {
    return computeSuperAdminFinanceAnalytics(this.prisma, query, companyId);
  }


  async exportCentralizedReportsCsv(query: any, companyId: string) {
    return (await this.getCentralizedReports(query, companyId)).csv;
  }

  async reconcileMismatchedCustomers() {
    const shyamId = '90bd7a39-245a-480e-a91c-e1e8df9b3ab9';

    // Find all sales orders linked to Shyam Soham Realty
    const mismatchedOrders = await this.prisma.salesOrder.findMany({
      where: {
        customerId: shyamId,
      },
      include: {
        customer: true,
        quotation: {
          include: {
            lead: true,
          },
        },
        sourceQuotation: {
          include: {
            lead: true,
          },
        },
      },
    });

    let unmergedCount = 0;

    for (const order of mismatchedOrders) {
      const lead = order.quotation?.lead || order.sourceQuotation?.lead;
      if (!lead || !lead.companyName) continue;

      const leadComp = String(lead.companyName).trim();
      const normLead = leadComp.toLowerCase();
      // If the lead is actually Shyam Soham Realty, keep it legitimately linked
      if (normLead.includes('shyam soham')) continue;

      const companyId = lead.companyId || order.customer?.companyId || '88c57ebc-b3b7-49e3-8d5d-6321a0e89015';
      const cleanGstin = lead.gstNumber?.trim() || null;

      // Check if a customer already exists for this lead's companyName or GSTIN
      let targetCustomer = await this.prisma.customer.findFirst({
        where: {
          companyId,
          deletedAt: null,
          OR: [
            cleanGstin ? { gstin: cleanGstin } : undefined,
            {
              companyName: {
                equals: leadComp,
                mode: 'insensitive',
              },
            },
          ].filter(Boolean) as any,
        },
      });

      if (!targetCustomer) {
        let finalGstin = cleanGstin;
        if (finalGstin) {
          const gstinExists = await this.prisma.customer.findFirst({
            where: { companyId, gstin: finalGstin },
          });
          if (gstinExists) finalGstin = null;
        }

        const customerCode = `CUST-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

        targetCustomer = await this.prisma.customer.create({
          data: {
            companyId,
            customerCode,
            companyName: leadComp,
            contactPerson: lead.contactPerson || null,
            email: lead.email || null,
            phone: lead.phone || null,
            gstin: finalGstin,
            billingAddress: (lead.address as any) || undefined,
            shippingAddress: (lead.address as any) || undefined,
            status: 'ACTIVE',
            createdById: lead.createdById || '5e19df6a-8d46-469a-bbe6-98cc0fde47c2',
          },
        });
      }

      // Re-link the SalesOrder to this true customer
      await this.prisma.salesOrder.update({
        where: { id: order.id },
        data: {
          customerId: targetCustomer.id,
          billingAddress: (lead.address as any) || undefined,
          shippingAddress: (lead.address as any) || undefined,
        },
      });

      // Update lead
      await this.prisma.lead.update({
        where: { id: lead.id },
        data: {
          convertedCustomerId: targetCustomer.id,
          customerId: targetCustomer.id,
        },
      });

      // Update quotation if present
      if (order.quotationId) {
        await this.prisma.quotation.update({
          where: { id: order.quotationId },
          data: { customerId: targetCustomer.id },
        });
      }
      if (order.sourceQuotationId) {
        await this.prisma.quotation.update({
          where: { id: order.sourceQuotationId },
          data: { customerId: targetCustomer.id },
        });
      }

      unmergedCount++;
    }

    if (unmergedCount > 0) {
      console.log(`[SuperAdminService] Successfully unmerged ${unmergedCount} sales orders from SHYAM SOHAM REALTY to their true customers.`);
    }

    return { success: true, unmergedCount };
  }
}
