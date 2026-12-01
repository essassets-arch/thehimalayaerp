import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { SalesOrderStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateSalesTargetDto } from './dto/create-sales-target.dto';
import { UpdateSalesTargetDto } from './dto/update-sales-target.dto';

const ELIGIBLE_SALES_ORDER_STATUSES: SalesOrderStatus[] = [
  'CONFIRMED',
  'SENT_TO_PLANT',
  'SENT_TO_PLANT_HEAD',
  'PLANT_APPROVED',
  'READY_FOR_PRODUCTION',
  'IN_PRODUCTION',
  'READY_FOR_DISPATCH',
  'COMPLETED',
];

const NON_SALES_ROLE_KEYWORDS = [
  'store',
  'dispatch',
  'finance',
  'account',
  'production',
  'planner',
  'plant',
  'hr',
  'quality',
  'qc',
  'back office',
  'back_office',
  'super_admin',
  'super admin',
  'director',
];

@Injectable()
export class SalesTargetService {
  constructor(private readonly prisma: PrismaService) {}

  private toDateOnlyString(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private getIstTodayString(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private getIstBounds(startStr: string, endStr: string) {
    return {
      rangeStart: new Date(`${startStr}T00:00:00.000+05:30`),
      rangeEnd: new Date(`${endStr}T23:59:59.999+05:30`),
    };
  }

  private getCurrentIstMonthWindow() {
    const todayStr = this.getIstTodayString();
    const [yStr, mStr] = todayStr.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startDate = `${yStr}-${mStr}-01`;
    const endDate = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
    const { rangeStart, rangeEnd } = this.getIstBounds(startDate, endDate);
    return { startDate, endDate, rangeStart, rangeEnd };
  }

  private computeDayMetrics(startStr: string, endStr: string) {
    const todayStr = this.getIstTodayString();
    const startMs = Date.parse(`${startStr}T00:00:00Z`);
    const endMs = Date.parse(`${endStr}T00:00:00Z`);
    const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
    const dayMs = 86400000;

    const totalDays = Math.max(1, Math.round((endMs - startMs) / dayMs) + 1);
    const daysRemaining = Math.max(0, Math.round((endMs - todayMs) / dayMs));
    const daysElapsed = Math.min(
      totalDays,
      Math.max(0, Math.round((todayMs - startMs) / dayMs) + 1),
    );
    return { totalDays, daysRemaining, daysElapsed };
  }

  private buildSalespersonOrderWhere(
    salespersonId: string,
    rangeStart: Date,
    rangeEnd: Date,
  ) {
    return {
      deletedAt: null,
      status: { in: ELIGIBLE_SALES_ORDER_STATUSES },
      OR: [
        { salesExecutiveId: salespersonId },
        { AND: [{ salesExecutiveId: null }, { createdById: salespersonId }] },
      ],
      orderDate: {
        gte: rangeStart,
        lte: rangeEnd,
      },
    };
  }

  private isSalesUser(u: {
    name?: string | null;
    email?: string | null;
    role?: { code?: string | null; name?: string | null } | null;
  }): boolean {
    const email = String(u.email || '').toLowerCase();
    const name = String(u.name || '').toLowerCase();
    if (email.includes('archived') || name.includes('archived')) return false;

    const roleCode = String(u.role?.code || '').toUpperCase();
    const roleName = String(u.role?.name || '').toLowerCase();

    if (
      NON_SALES_ROLE_KEYWORDS.some(
        (kw) =>
          roleName.includes(kw) ||
          roleCode.includes(kw.toUpperCase().replace(/\s+/g, '_')),
      )
    ) {
      return false;
    }

    if (roleCode === 'ADMIN' || roleName === 'admin') {
      return false;
    }

    return (
      roleCode.includes('SALES') ||
      roleName.includes('sales') ||
      email.includes('sales') ||
      email.includes('supersales')
    );
  }

  private async getActiveSalesReps() {
    const users = await this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: { select: { id: true, name: true, code: true } },
      },
      orderBy: { name: 'asc' },
    });

