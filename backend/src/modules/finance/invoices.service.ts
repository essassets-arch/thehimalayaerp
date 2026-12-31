import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { WorkflowService } from '../workflow/workflow.service';
import { getAdvancedScope } from '../../common/utils/rbac.util';
import {
  parsePaginationParams,
  formatPaginatedResult,
} from '../../common/utils/pagination.util';

export interface InvoiceActor {
  userId: string;
  role: string;
  companyId?: string;
}

export function isInvoiceAdmin(role: string): boolean {
  return ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN'].includes(role);
}

const invoiceActions = {
  POST: InvoiceStatus.POSTED,
  PARTIAL: InvoiceStatus.PARTIALLY_PAID,
  PAY: InvoiceStatus.PAID,
  VOID: InvoiceStatus.VOID,
  CANCEL: InvoiceStatus.CANCELLED,
};

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflowService: WorkflowService,
  ) {}

  private invoiceScope(actor: InvoiceActor): Prisma.SalesInvoiceWhereInput {
    if (
      !actor.userId ||
      !actor.role ||
      (!actor.companyId && !isInvoiceAdmin(actor.role))
    ) {
      throw new UnauthorizedException(
        'An authenticated invoice scope is required',
      );
    }
    const company = actor.companyId
      ? { salesOrder: { customer: { companyId: actor.companyId } } }
      : {};
    const owner = getAdvancedScope(actor.userId, actor.role, {
      SALES: { salesOrder: { createdById: actor.userId } },
    });
    return { AND: [company, owner] };
  }

  async listInvoices(
    actor: InvoiceActor,
    query: {
      page?: string | number;
      limit?: string | number;
      pageSize?: string | number;
      status?: string;
      dispatchOnly?: boolean;
      search?: string;
    } = {},
  ) {
    const status = (query.status?.trim() || undefined) as
      InvoiceStatus | undefined;
    if (status && !Object.values(InvoiceStatus).includes(status)) {
      throw new BadRequestException('Unknown invoice status');
    }
    const search = query.search?.trim();
    const match = search
      ? { contains: search, mode: Prisma.QueryMode.insensitive }
      : undefined;
    const where: Prisma.SalesInvoiceWhereInput = {
      ...this.invoiceScope(actor),
      status,
      dispatchId: query.dispatchOnly ? { not: null } : undefined,
      OR: match
        ? [
            { invoiceNumber: match },
            { salesOrder: { orderNumber: match } },
            { salesOrder: { customer: { companyName: match } } },
          ]
        : undefined,
    };
    const pagination = parsePaginationParams(query, 50, 100);
    const [items, total] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        include: {
          salesOrder: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              totalAmount: true,
              customerId: true,
              customer: {
                select: {
                  id: true,
                  companyName: true,
                  gstin: true,
                  phone: true,
                },
              },
            },
          },
          workflowState: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      pagination.hasExplicitPagination
        ? this.prisma.salesInvoice.count({ where })
        : Promise.resolve(0),
    ]);
    return formatPaginatedResult(items, total || items.length, pagination);
  }

  async getInvoice(id: string, actor: InvoiceActor) {
    const invoice = await this.prisma.salesInvoice.findUnique({
      where: { id, AND: this.invoiceScope(actor) },
      include: {
        salesOrder: { include: { customer: true } },
        dispatch: true,
        items: { include: { salesOrderItem: true } },
        paymentAllocations: { include: { payment: true } },
        workflowState: true,
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async processAction(
    id: string,
    actionName: string,
    actor: InvoiceActor,
    remarks?: string,
  ) {
    if (!Object.prototype.hasOwnProperty.call(invoiceActions, actionName)) {
      throw new BadRequestException('Unknown invoice action');
    }
    const nextStatus =
      invoiceActions[actionName as keyof typeof invoiceActions];
    const scope = this.invoiceScope(actor);
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.salesInvoice.findUnique({
        where: { id, AND: scope },
        include: {
          salesOrder: {
            select: {
              customerId: true,
              orderNumber: true,
              customer: { select: { companyId: true } },
            },
          },
          _count: { select: { items: true } },
        },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (actionName === 'POST') {
        if (invoice.status !== InvoiceStatus.DRAFT) {
          throw new ConflictException('Only draft invoices can be posted');
        }
        if (invoice._count.items === 0) {
          throw new BadRequestException('Cannot post an empty invoice');
        }
      }

      // Reserve the transition before writing its workflow history and ledger.
      // A second request for the same draft cannot claim it after the first posts.
      const claimed = await tx.salesInvoice.updateMany({
        where: {
          id,
          ...scope,
          status: invoice.status,
          workflowStateId: invoice.workflowStateId,
        },
        data: { status: nextStatus },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('Invoice changed. Refresh and try again.');
      }

      const result = await this.workflowService.processAction(
        {
          entityId: id,
          entityType: 'INVOICE',
          workflowCode: 'INVOICE',
          currentStateId: invoice.workflowStateId!,
          actionName,
          userId: actor.userId,
          companyId: invoice.salesOrder.customer.companyId,
          remarks,
        },
        tx,
      );

      const updated = await tx.salesInvoice.update({
        where: { id },
        data: { workflowStateId: result.nextStateId },
      });

      if (actionName === 'POST') {
        const existingPosting = await tx.customerLedger.findFirst({
          where: {
            referenceId: invoice.id,
            referenceType: 'SalesInvoice',
            type: 'INVOICE',
          },
        });
        if (!existingPosting)
          await tx.customerLedger.create({
            data: {
              customerId: invoice.salesOrder.customerId,
              type: 'INVOICE',
              referenceType: 'SalesInvoice',
              referenceId: invoice.id,
              amount: invoice.totalAmount,
              debit: invoice.totalAmount,
              description: `Invoice generated for Order ${invoice.salesOrder.orderNumber}`,
              createdById: actor.userId,
            },
          });
      }

      if (actionName === 'VOID' || actionName === 'CANCEL') {
        // Create reversal entry if it was posted
        const existingLedger = await tx.customerLedger.findFirst({
          where: {
            referenceId: invoice.id,
            referenceType: 'SalesInvoice',
            type: 'INVOICE',
          },
        });

        if (existingLedger) {
          const existingReversal = await tx.customerLedger.findFirst({
            where: { reversalOfId: existingLedger.id },
          });
          if (!existingReversal)
            await tx.customerLedger.create({
              data: {
                customerId: invoice.salesOrder.customerId,
                type: 'REVERSAL',
                referenceType: 'SalesInvoice',
                referenceId: invoice.id,
                reversalOfId: existingLedger.id,
                amount: existingLedger.amount,
                credit: existingLedger.amount, // Credit to reverse the debit
                description: `Reversal of Invoice ${invoice.id.slice(0, 8)}`,
                createdById: actor.userId,
              },
            });
        }
      }

      return updated;
    });
  }
}
