import { PrismaService } from '../../database/prisma.service';
import type { RunBatchedFn } from './super-admin-dashboard-stats';

export async function computeSuperAdminCommandCenter(
  prisma: PrismaService,
  runBatched: RunBatchedFn,
  query: any,
  companyId: string,
) {
    const isCompanyScoped =
      companyId && companyId !== 'null' && companyId !== 'undefined';
    const toNumber = (value: any) => Number(value ?? 0);
    const percentage = (numerator: number, denominator: number) =>
      denominator ? Number(((numerator / denominator) * 100).toFixed(2)) : 0;
    const dayStart = (value: Date) =>
      new Date(value.getFullYear(), value.getMonth(), value.getDate());
    const now = new Date();
    const end = query?.to ? new Date(`${query.to}T23:59:59.999Z`) : now;
    const start = query?.from
      ? new Date(`${query.from}T00:00:00.000Z`)
      : new Date(end.getFullYear(), end.getMonth(), 1);
    const duration = Math.max(1, end.getTime() - start.getTime() + 1);
    const previousEnd = new Date(start.getTime() - 1);
    const previousStart = new Date(previousEnd.getTime() - duration + 1);
    const inRange = { gte: start, lte: end };
    const salesRole: any = {
      deletedAt: null,
      email: { not: { endsWith: '.test' } },
      OR: [
        {
          role: {
            code: {
              in: [
                'SALES_EXECUTIVE',
                'SUPER_SALES',
                'SALES_MANAGER',
                'SALES_ADMIN',
              ],
            },
          },
        },
        { role: { code: { contains: 'SALES', mode: 'insensitive' } } },
        { role: { name: { contains: 'Sales', mode: 'insensitive' } } },
        { email: { contains: 'sales', mode: 'insensitive' } },
      ],
    };
    const orderWhere: any = {
      deletedAt: null,
      createdAt: inRange,
      ...(isCompanyScoped ? { customer: { companyId } } : {}),
      ...(query?.customerId ? { customerId: query.customerId } : {}),
      ...(query?.salespersonId
        ? { salesExecutiveId: query.salespersonId }
        : {}),
      ...(query?.status ? { status: query.status } : {}),
      ...(query?.branchId
        ? {
            customer: {
              ...(isCompanyScoped ? { companyId } : {}),
              branchId: query.branchId,
            },
          }
        : {}),
      ...(query?.productId || query?.categoryId
        ? {
            items: {
              some: {
                ...(query.productId ? { productId: query.productId } : {}),
                ...(query.categoryId
                  ? { product: { category: query.categoryId } }
                  : {}),
              },
            },
          }
        : {}),
    };
    const priorOrderWhere = {
      ...orderWhere,
      createdAt: { gte: previousStart, lte: previousEnd },
    };
    const [
      salespeople,
      branches,
      customers,
      products,
      orders,
      previousOrders,
      payments,
      invoices,
      leads,
      quotations,
      samples,
      dispatches,
      workOrders,
      qcInspections,
      targets,
    ] = (await runBatched<any>(
      [
        () =>
          prisma.user
            .findMany({
              where: salesRole,
              select: {
                id: true,
                name: true,
                email: true,
                role: { select: { code: true, name: true } },
              },
              orderBy: { name: 'asc' },
            })
            .catch(() => []),
        () =>
          prisma.branch
            .findMany({
              where: { ...(isCompanyScoped ? { companyId } : {}), deletedAt: null },
              select: { id: true, name: true },
            })
            .catch(() => []),
        () =>
          prisma.customer
            .findMany({
              where: { ...(isCompanyScoped ? { companyId } : {}), deletedAt: null },
              select: { id: true, companyName: true },
            })
            .catch(() => []),
        () =>
          prisma.product
            .findMany({
              where: { ...(isCompanyScoped ? { companyId } : {}), isActive: true },
              select: { id: true, name: true, category: true },
            })
            .catch(() => []),
        () =>
          prisma.salesOrder
            .findMany({
              where: orderWhere,
              include: {
                customer: true,
                salesExecutive: { select: { id: true, name: true, email: true } },
                items: { include: { product: true } },
                invoices: {
                  include: { paymentAllocations: { include: { payment: true } } },
                },
                dispatches: true,
              },
            })
            .catch(() => []),
        () =>
          prisma.salesOrder
            .findMany({ where: priorOrderWhere, select: { status: true, totalAmount: true } })
            .catch(() => []),
        () =>
          prisma.customerPayment
            .findMany({
              where: {
                status: 'VERIFIED',
                receivedAt: inRange,
                ...(isCompanyScoped ? { customer: { companyId } } : {}),
                ...(query?.salespersonId
                  ? { salesOrder: { salesExecutiveId: query.salespersonId } }
                  : {}),
              },
              include: { salesOrder: true },
            })
            .catch(() => []),
        () =>
          prisma.salesInvoice
            .findMany({
              where: {
                createdAt: { lte: end },
                ...(isCompanyScoped
                  ? { salesOrder: { customer: { companyId } } }
                  : {}),
              },
              include: {
                salesOrder: { include: { customer: true, salesExecutive: true } },
                paymentAllocations: { include: { payment: true } },
              },
            })
            .catch(() => []),
        () =>
          prisma.lead
            .findMany({
              where: {
                deletedAt: null,
                ...(isCompanyScoped ? { companyId } : {}),
                ...(query?.salespersonId
                  ? {
                      OR: [
                        { salesExecutiveId: query.salespersonId },
                        { assignedToId: query.salespersonId },
                        { createdById: query.salespersonId },
                      ],
                    }
                  : {}),
              },
              select: {
                id: true,
                salesExecutiveId: true,
                assignedToId: true,
                createdById: true,
                createdAt: true,
                convertedAt: true,
                source: true,
              },
            })
            .catch(() => []),
        () =>
          prisma.quotation
            .findMany({
              where: {
                ...(isCompanyScoped ? { companyId } : {}),
                createdAt: inRange,
                deletedAt: null,
                ...(query?.salespersonId
                  ? {
                      OR: [
                        { salesExecutiveId: query.salespersonId },
                        { createdById: query.salespersonId },
                      ],
                    }
                  : {}),
              },
              select: {
                id: true,
                salesExecutiveId: true,
                createdById: true,
                salesOrder: { select: { id: true } },
              },
            })
            .catch(() => []),
        () =>
          prisma.sampleRequest
            .findMany({
              where: {
                ...(isCompanyScoped ? { companyId } : {}),
                requestedDate: inRange,
                deletedAt: null,
                ...(query?.salespersonId
                  ? { salesExecutiveId: query.salespersonId }
                  : {}),
              },
              select: { id: true, status: true, deliveredAt: true },
            })
            .catch(() => []),
        () =>
          prisma.dispatch
            .findMany({
              where: {
                createdAt: inRange,
                ...(isCompanyScoped
                  ? { salesOrder: { customer: { companyId } } }
                  : {}),
                ...(query?.salespersonId
                  ? { salesOrder: { salesExecutiveId: query.salespersonId } }
                  : {}),
              },
              include: { salesOrder: true },
            })
            .catch(() => []),
        () =>
          prisma.workOrder
            .findMany({
              where: {
                createdAt: inRange,
                ...(isCompanyScoped
                  ? { productionPlan: { salesOrder: { customer: { companyId } } } }
                  : {}),
              },
              include: {
                productionPlan: { include: { salesOrder: true } },
                qcInspections: true,
                shiftEntries: true,
                scrapEntries: true,
              },
            })
            .catch(() => []),
        () =>
          prisma.qCInspection
            .findMany({
              where: {
                createdAt: inRange,
                ...(isCompanyScoped
                  ? {
                      workOrder: {
                        productionPlan: { salesOrder: { customer: { companyId } } },
                      },
                    }
                  : {}),
              },
            })
            .catch(() => []),
        () =>
          prisma.salesTarget
            .findMany({
              where: {
                status: 'ACTIVE',
                startDate: { lte: end },
                endDate: { gte: start },
                ...(isCompanyScoped ? { salesperson: { companyId } } : {}),
              },
            })
            .catch(() => []),
      ],
      4,
    )) as any[];

    const confirmedStatuses = new Set([
      'CONFIRMED',
      'SENT_TO_PLANT',
      'SENT_TO_PLANT_HEAD',
      'PLANT_APPROVED',
      'READY_FOR_PRODUCTION',
      'IN_PRODUCTION',
      'READY_FOR_DISPATCH',
      'COMPLETED',
    ]);
    const confirmedOrders = orders.filter((order: any) =>
      confirmedStatuses.has(order.status),
    );
    const grossSalesRevenue = confirmedOrders.reduce(
      (sum: number, order: any) => sum + toNumber(order.totalAmount),
      0,
    );
    const cashCollections = payments.reduce(
      (sum: number, payment: any) => sum + toNumber(payment.amount),
      0,
    );
    const invoiceRows = invoices.filter(
      (invoice: any) => invoice.status !== 'DRAFT',
    );
    const receivables = invoiceRows.map((invoice: any) => ({
      invoice,
      paid: invoice.paymentAllocations
        .filter((a: any) => a.payment.status === 'VERIFIED')
        .reduce((sum: number, a: any) => sum + toNumber(a.amount), 0),
    }));
    const outstandingReceivables = receivables.reduce(
      (sum: number, row: any) =>
        sum + Math.max(0, toNumber(row.invoice.totalAmount) - row.paid),
      0,
    );
    const previousRevenue = previousOrders
      .filter((order: any) => confirmedStatuses.has(order.status))
      .reduce(
        (sum: number, order: any) => sum + toNumber(order.totalAmount),
        0,
      );
    const periodLeads = leads.filter(
      (lead: any) => lead.createdAt >= start && lead.createdAt <= end,
    );
    const activeLeads = leads.filter((lead: any) => !lead.convertedAt).length;
    const convertedLeads = periodLeads.filter(
      (lead: any) => !!lead.convertedAt,
    ).length;
    const passedQc = qcInspections.filter((item: any) =>
      ['PASSED', 'APPROVED'].includes(item.status),
    ).length;
    const completedQc = qcInspections.filter((item: any) =>
      ['PASSED', 'APPROVED', 'FAILED', 'REWORK', 'PARTIAL'].includes(
        item.status,
      ),
    ).length;
    const delivered = dispatches.filter(
      (item: any) => item.status === 'DELIVERED',
    );
    const onTimeDelivered = delivered.filter(
      (item: any) =>
        !item.salesOrder.requestedDeliveryDate ||
        item.deliveredAt <= item.salesOrder.requestedDeliveryDate,
    ).length;
    const produced = workOrders.reduce(
      (sum: number, item: any) =>
        sum +
        item.shiftEntries.reduce(
          (subtotal: number, entry: any) =>
            subtotal + toNumber(entry.producedQty),
          0,
        ),
      0,
    );
    const planned = workOrders.reduce(
      (sum: number, item: any) => sum + toNumber(item.quantity),
      0,
    );
    const ageBuckets: any = {
      '0_30': { amount: 0, invoices: 0 },
      '31_60': { amount: 0, invoices: 0 },
      '61_90': { amount: 0, invoices: 0 },
      '90_plus': { amount: 0, invoices: 0 },
    };
    receivables.forEach((row: any) => {
      const remaining = Math.max(
        0,
        toNumber(row.invoice.totalAmount) - row.paid,
      );
      if (!remaining) return;
      const age = Math.max(
        0,
        Math.floor(
          (now.getTime() - row.invoice.createdAt.getTime()) / 86400000,
        ),
      );
      const key =
        age <= 30
          ? '0_30'
          : age <= 60
            ? '31_60'
            : age <= 90
              ? '61_90'
              : '90_plus';
      ageBuckets[key].amount += remaining;
      ageBuckets[key].invoices += 1;
    });
    const targetByUser = new Map<string, number>();
    targets.forEach((target: any) =>
      targetByUser.set(
        target.salespersonId,
        (targetByUser.get(target.salespersonId) || 0) +
          toNumber(target.revenueTarget),
      ),
    );
    const executives = salespeople.map((user: any) => {
      const owns = (record: any) =>
        [
          record.salesExecutiveId,
          record.assignedToId,
          record.createdById,
        ].includes(user.id);
      const userOrders = confirmedOrders.filter(owns);
      const revenue = userOrders.reduce(
        (sum: number, order: any) => sum + toNumber(order.totalAmount),
        0,
      );
      const userPayments = payments
        .filter((payment: any) => owns(payment.salesOrder || {}))
        .reduce(
          (sum: number, payment: any) => sum + toNumber(payment.amount),
          0,
        );
      const userLeads = leads.filter(owns);
      const userQuotations = quotations.filter(owns);
      const targetRevenue = targetByUser.get(user.id) ?? null;
      return {
        userId: user.id,
        executive: user.name,
        name: user.name,
        email: user.email,
        leads: userLeads.length,
        leadsBreakdown: {
          total: userLeads.length,
          active: userLeads.filter((lead: any) => !lead.convertedAt).length,
          converted: userLeads.filter((lead: any) => lead.convertedAt).length,
        },
        quotations: {
          total: userQuotations.length,
          converted: userQuotations.filter(
            (quotation: any) => quotation.salesOrder,
          ).length,
        },
        orders: {
          total: orders.filter(owns).length,
          confirmed: userOrders.length,
          delivered: userOrders.filter((order: any) =>
            order.dispatches.some(
              (dispatch: any) => dispatch.status === 'DELIVERED',
            ),
          ).length,
        },
        revenue: revenue,
        revenueGenerated: revenue,
        collections: userPayments,
        outstanding: Math.max(0, revenue - userPayments),
        conversionRate: percentage(
          userLeads.filter((lead: any) => lead.convertedAt).length,
          userLeads.length,
        ),
        quotationConversionRate: percentage(
          userQuotations.filter((quotation: any) => quotation.salesOrder)
            .length,
          userQuotations.length,
        ),
        averageOrderValue: userOrders.length ? revenue / userOrders.length : 0,
        targetRevenue,
        achievementPercent: targetRevenue
          ? percentage(revenue, targetRevenue)
          : null,
      };
    });
    const kpi = (
      value: number,
      previousValue = 0,
      target: number | null = null,
    ) => ({
      value,
      previousValue,
      changePercent: previousValue
        ? percentage(value - previousValue, previousValue)
        : 0,
      target,
      achievementPercent: target ? percentage(value, target) : null,
    });
    const sourceCounts = new Map<string, number>();
    periodLeads.forEach((lead: any) =>
      sourceCounts.set(
        lead.source || 'UNSPECIFIED',
        (sourceCounts.get(lead.source || 'UNSPECIFIED') || 0) + 1,
      ),
    );
    const billingsReceipts = new Map<string, any>();
    confirmedOrders.forEach((order: any) => {
      const key = order.orderDate.toISOString().slice(0, 10);
      const point = billingsReceipts.get(key) || {
        period: key,
        billings: 0,
        receipts: 0,
      };
      point.billings += toNumber(order.totalAmount);
      billingsReceipts.set(key, point);
    });
    payments.forEach((payment: any) => {
      const key = (payment.receivedAt || payment.createdAt)
        .toISOString()
        .slice(0, 10);
      const point = billingsReceipts.get(key) || {
        period: key,
        billings: 0,
        receipts: 0,
      };
      point.receipts += toNumber(payment.amount);
      billingsReceipts.set(key, point);
    });
    const criticalExceptions = receivables
      .filter(
        (row: any) =>
          Math.max(0, toNumber(row.invoice.totalAmount) - row.paid) > 0 &&
          row.invoice.createdAt < now,
      )
      .map((row: any) => ({
        type: 'OVERDUE_RECEIVABLE',
        severity: 'HIGH',
        customer: row.invoice.salesOrder.customer.companyName,
        amount: Math.max(0, toNumber(row.invoice.totalAmount) - row.paid),
        daysOverdue: Math.floor(
          (now.getTime() - row.invoice.createdAt.getTime()) / 86400000,
        ),
      }))
      .slice(0, 20);
    return {
      generatedAt: now.toISOString(),
      period: {
        from: start.toISOString().slice(0, 10),
        to: end.toISOString().slice(0, 10),
        previousFrom: previousStart.toISOString().slice(0, 10),
        previousTo: previousEnd.toISOString().slice(0, 10),
        label: `${start.toLocaleDateString('en-GB')} – ${end.toLocaleDateString('en-GB')}`,
      },
      filters: {
        branches,
        customers,
        products,
        categories: [
          ...new Set(
            products.map((product: any) => product.category).filter(Boolean),
          ),
        ],
        salespersons: salespeople.map((user: any) => ({
          id: user.id,
          name: user.name,
          email: user.email,
        })),
        statuses: [
          'CONFIRMED',
          'SENT_TO_PLANT',
          'IN_PRODUCTION',
          'READY_FOR_DISPATCH',
          'COMPLETED',
        ],
      },
      kpis: {
        grossSalesRevenue: kpi(grossSalesRevenue, previousRevenue),
        cashCollections: kpi(cashCollections),
        outstandingReceivables: kpi(outstandingReceivables),
        confirmedOrders: kpi(confirmedOrders.length),
        averageOrderValue: kpi(
          confirmedOrders.length
            ? grossSalesRevenue / confirmedOrders.length
            : 0,
        ),
        activeCrmLeads: kpi(activeLeads),
        leadConversionRate: kpi(percentage(convertedLeads, periodLeads.length)),
        quotationConversionRate: kpi(
          percentage(
            quotations.filter((quotation: any) => quotation.salesOrder).length,
            quotations.length,
          ),
        ),
        productionOutputYield: kpi(percentage(produced, planned)),
        qcPassRate: kpi(percentage(passedQc, completedQc)),
        dispatchesDelivered: kpi(delivered.length),
        onTimeDispatchRate: kpi(percentage(onTimeDelivered, delivered.length)),
        overdueInvoices: kpi(ageBuckets['90_plus'].invoices),
        activeEnterpriseClients: kpi(
          new Set(confirmedOrders.map((order: any) => order.customerId)).size,
        ),
        sampleFulfillment: kpi(
          percentage(
            samples.filter((sample: any) => !!sample.deliveredAt).length,
            samples.length,
          ),
        ),
        reworkAndScrapLoss: { value: 0, dataAvailable: false },
        salesRepAchievement: kpi(
          grossSalesRevenue,
          0,
          [...targetByUser.values()].reduce((sum, value) => sum + value, 0) ||
            null,
        ),
      },
      healthIndexes: {
        salesPipeline: {
          score: percentage(convertedLeads, periodLeads.length),
        },
        productionRuntimes: { score: percentage(produced, planned) },
        qcYields: { score: percentage(passedQc, completedQc) },
        dispatchLogistics: {
          score: percentage(onTimeDelivered, delivered.length),
        },
        collectionsEfficiency: {
          score: percentage(cashCollections, grossSalesRevenue),
        },
        financeCashFlows: {
          score: percentage(cashCollections, grossSalesRevenue),
        },
      },
      criticalExceptions,
      liveFeed: [
        ...confirmedOrders.map((order: any) => ({
          type: 'ORDER_CONFIRMED',
          occurredAt: order.confirmedAt || order.createdAt,
          details: order.orderNumber,
        })),
        ...payments.map((payment: any) => ({
          type: 'PAYMENT_VERIFIED',
          occurredAt:
            payment.verifiedAt || payment.receivedAt || payment.createdAt,
          details: payment.paymentNo,
        })),
        ...delivered.map((dispatch: any) => ({
          type: 'DISPATCH_DELIVERED',
          occurredAt: dispatch.deliveredAt || dispatch.updatedAt,
          details: dispatch.dispatchNo,
        })),
      ]
        .sort(
          (a: any, b: any) => b.occurredAt.getTime() - a.occurredAt.getTime(),
        )
        .slice(0, 50),
      charts: {
        billingsReceipts: [...billingsReceipts.values()].sort(
          (a: any, b: any) => a.period.localeCompare(b.period),
        ),
        productionOutput: [
          { period: start.toISOString().slice(0, 10), planned, produced },
        ],
        leadSources: [...sourceCounts.entries()].map(([source, count]) => ({
          source,
          count,
          percentage: percentage(count, periodLeads.length),
        })),
      },
      executives,
      receivablesAgeing: ageBuckets,
      transactions: orders
        .map((order: any) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          orderDate: order.orderDate,
          customer: order.customer.companyName,
          salesperson: order.salesExecutive?.name || null,
          salespersonId: order.salesExecutiveId,
          product: order.items[0]?.productNameSnapshot || null,
          quantity: order.items.reduce(
            (sum: number, item: any) => sum + toNumber(item.orderedQuantity),
            0,
          ),
          amount: toNumber(order.totalAmount),
          collected: order.invoices.reduce(
            (sum: number, invoice: any) =>
              sum +
              invoice.paymentAllocations
                .filter(
                  (allocation: any) => allocation.payment.status === 'VERIFIED',
                )
                .reduce(
                  (sub: number, allocation: any) =>
                    sub + toNumber(allocation.amount),
                  0,
                ),
            0,
          ),
          status: order.status,
          dispatchStatus: order.dispatches[0]?.status || null,
        }))
        .slice(0, 100),
      pagination: { page: 1, pageSize: 100, total: orders.length },
      diagnostics:
        process.env.NODE_ENV === 'production'
          ? undefined
          : {
              salesUsersFound: salespeople.length,
              leadsMatched: leads.length,
              quotationsMatched: quotations.length,
              ordersMatched: orders.length,
              invoicesMatched: invoices.length,
              paymentsMatched: payments.length,
              workOrdersMatched: workOrders.length,
              qcRecordsMatched: qcInspections.length,
              dispatchesMatched: dispatches.length,
            },
    };
}