    return users.filter((u) => this.isSalesUser(u));
  }

  async create(dto: CreateSalesTargetDto, userId: string) {
    const startDateObj = new Date(dto.startDate);
    const endDateObj = new Date(dto.endDate);

    if (Number.isNaN(startDateObj.getTime()) || Number.isNaN(endDateObj.getTime())) {
      throw new BadRequestException('Invalid start or end date provided.');
    }
    if (endDateObj < startDateObj) {
      throw new BadRequestException('End date must be on or after start date.');
    }
    if (Number(dto.revenueTarget) <= 0) {
      throw new BadRequestException('Revenue target must be greater than zero.');
    }

    return this.prisma.$transaction(async (tx) => {
      // Check for overlapping active targets
      const existing = await tx.salesTarget.findFirst({
        where: {
          salespersonId: dto.salespersonId,
          status: 'ACTIVE',
          AND: [
            { startDate: { lte: endDateObj } },
            { endDate: { gte: startDateObj } },
          ],
        },
      });

      if (existing) {
        throw new BadRequestException(
          'An active target already exists for this salesperson during the selected period.',
        );
      }

      return tx.salesTarget.create({
        data: {
          salespersonId: dto.salespersonId,
          targetPeriod: dto.targetPeriod,
          startDate: startDateObj,
          endDate: endDateObj,
          revenueTarget: dto.revenueTarget,
          remarks: dto.remarks,
          status: 'ACTIVE',
          createdById: userId,
        },
        include: {
          salesperson: {
            select: {
              id: true,
              name: true,
              email: true,
              role: { select: { name: true, code: true } },
            },
          },
        },
      });
    });
  }

  async findAll(salespersonId?: string) {
    const targets = await this.prisma.salesTarget.findMany({
      where: {
        status: { not: 'CANCELLED' },
        ...(salespersonId ? { salespersonId } : {}),
      },
      include: {
        salesperson: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            role: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const enriched = await Promise.all(
      targets.map(async (t) => {
        const startStr = this.toDateOnlyString(t.startDate);
        const endStr = this.toDateOnlyString(t.endDate);
        const { rangeStart, rangeEnd } = this.getIstBounds(startStr, endStr);

        const orders = await this.prisma.salesOrder.findMany({
          where: this.buildSalespersonOrderWhere(
            t.salespersonId,
            rangeStart,
            rangeEnd,
          ),
          orderBy: { orderDate: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            orderDate: true,
            createdAt: true,
            status: true,
            totalAmount: true,
            customer: { select: { companyName: true } },
            items: {
              select: {
                productNameSnapshot: true,
                product: { select: { name: true } },
              },
              take: 2,
            },
          },
        });

        const achieved = orders.reduce(
          (sum, o) => sum + Number(o.totalAmount || 0),
          0,
        );
        const targetAmount = Number(t.revenueTarget || 0);
        const remaining = Math.max(0, targetAmount - achieved);
        const achievement =
          targetAmount > 0
            ? Number(((achieved / targetAmount) * 100).toFixed(1))
            : 0;
        const { totalDays, daysRemaining, daysElapsed } =
          this.computeDayMetrics(startStr, endStr);
        const requiredDaily =
          daysRemaining > 0
            ? Math.round(remaining / daysRemaining)
            : Math.round(remaining);

        return {
          ...t,
          revenueTarget: targetAmount,
          targetAmount,
          period: t.targetPeriod,
          startDate: startStr,
          endDate: endStr,
          salespersonName: t.salesperson?.name || 'Unknown Salesperson',
          salespersonEmail: t.salesperson?.email || '',
          salespersonRole:
            t.salesperson?.role?.name || t.salesperson?.role?.code || '',
          achieved,
          remaining,
          achievement,
          totalDays,
          daysRemaining,
          daysElapsed,
          requiredDaily,
          qualifyingOrdersCount: orders.length,
          qualifyingOrders: orders.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            customerName: o.customer?.companyName || 'Direct Customer',
            productName:
              o.items?.[0]?.productNameSnapshot ||
              o.items?.[0]?.product?.name ||
              'Sales Order Item',
            orderDate: this.toDateOnlyString(o.orderDate || o.createdAt),
            createdAt: o.createdAt,
            status: o.status,
            totalAmount: Number(o.totalAmount || 0),
          })),
        };
      }),
    );

    return enriched;
  }

  async findAllWithContext(salespersonId?: string) {
    const data = await this.findAll(salespersonId);

    // Only include full sales team & unassigned reps context for admin views
    if (salespersonId) {
      return { data };
    }

    const salesReps = await this.getActiveSalesReps();
    const assignedRepIds = new Set(
      data
        .filter((t) => t.status === 'ACTIVE')
        .map((t) => String(t.salespersonId)),
    );
    const currentMonth = this.getCurrentIstMonthWindow();

    const unassignedReps = await Promise.all(
      salesReps
        .filter((rep) => !assignedRepIds.has(String(rep.id)))
        .map(async (rep) => {
          const orders = await this.prisma.salesOrder.findMany({
            where: this.buildSalespersonOrderWhere(
              rep.id,
              currentMonth.rangeStart,
              currentMonth.rangeEnd,
            ),
            orderBy: { orderDate: 'desc' },
            select: {
              id: true,
              orderNumber: true,
              orderDate: true,
              createdAt: true,
              status: true,
              totalAmount: true,
              customer: { select: { companyName: true } },
              items: {
                select: {
                  productNameSnapshot: true,
                  product: { select: { name: true } },
                },
                take: 2,
              },
            },
          });

          const achieved = orders.reduce(
            (sum, o) => sum + Number(o.totalAmount || 0),
            0,
          );

          return {
            salespersonId: rep.id,
            salespersonName: rep.name,
            salespersonEmail: rep.email,
            salespersonRole: rep.role?.name || rep.role?.code || 'Sales',
            startDate: currentMonth.startDate,
            endDate: currentMonth.endDate,
            achieved,
            qualifyingOrdersCount: orders.length,
            qualifyingOrders: orders.map((o) => ({
              id: o.id,
              orderNumber: o.orderNumber,
              customerName: o.customer?.companyName || 'Direct Customer',
              productName:
                o.items?.[0]?.productNameSnapshot ||
                o.items?.[0]?.product?.name ||
                'Sales Order Item',
              orderDate: this.toDateOnlyString(o.orderDate || o.createdAt),
              createdAt: o.createdAt,
              status: o.status,
              totalAmount: Number(o.totalAmount || 0),
            })),
          };
        }),
    );

    return {
      data,
      salesReps,
      unassignedReps,
      currentMonthWindow: {
        startDate: currentMonth.startDate,
        endDate: currentMonth.endDate,
      },
    };
  }

  async history(userId: string) {
    return this.prisma.salesTarget.findMany({
      where: {
        salespersonId: userId,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
      orderBy: { endDate: 'desc' },
    });
  }

  async dashboard(userId: string, role?: string) {
    const roleCode = String(role || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const isAdmin = [
      'SUPER_ADMIN',
      'ADMIN',
      'SALES_ADMIN',
      'SUPER_USER',
    ].includes(roleCode);

    // 1. Look for active target assigned specifically to this user
    let target = await this.prisma.salesTarget.findFirst({
      where: {
        salespersonId: userId,
        status: 'ACTIVE',
      },
      orderBy: { createdAt: 'desc' },
    });

    // 2. Only for Admin roles: if no personal target is assigned, fall back to the latest active target
    // For non-admin sales representatives (Sales 1, Sales 2, etc.), NEVER fall back to another salesperson's target!
    if (!target && isAdmin) {
      target = await this.prisma.salesTarget.findFirst({
        where: {
          status: 'ACTIVE',
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!target) {
      return {
        target: null,
        monthlyTarget: 0,
        achievedSales: 0,
        achievement: 0,
        remainingTarget: 0,
        daysRemaining: 0,
        requiredDailySales: 0,
        progress: 0,
      };
    }

    const startStr = this.toDateOnlyString(target.startDate);
    const endStr = this.toDateOnlyString(target.endDate);
    const { rangeStart, rangeEnd } = this.getIstBounds(startStr, endStr);
    const targetSalespersonId = !isAdmin
      ? userId
      : target.salespersonId || userId;

    const achieved = await this.prisma.salesOrder.aggregate({
      _sum: { totalAmount: true },
      where: this.buildSalespersonOrderWhere(
        targetSalespersonId,
        rangeStart,
        rangeEnd,
      ),
    });

    const achievedSales = Number(achieved?._sum?.totalAmount ?? 0);
    const targetAmount = Number(target.revenueTarget);

    const achievement =
      targetAmount > 0 ? (achievedSales / targetAmount) * 100 : 0;
    const remainingTarget = Math.max(targetAmount - achievedSales, 0);

    const { daysRemaining } = this.computeDayMetrics(startStr, endStr);

    const requiredDailySales =
      daysRemaining > 0 ? remainingTarget / daysRemaining : remainingTarget;

    return {
      target: {
        id: target.id,
        period: target.targetPeriod,
        startDate: startStr,
        endDate: endStr,
        revenueTarget: targetAmount,
      },
      monthlyTarget: targetAmount,
      achievedSales,
      achievement,
      remainingTarget,
      daysRemaining,
      requiredDailySales,
      progress: Math.min(achievement, 100),
    };
  }

  async update(id: string, dto: UpdateSalesTargetDto, userId: string) {
    const existing = await this.prisma.salesTarget.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Sales target not found.');
    }

    const nextSalespersonId = dto.salespersonId || existing.salespersonId;
    const nextStartDate = dto.startDate ? new Date(dto.startDate) : existing.startDate;
    const nextEndDate = dto.endDate ? new Date(dto.endDate) : existing.endDate;
    const nextRevenueTarget =
      dto.revenueTarget !== undefined
        ? Number(dto.revenueTarget)
        : Number(existing.revenueTarget);

    if (Number.isNaN(nextStartDate.getTime()) || Number.isNaN(nextEndDate.getTime())) {
      throw new BadRequestException('Invalid start or end date provided.');
    }
    if (nextEndDate < nextStartDate) {
      throw new BadRequestException('End date must be on or after start date.');
    }
    if (nextRevenueTarget <= 0) {
      throw new BadRequestException('Revenue target must be greater than zero.');
    }

    const nextStatus = dto.status || existing.status;
    if (nextStatus === 'ACTIVE') {
      const overlapping = await this.prisma.salesTarget.findFirst({
        where: {
          id: { not: id },
          salespersonId: nextSalespersonId,
          status: 'ACTIVE',
          AND: [
            { startDate: { lte: nextEndDate } },
            { endDate: { gte: nextStartDate } },
          ],
        },
      });
      if (overlapping) {
        throw new BadRequestException(
          'Another active target already overlaps this period for the selected salesperson.',
        );
      }
    }

    return this.prisma.salesTarget.update({
      where: { id },
      data: {
        ...(dto.salespersonId !== undefined
          ? { salespersonId: dto.salespersonId }
          : {}),
        ...(dto.targetPeriod !== undefined
          ? { targetPeriod: dto.targetPeriod }
          : {}),
        ...(dto.startDate !== undefined ? { startDate: nextStartDate } : {}),
        ...(dto.endDate !== undefined ? { endDate: nextEndDate } : {}),
        ...(dto.revenueTarget !== undefined
          ? { revenueTarget: nextRevenueTarget }
          : {}),
        ...(dto.remarks !== undefined ? { remarks: dto.remarks } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        updatedById: userId,
      },
      include: {
        salesperson: {
          select: {
            id: true,
            name: true,
            email: true,
            role: { select: { name: true, code: true } },
          },
        },
      },
    });
  }

  async softDelete(id: string, userId: string) {
    return this.prisma.salesTarget.update({
      where: { id },
      data: { status: 'CANCELLED', updatedById: userId },
    });
  }
}
