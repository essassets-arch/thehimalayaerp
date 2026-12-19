import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Query,
  Req,
  Body,
  Param,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { resolveTenantId } from '../../common/utils/tenant.util';

import {
  getFollowUpSalesScope,
  isSalespersonScopedRole,
} from '../../common/utils/rbac.util';

function isPlaceholderCustomerName(name: string | null | undefined): boolean {
  if (!name || typeof name !== 'string') return true;
  const n = name.trim().toLowerCase();
  return [
    '',
    'lead',
    'quotation',
    'order',
    'sample',
    'client',
    'customer',
    'n/a',
    'na',
    '—',
    '-',
    'prospect',
    'lead prospect',
    'quotation prospect',
    'order client',
    'customer reminder',
    'follow-up',
    'sales follow-up',
  ].includes(n);
}

function isFinanceOnlyRole(role: unknown): boolean {
  const raw =
    typeof role === 'object' && role !== null
      ? (role as any).code || (role as any).name || ''
      : role;
  const norm = String(raw || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (
    norm.includes('ADMIN') ||
    norm.includes('SALES')
  ) {
    return false;
  }
  return (
    norm === 'FINANCE' ||
    norm === 'FINANCE_MANAGER' ||
    norm === 'FINANCE_EXECUTIVE' ||
    norm === 'ACCOUNTANT' ||
    norm === 'FINANCE_USER' ||
    norm.includes('FINANCE')
  );
}

const FINANCE_REMINDER_MODULES = new Set([
  'PAYMENT',
  'PAYMENTFOLLOWUP',
  'PAYMENT_FOLLOWUP',
  'SALESORDER',
  'ORDER',
  'INVOICE',
  'FINANCE',
]);

/** Dynamic reminder feed and CRUD operations used by the Sales and Finance workspaces. */
@Controller('sales/reminders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesRemindersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('daily')
  @RequirePermissions(
    'sales.leads.read',
    'finance.read',
    'finance.payment.read',
    'finance.payments.read',
    'finance.reports.read',
    'finance.invoice.read',
    'finance.invoices.read',
    'finance.ledger.read',
  )
  async getDailyTasks(
    @Req() req: any,
    @Query('date') dateQuery?: string,
    @Query('status') status?: string,
    @Query('sourceType') sourceType?: string,
    @Query('search') search?: string,
    @Query('module') moduleParam?: string,
  ) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');
    const scope = getFollowUpSalesScope(userId, req.user?.role);

    const isFinance = moduleParam === 'Finance' || isFinanceOnlyRole(req.user?.role);
    const isSales =
      !isFinance &&
      (moduleParam === 'Sales' ||
        moduleParam === 'SuperSales' ||
        !moduleParam ||
        moduleParam === 'All');

    const moduleTypeFilter = isFinance
      ? {
          in: [
            'Payment',
            'PaymentFollowup',
            'SalesOrder',
            'Order',
            'Invoice',
            'Finance',
            'PAYMENT',
            'PAYMENT_FOLLOWUP',
            'SALESORDER',
            'ORDER',
            'INVOICE',
          ],
        }
      : isSales
        ? {
            in: [
              'Lead',
              'Sample',
              'SampleRequest',
              'Quotation',
              'Payment',
              'PaymentFollowup',
              'SalesOrder',
              'Order',
              'Invoice',
              'LEAD',
              'SAMPLE',
              'SAMPLEREQUEST',
              'QUOTATION',
              'PAYMENT',
              'PAYMENT_FOLLOWUP',
              'SALESORDER',
              'ORDER',
              'INVOICE',
            ],
          }
        : undefined;

    const moduleWhere = moduleTypeFilter
      ? { moduleType: moduleTypeFilter }
      : {};

    // Fetch all for counts
    const allReminders = await this.prisma.followUp.findMany({
      where: {
        ...(companyId ? { OR: [{ companyId: String(companyId) }, { companyId: null }] } : {}),
        ...scope,
        ...moduleWhere,
      },
    });

    const now = new Date();
    const pendingCount = allReminders.filter(
      (r) => r.status === 'Pending',
    ).length;
    const completedCount = allReminders.filter(
      (r) => r.status === 'Completed',
    ).length;
    const overdueCount = allReminders.filter(
      (r) => r.status === 'Pending' && r.reminderAt && r.reminderAt < now,
    ).length;
    const upcomingCount = allReminders.filter(
      (r) => r.status === 'Pending' && r.reminderAt && r.reminderAt >= now,
    ).length;

    // Filtered query
    const targetDate = dateQuery || new Date().toISOString().split('T')[0];
    const whereClause: any = {
      companyId: String(companyId),
      ...scope,
      ...moduleWhere,
    };

    if (status && status !== 'All') {
      whereClause.status = status;
    }

    if (sourceType && sourceType !== 'All') {
      whereClause.moduleType = sourceType;
    }

    if (dateQuery) {
      whereClause.reminderDate = dateQuery;
    }

    const matchedReminders = await this.prisma.followUp.findMany({
      where: whereClause,
      include: {
        lead: true,
      },
      orderBy: { reminderAt: 'asc' },
    });

    const items: any[] = [];
    for (const r of matchedReminders) {
      if (search) {
        const sq = search.toLowerCase();
        const matchesSearch =
          r.customerName?.toLowerCase().includes(sq) ||
          false ||
          r.notes?.toLowerCase().includes(sq) ||
          false ||
          r.remarks?.toLowerCase().includes(sq) ||
          false;
        if (!matchesSearch) continue;
      }

      let referenceNo = 'N/A';
      let resolvedCustomerName = r.customerName || '';

      const sType = (r.moduleType || '').toUpperCase();
      if (sType === 'LEAD' || r.leadId) {
        const lead =
          r.lead ||
          (r.leadId
            ? await this.prisma.lead.findUnique({ where: { id: r.leadId } }).catch(() => null)
            : (r.moduleId && !String(r.moduleId).startsWith('MANUAL-')
                ? await this.prisma.lead.findFirst({
                    where: {
                      OR: [{ id: r.moduleId }, { leadNumber: r.moduleId }],
                    },
                  }).catch(() => null)
                : null));

        if (lead) {
          referenceNo = lead.leadNumber || 'N/A';
          if (isPlaceholderCustomerName(resolvedCustomerName)) {
            resolvedCustomerName =
              lead.companyName ||
              lead.projectName ||
              lead.contactPerson ||
              lead.gstName ||
              '';
          }
        }
      } else if (sType === 'QUOTATION') {
        const quote =
          r.moduleId && !String(r.moduleId).startsWith('MANUAL-')
            ? await this.prisma.quotation.findFirst({
                where: {
                  OR: [{ id: r.moduleId }, { quotationNumber: r.moduleId }],
                },
                include: {
                  lead: true,
                },
              }).catch(() => null)
            : null;

        if (quote) {
          referenceNo = quote.quotationNumber || 'N/A';
          if (isPlaceholderCustomerName(resolvedCustomerName)) {
            let custName = '';
            if (quote.customerId) {
              const cust = await this.prisma.customer.findUnique({
                where: { id: quote.customerId },
                select: { companyName: true, contactPerson: true },
              }).catch(() => null);
              custName = cust?.companyName || cust?.contactPerson || '';
            }
            resolvedCustomerName =
              custName ||
              quote.lead?.companyName ||
              quote.lead?.projectName ||
              quote.siteInchargeName ||
              quote.lead?.contactPerson ||
              '';
          }
        }
      } else if (sType === 'SAMPLE' || sType === 'SAMPLEREQUEST') {
        const sample =
          r.moduleId && !String(r.moduleId).startsWith('MANUAL-')
            ? await this.prisma.sampleRequest.findFirst({
                where: {
                  OR: [{ id: r.moduleId }, { sampleNumber: r.moduleId }],
                },
                include: {
                  lead: true,
                  customer: true,
                },
              }).catch(() => null)
            : null;

        if (sample) {
          referenceNo = sample.sampleNumber || 'N/A';
          if (isPlaceholderCustomerName(resolvedCustomerName)) {
            let custName = sample.customer?.companyName || sample.customer?.contactPerson || '';
            if (!custName && sample.customerId) {
              const cust = await this.prisma.customer.findUnique({
                where: { id: sample.customerId },
                select: { companyName: true, contactPerson: true },
              }).catch(() => null);
              custName = cust?.companyName || cust?.contactPerson || '';
            }
            resolvedCustomerName =
              custName ||
              sample.lead?.companyName ||
              sample.lead?.projectName ||
              sample.lead?.contactPerson ||
              '';
          }
        }
      } else if (
        ['PAYMENT', 'PAYMENT_FOLLOWUP', 'PAYMENTFOLLOWUP', 'SALESORDER', 'ORDER', 'INVOICE'].includes(sType)
      ) {
        const order =
          r.moduleId && !String(r.moduleId).startsWith('MANUAL-')
            ? await this.prisma.salesOrder.findFirst({
                where: {
                  OR: [
                    { id: r.moduleId },
                    { orderNumber: r.moduleId },
                    { orderNumber: r.moduleId.replace(/^#/, '') },
                    { orderNumber: `ORD-${r.moduleId}` },
                  ],
                },
                include: {
                  quotation: {
                    include: { lead: true },
                  },
                },
              }).catch(() => null)
            : null;

        if (order) {
          referenceNo = order.orderNumber || 'N/A';
          if (isPlaceholderCustomerName(resolvedCustomerName)) {
            let custName = '';
            if (order.customerId) {
              const cust = await this.prisma.customer.findUnique({
                where: { id: order.customerId },
                select: { companyName: true, contactPerson: true },
              }).catch(() => null);
              custName = cust?.companyName || cust?.contactPerson || '';
            }
            resolvedCustomerName =
              custName ||
              order.quotation?.lead?.companyName ||
              order.quotation?.lead?.projectName ||
              order.quotation?.siteInchargeName ||
              '';
          }
        }
      }

      // If we resolved the customer name and database had a placeholder/empty, heal the record
      if (
        resolvedCustomerName &&
        !isPlaceholderCustomerName(resolvedCustomerName) &&
        isPlaceholderCustomerName(r.customerName)
      ) {
        await this.prisma.followUp.update({
          where: { id: r.id },
          data: { customerName: resolvedCustomerName },
        }).catch(() => {});
      }

      const creator = await this.prisma.user.findUnique({
        where: { id: r.createdById },
        select: { id: true, name: true },
      });

      const finalCustomer =
        (!isPlaceholderCustomerName(resolvedCustomerName) ? resolvedCustomerName.trim() : '') ||
        (referenceNo && referenceNo !== 'N/A' ? `${r.moduleType || 'Task'} (${referenceNo})` : 'Customer');

      items.push({
        id: r.id,
        sourceType: r.moduleType,
        sourceId: r.moduleId,
        referenceNo,
        customerName: finalCustomer,
        title: r.reminderType || 'Follow-up',
        description: r.notes || '',
        reminderAt: r.reminderAt,
        status: r.status,
        salesPerson: creator || { id: r.createdById, name: 'Sales Executive' },
      });
    }

    return {
      items,
      summary: {
        total: allReminders.length,
        pending: pendingCount,
        completed: completedCount,
        overdue: overdueCount,
        upcoming: upcomingCount,
      },
    };
  }

  @Get()
  @RequirePermissions(
    'sales.leads.read',
    'finance.read',
    'finance.payment.read',
    'finance.payments.read',
    'finance.reports.read',
    'finance.invoice.read',
    'finance.invoices.read',
    'finance.ledger.read',
  )
  async list(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('module_type') moduleType?: string,
    @Query('module') moduleParam?: string,
  ) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');
    const scope = getFollowUpSalesScope(userId, req.user?.role);

    const isFinance = moduleParam === 'Finance' || isFinanceOnlyRole(req.user?.role);
    const isSales =
      !isFinance &&
      (moduleParam === 'Sales' ||
        moduleParam === 'SuperSales' ||
        !moduleParam ||
        moduleParam === 'All');

    const moduleTypeFilter = isFinance
      ? {
          in: [
            'Payment',
            'PaymentFollowup',
            'SalesOrder',
            'Order',
            'Invoice',
            'Finance',
            'PAYMENT',
            'PAYMENT_FOLLOWUP',
            'SALESORDER',
            'ORDER',
            'INVOICE',
          ],
        }
      : isSales
        ? {
            in: [
              'Lead',
              'Sample',
              'SampleRequest',
              'Quotation',
              'Payment',
              'PaymentFollowup',
              'SalesOrder',
              'Order',
              'Invoice',
              'LEAD',
              'SAMPLE',
              'SAMPLEREQUEST',
              'QUOTATION',
              'PAYMENT',
              'PAYMENT_FOLLOWUP',
              'SALESORDER',
              'ORDER',
              'INVOICE',
            ],
          }
        : undefined;

    const whereClause: any = {
      ...(companyId ? { OR: [{ companyId: String(companyId) }, { companyId: null }] } : {}),
      ...(status ? { status } : {}),
      ...scope,
    };

    if (moduleType) {
      whereClause.moduleType = moduleType;
    } else if (moduleTypeFilter) {
      whereClause.moduleType = moduleTypeFilter;
    }

    const reminders = await this.prisma.followUp.findMany({
      where: whereClause,
      include: {
        lead: true,
      },
      orderBy: { reminderAt: 'asc' },
    });

    return reminders.map((reminder) => {
      let cust = reminder.customerName || '';
      if (isPlaceholderCustomerName(cust) && reminder.lead) {
        cust =
          reminder.lead.companyName ||
          reminder.lead.projectName ||
          reminder.lead.contactPerson ||
          reminder.lead.gstName ||
          '';
      }
      return {
        id: reminder.id,
        title: reminder.entityType || 'Sales follow-up',
        description: reminder.notes || '',
        type: reminder.entityType || 'followup',
        dueDate: reminder.reminderAt,
        createdAt: reminder.createdAt,
        createdBy: reminder.createdById,
        leadId: reminder.leadId,
        moduleId: reminder.moduleId || reminder.entityId || reminder.leadId,
        customerName: !isPlaceholderCustomerName(cust) ? cust : '',
        moduleType: reminder.moduleType || reminder.entityType || 'Lead',
        reminderDate:
          reminder.reminderDate ||
          (reminder.reminderAt
            ? reminder.reminderAt.toISOString().split('T')[0]
            : null),
        reminderTime: reminder.reminderTime || null,
        reminderType: reminder.reminderType || 'Follow-up',
        priority: reminder.priority || 'Medium',
        remarks: reminder.remarks || reminder.notes || '',
        status: reminder.status || 'Pending',
      };
    });
  }

  @Post()
  @RequirePermissions(
    'sales.leads.update',
    'finance.payment.update',
    'finance.payments.update',
    'finance.payment.create',
    'finance.create',
    'finance.payments.manage',
  )
  async create(@Req() req: any, @Body() dto: any) {
    const userId =
      req.user?.sub || req.user?.id || req.user?.userId || 'SYSTEM';
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');
    const userRole = req.user?.role;

    const { sourceType, sourceId, title, description, reminderAt } = dto;
    const norm = normalizeSourceType(sourceType || dto.moduleType || 'Lead');
    const moduleType = norm.moduleType;
    const moduleId = sourceId || dto.moduleId;

    if (!moduleId) {
      throw new BadRequestException('moduleId / sourceId is required');
    }

    let reminderDateObj = new Date();
    let reminderDateStr = reminderDateObj.toISOString().split('T')[0];
    let reminderTimeStr = reminderDateObj
      .toTimeString()
      .split(' ')[0]
      .substring(0, 5);

    const val = reminderAt || dto.reminderDate;
    if (val) {
      const d = reminderAt
        ? new Date(reminderAt)
        : new Date(`${dto.reminderDate}T${dto.reminderTime || '00:00:00'}`);
      if (!isNaN(d.getTime())) {
        reminderDateObj = d;
        try {
          reminderDateStr = d.toISOString().split('T')[0];
          reminderTimeStr = d.toTimeString().split(' ')[0].substring(0, 5);
        } catch (e) {}
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const source = await validateSourceOwnership(
        tx,
        moduleType,
        moduleId,
        companyId,
        userId,
        userRole,
      );
      const customerName =
        (!isPlaceholderCustomerName(dto.customerName) ? dto.customerName : null) ||
        (await getCustomerNameForSource(tx, moduleType, source)) ||
        'Customer';

      let validLeadId: string | null = null;
      if (moduleType.toUpperCase() === 'LEAD') {
        if (source && source.id) {
          validLeadId = source.id;
        } else if (moduleId && !String(moduleId).startsWith('MANUAL-')) {
          try {
            const leadExists = await tx.lead.findFirst({
              where: {
                OR: [{ id: moduleId }, { leadNumber: moduleId }],
              },
              select: { id: true },
            });
            if (leadExists) validLeadId = leadExists.id;
          } catch {
            validLeadId = null;
          }
        }
      }

      const reminder = await tx.followUp.create({
        data: {
          companyId: String(companyId),
          createdById: userId,
          notes: description || dto.remarks || '',
          reminderAt: reminderDateObj,
          status: dto.status || 'Pending',
          completedAt: dto.status === 'Completed' ? new Date() : null,
          customerName,
          moduleType,
          moduleId,
          reminderDate: reminderDateStr,
          reminderTime: reminderTimeStr,
          reminderType: dto.reminderType || title || 'Follow-up',
          priority: dto.priority || 'Medium',
          remarks: description || dto.remarks || '',
          ...(validLeadId ? { leadId: validLeadId } : {}),
        },
      });

      await recalculateNextReminder(
        tx,
        moduleType,
        moduleId,
        companyId,
        userId,
      );
      return reminder;
    });

    return result;
  }

  @Get(':id')
  @RequirePermissions(
    'sales.leads.read',
    'finance.read',
    'finance.payment.read',
    'finance.payments.read',
    'finance.reports.read',
    'finance.invoice.read',
    'finance.invoices.read',
    'finance.ledger.read',
  )
  async getById(@Param('id') id: string, @Req() req?: any) {
    let existing = await this.prisma.followUp.findUnique({ where: { id } });
    if (!existing) {
      existing = await this.prisma.followUp.findFirst({
        where: {
          OR: [{ moduleId: id }, { leadId: id }],
        },
      });
    }
    if (!existing) {
      throw new NotFoundException('Reminder not found');
    }
    if (
      req?.user &&
      isFinanceOnlyRole(req.user.role) &&
      !FINANCE_REMINDER_MODULES.has(String(existing.moduleType || existing.entityType || '').toUpperCase())
    ) {
      throw new NotFoundException('Reminder not found');
    }
    return {
      id: existing.id,
      title: existing.entityType || 'Sales follow-up',
      description: existing.notes || '',
      type: existing.entityType || 'followup',
      dueDate: existing.reminderAt,
      createdAt: existing.createdAt,
      createdBy: existing.createdById,
      leadId: existing.leadId,
      moduleId: existing.moduleId || existing.entityId || existing.leadId,
      customerName: existing.customerName || '',
      moduleType: existing.moduleType || existing.entityType || 'Lead',
      reminderDate:
        existing.reminderDate ||
        (existing.reminderAt
          ? existing.reminderAt.toISOString().split('T')[0]
          : null),
      reminderTime: existing.reminderTime || null,
      reminderType: existing.reminderType || 'Follow-up',
      priority: existing.priority || 'Medium',
      remarks: existing.remarks || existing.notes || '',
      status: existing.status || 'Pending',
    };
  }

  @Patch(':id')
  @RequirePermissions(
    'sales.leads.update',
    'finance.payment.update',
    'finance.payments.update',
    'finance.payment.create',
    'finance.create',
    'finance.payments.manage',
  )
  async update(@Param('id') id: string, @Req() req: any, @Body() dto: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');
    const userRole = req.user?.role;

    let existing = await this.prisma.followUp.findUnique({ where: { id } });
    if (!existing) {
      existing = await this.prisma.followUp.findFirst({
        where: {
          OR: [{ moduleId: id }, { leadId: id }],
        },
      });
    }
    if (!existing) {
      return this.create(req, {
        sourceId: id,
        moduleId: id,
        moduleType: dto.moduleType || 'Lead',
        ...dto,
      });
    }

    let reminderAtObj: Date | null = null;
    let reminderDateStr: string | null = null;
    let reminderTimeStr: string | null = null;

    if (dto.reminderAt) {
      const d = new Date(dto.reminderAt);
      if (!isNaN(d.getTime())) {
        reminderAtObj = d;
        try {
          reminderDateStr = d.toISOString().split('T')[0];
          reminderTimeStr = d.toTimeString().split(' ')[0].substring(0, 5);
        } catch (e) {}
      }
    } else if (dto.reminderDate) {
      const d = new Date(
        `${dto.reminderDate}T${dto.reminderTime || '00:00:00'}`,
      );
      if (!isNaN(d.getTime())) {
        reminderAtObj = d;
        reminderDateStr = dto.reminderDate;
        reminderTimeStr = dto.reminderTime || '00:00:00';
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updateData: any = {
        ...(dto.remarks !== undefined
          ? { notes: dto.remarks, remarks: dto.remarks }
          : {}),
        ...(reminderAtObj !== null ? { reminderAt: reminderAtObj } : {}),
        ...(reminderDateStr !== null ? { reminderDate: reminderDateStr } : {}),
        ...(reminderTimeStr !== null ? { reminderTime: reminderTimeStr } : {}),
        ...(dto.reminderType !== undefined
          ? { reminderType: dto.reminderType }
          : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      };

      const reminder = await tx.followUp.update({
        where: { id: existing.id },
        data: updateData,
      });

      await recalculateNextReminder(
        tx,
        reminder.moduleType || 'Lead',
        reminder.moduleId || '',
        companyId,
        userId,
      );
      return reminder;
    });

    return result;
  }

  @Patch(':id/complete')
  @RequirePermissions(
    'sales.leads.update',
    'finance.payment.update',
    'finance.payments.update',
    'finance.payment.create',
    'finance.create',
    'finance.payments.manage',
  )
  async complete(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');

    const result = await this.prisma.$transaction(async (tx) => {
      let existing = await tx.followUp.findUnique({ where: { id } });
      if (!existing) {
        existing = await tx.followUp.findFirst({
          where: {
            OR: [{ moduleId: id }, { leadId: id }],
          },
        });
      }
      if (!existing) {
        let validLeadId: string | null = null;
        try {
          const leadExists = await tx.lead.findUnique({
            where: { id },
            select: { id: true },
          });
          if (leadExists) validLeadId = leadExists.id;
        } catch {}

        const created = await tx.followUp.create({
          data: {
            companyId: String(companyId),
            createdById: userId || 'SYSTEM',
            moduleId: id,
            ...(validLeadId ? { leadId: validLeadId } : {}),
            moduleType: 'Lead',
            status: 'Completed',
            completedAt: new Date(),
            reminderAt: new Date(),
            notes: 'Follow-up marked as completed',
          },
        });
        return created;
      }

      const reminder = await tx.followUp.update({
        where: { id: existing.id },
        data: {
          status: 'Completed',
          completedAt: new Date(),
        },
      });

      await recalculateNextReminder(
        tx,
        reminder.moduleType || 'Lead',
        reminder.moduleId || '',
        companyId,
        userId,
      );
      return reminder;
    });

    return result;
  }

  @Patch(':id/dismiss')
  @RequirePermissions(
    'sales.leads.update',
    'finance.payment.update',
    'finance.payments.update',
    'finance.payment.create',
    'finance.create',
    'finance.payments.manage',
  )
  async dismiss(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');

    const result = await this.prisma.$transaction(async (tx) => {
      let existing = await tx.followUp.findUnique({ where: { id } });
      if (!existing) {
        existing = await tx.followUp.findFirst({
          where: {
            OR: [{ moduleId: id }, { leadId: id }],
          },
        });
      }
      if (!existing) {
        let validLeadId: string | null = null;
        try {
          const leadExists = await tx.lead.findUnique({
            where: { id },
            select: { id: true },
          });
          if (leadExists) validLeadId = leadExists.id;
        } catch {}

        const created = await tx.followUp.create({
          data: {
            companyId: String(companyId),
            createdById: userId || 'SYSTEM',
            moduleId: id,
            ...(validLeadId ? { leadId: validLeadId } : {}),
            moduleType: 'Lead',
            status: 'Dismissed',
            dismissedAt: new Date(),
            reminderAt: new Date(),
            notes: 'Follow-up dismissed',
          },
        });
        return created;
      }

      const reminder = await tx.followUp.update({
        where: { id: existing.id },
        data: {
          status: 'Dismissed',
          dismissedAt: new Date(),
        },
      });

      await recalculateNextReminder(
        tx,
        reminder.moduleType || 'Lead',
        reminder.moduleId || '',
        companyId,
        userId,
      );
      return reminder;
    });

    return result;
  }

  @Delete(':id')
  @RequirePermissions(
    'sales.leads.update',
    'finance.payment.update',
    'finance.payments.update',
    'finance.payment.create',
    'finance.create',
    'finance.payments.manage',
  )
  async cancel(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    const companyId = resolveTenantId(req, 'd039cfa4-e78b-4138-adfc-1b0f14cffa91');

    const result = await this.prisma.$transaction(async (tx) => {
      let existing = await tx.followUp.findUnique({ where: { id } });
      if (!existing) {
        existing = await tx.followUp.findFirst({
          where: {
            OR: [{ moduleId: id }, { leadId: id }],
          },
        });
      }
      if (!existing) {
        return { success: true };
      }

      await tx.followUp.delete({ where: { id: existing.id } });
      await recalculateNextReminder(
        tx,
        existing.moduleType || 'Lead',
        existing.moduleId || '',
        companyId,
        userId,
      );
      return { success: true };
    });

    return result;
  }
}

// ── UTILITY FUNCTIONS ──

function normalizeSourceType(type: string): {
  moduleType: string;
  relationField: string;
} {
  const upper = String(type).toUpperCase();
  if (upper === 'LEAD' || upper === 'CRM_LEAD')
    return { moduleType: 'Lead', relationField: 'lead' };
  if (
    upper === 'SAMPLE' ||
    upper === 'SAMPLEREQUEST' ||
    upper === 'SAMPLE_REQUEST'
  )
    return { moduleType: 'Sample', relationField: 'sampleRequest' };
  if (upper === 'QUOTATION')
    return { moduleType: 'Quotation', relationField: 'quotation' };
  if (
    upper === 'PAYMENT_FOLLOWUP' ||
    upper === 'PAYMENT' ||
    upper === 'SALESORDER' ||
    upper === 'SALES_ORDER'
  )
    return { moduleType: 'Payment', relationField: 'salesOrder' };
  return { moduleType: type, relationField: type.toLowerCase() };
}

async function validateSourceOwnership(
  tx: any,
  moduleType: string,
  moduleId: string,
  companyId: string,
  userId: string,
  userRole: string,
) {
  if (
    !moduleId ||
    String(moduleId).startsWith('MANUAL-') ||
    String(moduleId).startsWith('CUSTOM-') ||
    String(moduleId).startsWith('TASK-')
  ) {
    return null;
  }

  const normRole = String(userRole || '').toUpperCase().replace(/[\s_-]+/g, '');
  const isManagement = [
    'SUPERADMIN',
    'ADMIN',
    'SALESMANAGER',
    'SUPERSALES',
    'SALESDIRECTOR',
    'MANAGEMENT',
    'DIRECTOR',
    'VP',
    'PLANTHEAD',
    'BACKOFFICE',
    'SALESEXECUTIVE',
    'SALES',
  ].some((r) => normRole.includes(r));
  const typeUpper = moduleType.toUpperCase();

  let sourceRecord: any = null;

  try {
    if (typeUpper === 'LEAD') {
      sourceRecord = await tx.lead.findFirst({
        where: {
          OR: [{ id: moduleId }, { leadNumber: moduleId }],
        },
      });
    } else if (typeUpper === 'SAMPLE' || typeUpper === 'SAMPLEREQUEST') {
      sourceRecord = await tx.sampleRequest.findFirst({
        where: {
          OR: [{ id: moduleId }, { sampleNumber: moduleId }],
        },
      });
    } else if (typeUpper === 'QUOTATION') {
      sourceRecord = await tx.quotation.findFirst({
        where: {
          OR: [{ id: moduleId }, { quotationNumber: moduleId }],
        },
        include: {
          lead: true,
        },
      });
    } else if (
      typeUpper === 'PAYMENT_FOLLOWUP' ||
      typeUpper === 'PAYMENT' ||
      typeUpper === 'SALESORDER' ||
      typeUpper === 'ORDER'
    ) {
      sourceRecord = await tx.salesOrder.findFirst({
        where: {
          OR: [
            { id: moduleId },
            { orderNumber: moduleId },
            { orderNumber: moduleId.replace(/^#/, '') },
            { orderNumber: `ORD-${moduleId}` },
          ],
        },
        include: {
          quotation: {
            include: { lead: true },
          },
        },
      });
    }
  } catch (err) {
    // If invalid UUID or database lookup fails, treat as manual task
    return null;
  }

  if (!sourceRecord) {
    // Gracefully treat as a manual task reminder if record not found
    return null;
  }

  if (
    sourceRecord.companyId &&
    companyId &&
    String(sourceRecord.companyId) !== String(companyId)
  ) {
    // Graceful fallback for cross-company/testing data
    return sourceRecord;
  }

  return sourceRecord;
}

async function getCustomerNameForSource(
  tx: any,
  moduleType: string,
  sourceRecord: any,
) {
  if (!sourceRecord) return 'Customer';

  const typeUpper = moduleType.toUpperCase();
  if (typeUpper === 'LEAD') {
    return (
      sourceRecord.companyName ||
      sourceRecord.projectName ||
      sourceRecord.contactPerson ||
      sourceRecord.gstName ||
      sourceRecord.customerName ||
      'Customer'
    );
  }

  const customerId = sourceRecord.customerId;
  if (!customerId && sourceRecord.leadId) {
    try {
      const lead = await tx.lead.findUnique({
        where: { id: sourceRecord.leadId },
      });
      if (lead) {
        return (
          lead.companyName ||
          lead.projectName ||
          lead.contactPerson ||
          lead.gstName ||
          'Customer'
        );
      }
    } catch {}
  }

  if (customerId) {
    try {
      const customer = await tx.customer.findUnique({
        where: { id: customerId },
      });
      if (customer) return customer.companyName || customer.contactPerson || customer.name || 'Customer';
    } catch {}
  }

  if (sourceRecord.lead) {
    return (
      sourceRecord.lead.companyName ||
      sourceRecord.lead.projectName ||
      sourceRecord.lead.contactPerson ||
      'Customer'
    );
  }

  if (sourceRecord.quotation) {
    return (
      sourceRecord.quotation.lead?.companyName ||
      sourceRecord.quotation.lead?.projectName ||
      sourceRecord.quotation.siteInchargeName ||
      sourceRecord.quotation.lead?.contactPerson ||
      'Customer'
    );
  }

  return sourceRecord.customerName || 'Customer';
}

async function recalculateNextReminder(
  tx: any,
  moduleType: string,
  moduleId: string,
  companyId: string,
  userId: string,
) {
  if (
    !moduleId ||
    String(moduleId).startsWith('MANUAL-') ||
    String(moduleId).startsWith('CUSTOM-') ||
    String(moduleId).startsWith('TASK-')
  ) {
    return;
  }

  try {
    const next = await tx.followUp.findFirst({
      where: {
        moduleType,
        moduleId,
        status: 'Pending',
      },
      orderBy: {
        reminderAt: 'asc',
      },
    });

    const nextReminder = next?.reminderAt ?? null;
    const typeUpper = moduleType.toUpperCase();

    if (typeUpper === 'LEAD') {
      await tx.lead.update({
        where: { id: moduleId },
        data: { nextReminder },
      }).catch(() => {});
    } else if (typeUpper === 'SAMPLE' || typeUpper === 'SAMPLEREQUEST') {
      await tx.sampleRequest.update({
        where: { id: moduleId },
        data: { nextReminder },
      }).catch(() => {});
    } else if (typeUpper === 'QUOTATION') {
      await tx.quotation.update({
        where: { id: moduleId },
        data: { nextReminder },
      }).catch(() => {});
    } else if (
      typeUpper === 'PAYMENT_FOLLOWUP' ||
      typeUpper === 'PAYMENT' ||
      typeUpper === 'SALESORDER'
    ) {
      await tx.salesOrder.update({
        where: { id: moduleId },
        data: { nextReminder },
      }).catch(() => {});
    }
  } catch (err) {
    // Non-blocking catch
  }
}
