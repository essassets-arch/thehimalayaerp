import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { getIstDateString } from '../location/location-time.util';
import { computeSuperAdminDashboardStats } from '../super-admin/super-admin-dashboard-stats';
import { WorkflowService } from '../workflow/workflow.service';
import { InvoicesService } from './invoices.service';

const url = process.env.INVOICE_QUEUE_TEST_DATABASE_URL;
const describeWithDatabase = url ? describe : describe.skip;

describeWithDatabase('Finance invoice queue on PostgreSQL', () => {
  let db: PrismaClient;

  beforeAll(() => {
    const target = new URL(url!);
    if (
      target.hostname !== '127.0.0.1' ||
      target.pathname !== '/himalaya_invoice_queue_browser_test'
    ) {
      throw new Error('Invoice tests require the disposable loopback database');
    }
    db = new PrismaClient({ datasourceUrl: url });
  });

  afterAll(async () => db?.$disconnect());

  it('lists unassigned dispatch drafts within the company and posts once to the ledger and dashboard', async () => {
    const run = randomUUID();
    const amount = '1250.37';
    const prisma = db as unknown as PrismaService;
    const service = new InvoicesService(prisma, new WorkflowService(prisma));
    const role = await db.role.upsert({
      where: { code: 'FINANCE_EXECUTIVE' },
      update: {},
      create: {
        code: 'FINANCE_EXECUTIVE',
        name: 'Finance Executive',
        publicId: `INV-ROLE-${run}`,
      },
    });
    const workflow = await db.workflowDefinition.upsert({
      where: { code: 'INVOICE' },
      update: {},
      create: { code: 'INVOICE', name: 'Invoice' },
    });
    async function state(code: string, sequence: number) {
      return (
        (await db.workflowState.findFirst({
          where: { workflowId: workflow.id, code },
        })) ??
        db.workflowState.create({
          data: {
            workflowId: workflow.id,
            code,
            name: code,
            sequence,
            isInitial: code === 'DRAFT',
          },
        })
      );
    }

    const draft = await state('DRAFT', 1);
    const posted = await state('POSTED', 2);
    const postTransition = {
      workflowId: workflow.id,
      fromStateId: draft.id,
      toStateId: posted.id,
      actionName: 'POST',
    };
    if (!(await db.workflowTransition.findFirst({ where: postTransition }))) {
      await db.workflowTransition.create({
        data: {
          ...postTransition,
          actionLabel: 'Post Invoice',
          requiredRole: role.code,
        },
      });
    }

    async function fixture(label: string) {
      const key = `${label}-${run}`;
      const company = await db.company.create({
        data: { publicId: `INV-COMP-${key}`, name: `Invoice company ${label}` },
      });
      const branch = await db.branch.create({
        data: {
          publicId: `INV-BRANCH-${key}`,
          name: `Invoice branch ${label}`,
          companyId: company.id,
        },
      });
      const user = await db.user.create({
        data: {
          publicId: `INV-USER-${key}`,
          email: `invoice-${key}@example.test`,
          name: `Invoice user ${label}`,
          companyId: company.id,
          roleId: role.id,
          password: 'fixture-account-without-login',
        },
      });
      const customer = await db.customer.create({
        data: {
          companyId: company.id,
          branchId: branch.id,
          companyName: `Invoice customer ${label}`,
        },
      });
      const product = await db.product.create({
        data: {
          publicId: `INV-PROD-${key}`,
          companyId: company.id,
          name: 'Fixture product',
          unit: 'ea',
          unitPrice: amount,
        },
      });
      const order = await db.salesOrder.create({
        data: {
          customerId: customer.id,
          orderNumber: `INV-ORDER-${key}`,
          status: 'COMPLETED',
          createdById: user.id,
          subtotal: amount,
          taxableAmount: amount,
          totalAmount: amount,
          items: {
            create: {
              productId: product.id,
              productNameSnapshot: product.name,
              orderedQuantity: 1,
              unit: product.unit,
              unitPrice: amount,
              taxableAmount: amount,
              lineTotal: amount,
            },
          },
        },
        include: { items: true },
      });
      const dispatch = await db.dispatch.create({
        data: {
          dispatchNo: `INV-DISPATCH-${key}`,
          salesOrderId: order.id,
          status: 'DELIVERED',
        },
      });
      const invoice = await db.salesInvoice.create({
        data: {
          invoiceNumber: `INV-DRAFT-${key}`,
          salesOrderId: order.id,
          dispatchId: dispatch.id,
          workflowStateId: draft.id,
          totalAmount: amount,
          items: {
            create: {
              salesOrderItemId: order.items[0].id,
              quantity: 1,
              amount,
            },
          },
        },
      });
      return {
        actor: { userId: user.id, role: role.code, companyId: company.id },
        branchId: branch.id,
        customerId: customer.id,
        invoice,
      };
    }

    // Create the unrelated company first to exercise audit tenant attribution.
    const other = await fixture('other');
    const own = await fixture('own');

    expect(own.invoice.createdById).toBeNull();
    const queue = await service.listInvoices(own.actor, {
      page: 1,
      limit: 10,
      status: 'DRAFT',
      dispatchOnly: true,
      search: 'customer own',
    });
    expect(queue).toMatchObject({
      items: [{ id: own.invoice.id }],
      pagination: { total: 1 },
    });
    await expect(
      service.getInvoice(own.invoice.id, own.actor),
    ).resolves.toMatchObject({
      id: own.invoice.id,
      status: 'DRAFT',
    });
    await expect(
      service.getInvoice(other.invoice.id, own.actor),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.processAction(other.invoice.id, 'POST', own.actor),
    ).rejects.toMatchObject({ status: 404 });

    const today = getIstDateString(new Date());
    const dashboard = () =>
      computeSuperAdminDashboardStats(
        prisma,
        async (tasks) => {
          const results = [];
          for (const runTask of tasks) results.push(await runTask());
          return results;
        },
        { branchId: own.branchId, startDate: today, endDate: today },
      );
    expect((await dashboard()).financial).toMatchObject({
      bookedOrderCount: 1,
      confirmedOrders: 0,
      totalSales: 0,
    });

    const attempts = await Promise.allSettled([
      service.processAction(
        own.invoice.id,
        'POST',
        own.actor,
        'Finance queue regression',
      ),
      service.processAction(
        own.invoice.id,
        'POST',
        own.actor,
        'Finance queue regression',
      ),
    ]);
    expect(
      attempts.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      attempts.filter((result) => result.status === 'rejected'),
    ).toMatchObject([{ reason: { status: 409 } }]);

    const ledger = await db.customerLedger.findMany({
      where: {
        referenceId: own.invoice.id,
        referenceType: 'SalesInvoice',
        type: 'INVOICE',
      },
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].customerId).toBe(own.customerId);
    expect(ledger[0].debit.toFixed(2)).toBe(amount);
    expect(
      await db.workflowHistory.count({
        where: {
          entityId: own.invoice.id,
          companyId: own.actor.companyId,
          action: 'POST',
        },
      }),
    ).toBe(1);
    expect(
      await db.salesInvoice.findUniqueOrThrow({
        where: { id: other.invoice.id },
      }),
    ).toMatchObject({ status: 'DRAFT' });
    expect((await dashboard()).financial).toMatchObject({
      bookedOrderCount: 1,
      confirmedOrders: 1,
      totalSales: Number(amount),
      outstanding: Number(amount),
      paymentReceived: 0,
      hasPostedInvoiceHistory: true,
    });
  }, 45000);
});
