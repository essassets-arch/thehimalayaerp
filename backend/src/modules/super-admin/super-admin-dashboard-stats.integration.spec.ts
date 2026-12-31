import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { computeSuperAdminDashboardStats } from './super-admin-dashboard-stats';

const databaseUrl = process.env.DASHBOARD_TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase('Super Admin dashboard on PostgreSQL', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    const target = new URL(databaseUrl!);
    if (
      target.hostname !== '127.0.0.1' ||
      !target.pathname.endsWith('_browser_test')
    ) {
      throw new Error(
        'Dashboard integration tests require a disposable loopback browser-test database',
      );
    }
    prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  });

  afterAll(async () => prisma?.$disconnect());

  it('reconciles invoices, allocated payments and aged balances and bounds detail rows', async () => {
    const rollback = new Error('Rollback dashboard fixtures');
    await expect(
      prisma.$transaction(
        async (tx) => {
          const company = await tx.company.create({
            data: {
              name: 'Dashboard regression test',
              publicId: 'DASHBOARD-REGRESSION',
            },
          });
          const branch = await tx.branch.create({
            data: {
              name: 'Dashboard branch',
              publicId: 'DASHBOARD-REGRESSION-BRANCH',
              companyId: company.id,
            },
          });
          const customer = await tx.customer.create({
            data: {
              companyName: 'Regression customer',
              companyId: company.id,
              branchId: branch.id,
            },
          });
          const juneDate = new Date('2026-06-15T06:00:00Z');
          const previousDate = new Date('2026-04-01T06:00:00Z');
          const orderData = {
            customerId: customer.id,
            createdById: 'test',
            subtotal: 1000,
            taxableAmount: 1000,
            totalAmount: 1000,
            orderDate: juneDate,
            createdAt: juneDate,
          };
          const order = await tx.salesOrder.create({
            data: {
              ...orderData,
              orderNumber: 'DASH-TEST-INVOICED',
              status: 'CONFIRMED',
            },
          });
          await tx.salesOrder.createMany({
            data: [
              { ...orderData, orderNumber: 'DASH-TEST-DRAFT', status: 'DRAFT' },
              {
                ...orderData,
                orderNumber: 'DASH-TEST-CANCELLED',
                status: 'CANCELLED',
              },
              ...Array.from({ length: 25 }, (_, index) => ({
                ...orderData,
                orderNumber: `DASH-TEST-COMPLETED-${index}`,
                status: 'COMPLETED' as const,
              })),
            ],
          });

          const current = await tx.salesInvoice.create({
            data: {
              salesOrderId: order.id,
              invoiceNumber: 'DASH-INV-CURRENT',
              status: 'PARTIALLY_PAID',
              totalAmount: 1000,
              createdAt: juneDate,
            },
          });
          await tx.salesInvoice.createMany({
            data: [
              {
                salesOrderId: order.id,
                invoiceNumber: 'DASH-INV-OLDER',
                status: 'POSTED',
                totalAmount: 500,
                createdAt: previousDate,
              },
              {
                salesOrderId: order.id,
                invoiceNumber: 'DASH-INV-VOID',
                status: 'VOID',
                totalAmount: 100,
                createdAt: juneDate,
              },
            ],
          });
          const payment = await tx.customerPayment.create({
            data: {
              customerId: customer.id,
              paymentNo: 'DASH-PAY-ALLOCATED',
              status: 'PARTIALLY_ALLOCATED',
              amount: 400,
              receivedAt: juneDate,
            },
          });
          await tx.paymentAllocation.create({
            data: {
              paymentId: payment.id,
              invoiceId: current.id,
              amount: 300,
              createdAt: juneDate,
            },
          });

          await tx.salesInvoice.createMany({
            data: [
              {
                salesOrderId: order.id,
                invoiceNumber: 'DASH-INV-IST-START',
                status: 'POSTED',
                totalAmount: 77,
                createdAt: new Date('2026-05-31T18:30:00.000Z'),
              },
              {
                salesOrderId: order.id,
                invoiceNumber: 'DASH-INV-IST-NEXT-DAY',
                status: 'POSTED',
                totalAmount: 13,
                createdAt: new Date('2026-06-30T18:30:00.000Z'),
              },
            ],
          });
          const july = new Date('2026-07-02T10:00:00Z');
          const postedLate = await tx.salesInvoice.create({
            data: {
              salesOrderId: order.id,
              invoiceNumber: 'DASH-INV-POSTED-LATE',
              status: 'POSTED',
              totalAmount: 900,
              createdAt: juneDate,
            },
          });
          const reversedLate = await tx.salesInvoice.create({
            data: {
              salesOrderId: order.id,
              invoiceNumber: 'DASH-INV-REVERSED-LATE',
              status: 'VOID',
              totalAmount: 40,
              createdAt: juneDate,
            },
          });
          const ledgerData = {
            customerId: customer.id,
            referenceType: 'SalesInvoice',
          };
          const posting = await tx.customerLedger.create({
            data: {
              ...ledgerData,
              referenceId: reversedLate.id,
              type: 'INVOICE',
              amount: 40,
              debit: 40,
              createdAt: juneDate,
            },
          });
          await tx.customerLedger.createMany({
            data: [
              {
                ...ledgerData,
                referenceId: postedLate.id,
                type: 'INVOICE',
                amount: 900,
                debit: 900,
                createdAt: july,
              },
              {
                ...ledgerData,
                referenceId: reversedLate.id,
                reversalOfId: posting.id,
                type: 'REVERSAL',
                amount: 40,
                credit: 40,
                createdAt: july,
              },
            ],
          });
          await tx.customerPayment.create({
            data: {
              customerId: customer.id,
              paymentNo: 'DASH-PAY-PENDING',
              amount: 80,
              status: 'RECEIVED',
              receivedAt: juneDate,
            },
          });
          const bouncedLater = await tx.customerPayment.create({
            data: {
              customerId: customer.id,
              paymentNo: 'DASH-PAY-BOUNCED-LATER',
              amount: 50,
              status: 'BOUNCED',
              receivedAt: juneDate,
              verifiedAt: juneDate,
              rejectedAt: july,
            },
          });
          await tx.paymentAllocation.create({
            data: {
              paymentId: bouncedLater.id,
              invoiceId: current.id,
              amount: 50,
              createdAt: juneDate,
            },
          });
          const warehouse = await tx.warehouse.create({
            data: {
              companyId: company.id,
              branchId: branch.id,
              name: 'Dashboard regression warehouse',
            },
          });
          const material = await tx.rawMaterial.create({
            data: {
              companyId: company.id,
              publicId: 'DASH-RAW',
              name: 'Dashboard stocked material',
              unit: 'kg',
              minimumStock: 10,
            },
          });
          await tx.inventoryTransaction.create({
            data: {
              rawMaterialId: material.id,
              companyId: company.id,
              warehouseId: warehouse.id,
              quantity: 100,
              type: 'OPENING_STOCK',
            },
          });

          const readDashboard = (startDate: string, endDate: string) =>
            computeSuperAdminDashboardStats(
              tx as unknown as PrismaService,
              async (tasks) => {
                const rows = [];
                for (const task of tasks) rows.push(await task());
                return rows;
              },
              { startDate, endDate, branchId: branch.id },
            );
          const dashboard = await readDashboard('2026-06-01', '2026-06-30');

          expect(dashboard.period.startDate).toBe('2026-06-01');
          expect(dashboard.financial).toMatchObject({
            totalSales: 1117,
            confirmedOrders: 1,
            bookedOrderCount: 26,
            bookedOrderValue: 26000,
            hasPostedInvoiceHistory: true,
            paymentReceived: 450,
            outstanding: 1267,
            overdue: 500,
            pendingInvoices: 4,
            debtorCustomers: 1,
          });
          expect(
            dashboard.ageingData.reduce(
              (sum, bucket) => sum + bucket.amount,
              0,
            ),
          ).toBe(1267);
          expect(dashboard.lowStockAlertList).not.toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                name: 'Dashboard stocked material (Raw Material)',
              }),
            ]),
          );
          expect(dashboard.recentOrders.length).toBe(15);
          expect(dashboard.orderProfitability.length).toBeLessThanOrEqual(15);

          const marchDate = new Date('2026-03-15T06:00:00Z');
          const draftOnlyOrder = await tx.salesOrder.create({
            data: {
              ...orderData,
              orderNumber: 'DASH-TEST-DRAFT-INVOICE-ORDER',
              status: 'CONFIRMED',
              orderDate: marchDate,
              createdAt: marchDate,
            },
          });
          await tx.salesInvoice.create({
            data: {
              salesOrderId: draftOnlyOrder.id,
              invoiceNumber: 'DASH-INV-DRAFT-ONLY',
              status: 'DRAFT',
              totalAmount: 1000,
              createdAt: marchDate,
            },
          });
          await tx.customerPayment.create({
            data: {
              customerId: customer.id,
              paymentNo: 'DASH-PAY-PRIOR-TO-POSTING',
              amount: 35,
              status: 'VERIFIED',
              receivedAt: marchDate,
              verifiedAt: marchDate,
            },
          });

          const draftOnlyDashboard = await readDashboard(
            '2026-03-01',
            '2026-03-31',
          );
          expect(draftOnlyDashboard.financial).toMatchObject({
            bookedOrderCount: 1,
            bookedOrderValue: 1000,
            totalSales: 0,
            confirmedOrders: 0,
            hasPostedInvoiceHistory: false,
            paymentReceived: 35,
            outstanding: 0,
          });
          throw rollback;
        },
        { timeout: 15000 },
      ),
    ).rejects.toBe(rollback);
  });
});
