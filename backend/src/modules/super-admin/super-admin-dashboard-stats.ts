import { PrismaService } from '../../database/prisma.service';
import { getIstDateString, getIstDayBoundsUtc } from '../location/location-time.util';

export type RunBatchedFn = <T>(tasks: Array<() => Promise<T>>, concurrency?: number) => Promise<T[]>;

export async function computeSuperAdminDashboardStats(
  prisma: PrismaService,
  runBatched: RunBatchedFn,
  query: any = {},
) {
    const toNumber = (val: any) =>
      val === null || val === undefined ? 0 : Number(val) || 0;
    const now = new Date();
    // Use IST (Asia/Kolkata, UTC+05:30) day boundaries so Indian morning hours never report 0 for Today
    const istTodayStr = getIstDateString(now);
    const { start: todayStart, end: todayEnd } = getIstDayBoundsUtc(istTodayStr);
    const yesterdayDate = new Date(todayStart.getTime() - 12 * 60 * 60 * 1000);
    const { start: yesterdayStart, end: yesterdayEnd } = getIstDayBoundsUtc(
      getIstDateString(yesterdayDate),
    );
    const [istYear, istMonthNum, istDayNum] = istTodayStr.split('-').map(Number);
    const year = istYear;
    const month = istMonthNum - 1; // 0-indexed
    const period = query?.period || 'This Month';
    const branchId =
      query?.branchId || (query?.branch !== 'All' ? query?.branch : undefined);

    const istStartOfDay = (y: number, m0: number, d: number) =>
      new Date(Date.UTC(y, m0, d, 0, 0, 0, 0) - 330 * 60 * 1000);
    const istEndOfDay = (y: number, m0: number, d: number) =>
      new Date(Date.UTC(y, m0, d, 23, 59, 59, 999) - 330 * 60 * 1000);

    let fromDate = istStartOfDay(year, month, 1);
    let toDate = istEndOfDay(year, month + 1, 0);
    let prevFromDate = istStartOfDay(year, month - 1, 1);
    let prevToDate = istEndOfDay(year, month, 0);

    if (query.from && query.to) {
      fromDate = new Date(`${query.from}T00:00:00.000+05:30`);
      toDate = new Date(`${query.to}T23:59:59.999+05:30`);
      const duration = toDate.getTime() - fromDate.getTime();
      prevToDate = new Date(fromDate.getTime() - 1);
      prevFromDate = new Date(prevToDate.getTime() - duration);
    } else if (query.startDate && query.endDate) {
      fromDate = new Date(`${query.startDate}T00:00:00.000+05:30`);
      toDate = new Date(`${query.endDate}T23:59:59.999+05:30`);
      const duration = toDate.getTime() - fromDate.getTime();
      prevToDate = new Date(fromDate.getTime() - 1);
      prevFromDate = new Date(prevToDate.getTime() - duration);
    } else {
      switch (period) {
        case 'Today': {
          fromDate = todayStart;
          toDate = todayEnd;
          prevFromDate = yesterdayStart;
          prevToDate = yesterdayEnd;
          break;
        }
        case 'Yesterday': {
          fromDate = yesterdayStart;
          toDate = yesterdayEnd;
          const twoDaysAgo = new Date(yesterdayStart.getTime() - 12 * 60 * 60 * 1000);
          const bounds = getIstDayBoundsUtc(getIstDateString(twoDaysAgo));
          prevFromDate = bounds.start;
          prevToDate = bounds.end;
          break;
        }
        case 'This Week': {
          const istDateObj = new Date(Date.UTC(year, month, istDayNum));
          const day = istDateObj.getUTCDay();
          const diff = istDayNum - day + (day === 0 ? -6 : 1);
          fromDate = istStartOfDay(year, month, diff);
          toDate = istEndOfDay(year, month, diff + 6);
          prevFromDate = istStartOfDay(year, month, diff - 7);
          prevToDate = istEndOfDay(year, month, diff - 1);
          break;
        }
        case 'Last Week': {
          const istDateObj = new Date(Date.UTC(year, month, istDayNum));
          const day = istDateObj.getUTCDay();
          const diff = istDayNum - day + (day === 0 ? -6 : 1);
          fromDate = istStartOfDay(year, month, diff - 7);
          toDate = istEndOfDay(year, month, diff - 1);
          prevFromDate = istStartOfDay(year, month, diff - 14);
          prevToDate = istEndOfDay(year, month, diff - 8);
          break;
        }
        case 'This Month': {
          fromDate = istStartOfDay(year, month, 1);
          toDate = istEndOfDay(year, month + 1, 0);
          prevFromDate = istStartOfDay(year, month - 1, 1);
          prevToDate = istEndOfDay(year, month, 0);
          break;
        }
        case 'Last Month': {
          fromDate = istStartOfDay(year, month - 1, 1);
          toDate = istEndOfDay(year, month, 0);
          prevFromDate = istStartOfDay(year, month - 2, 1);
          prevToDate = istEndOfDay(year, month - 1, 0);
          break;
        }
        case 'This Quarter': {
          const qStartMonth = Math.floor(month / 3) * 3;
          fromDate = istStartOfDay(year, qStartMonth, 1);
          toDate = istEndOfDay(year, qStartMonth + 3, 0);
          prevFromDate = istStartOfDay(year, qStartMonth - 3, 1);
          prevToDate = istEndOfDay(year, qStartMonth, 0);
          break;
        }
        case 'Last Quarter': {
          const qStartMonth = Math.floor(month / 3) * 3;
          fromDate = istStartOfDay(year, qStartMonth - 3, 1);
          toDate = istEndOfDay(year, qStartMonth, 0);
          prevFromDate = istStartOfDay(year, qStartMonth - 6, 1);
          prevToDate = istEndOfDay(year, qStartMonth - 3, 0);
          break;
        }
        case 'This Financial Year': {
          const fyStartYear = month >= 3 ? year : year - 1;
          fromDate = istStartOfDay(fyStartYear, 3, 1);
          toDate = istEndOfDay(fyStartYear + 1, 2, 31);
          prevFromDate = istStartOfDay(fyStartYear - 1, 3, 1);
          prevToDate = istEndOfDay(fyStartYear, 2, 31);
          break;
        }
        case 'Last Financial Year': {
          const fyStartYear = month >= 3 ? year - 1 : year - 2;
          fromDate = istStartOfDay(fyStartYear, 3, 1);
          toDate = istEndOfDay(fyStartYear + 1, 2, 31);
          prevFromDate = istStartOfDay(fyStartYear - 1, 3, 1);
          prevToDate = istEndOfDay(fyStartYear, 2, 31);
          break;
        }
      }
    }

    const fourMonthStart = istStartOfDay(year, month - 3, 1);

    const [
      salesOrders,
      prevSalesOrders,
      todayOrders,
      yesterdayOrders,
      customerPayments,
      legacyExpenses,
      financeExpenses,
      expenseClaims,
      dispatches,
      todayDispatches,
      todayProductionReports,
      productionTargets,
      productsWithMinStock,
      employees,
      departments,
      salesReturns,
      replacementOrders,
      branches,
      rawMaterials,
      fourMonthOrders,
      fourMonthPayments,
      fourMonthProductionReports,
      openReceivablesOrders,
      pendingPOList,
      pendingSalaryCount,
      pendingDownloadCount,
      pendingCreditCount,
    ] = (await (runBatched<any>([
      () => prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            createdAt: { gte: fromDate, lte: toDate },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            totalAmount: true,
            subtotal: true,
            freightAmount: true,
            customerId: true,
            orderDate: true,
            createdAt: true,
            paymentTermsDays: true,
            remarks: true,
            deliveryTerms: true,
            customer: { select: { companyName: true } },
            items: {
              select: {
                productNameSnapshot: true,
                orderedQuantity: true,
                unitPrice: true,
                lineTotal: true,
                specifications: true,
                unit: true,
                product: {
                  select: {
                    name: true,
                    sku: true,
                    description: true,
                    category: true,
                    unit: true,
                    brand: true,
                    weight: true,
                  },
                },
              },
            },
            dispatches: { select: { id: true } },
          },
        })
        .catch(() => []),
      () => prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            createdAt: { gte: prevFromDate, lte: prevToDate },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          select: { status: true, totalAmount: true, subtotal: true },
        })
        .catch(() => []),
      () => prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            createdAt: { gte: todayStart, lte: todayEnd },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          select: { totalAmount: true, subtotal: true },
        })
        .catch(() => []),
      () => prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            createdAt: { gte: yesterdayStart, lte: yesterdayEnd },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          select: { totalAmount: true, subtotal: true },
        })
        .catch(() => []),
      () => prisma.customerPayment
        .findMany({
          where: {
            status: { in: ['VERIFIED'] },
            receivedAt: { gte: fromDate, lte: toDate },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          select: { amount: true, receivedAt: true },
        })
        .catch(() => []),
      () => prisma.expense
        .findMany({
          where: {
            status: { in: ['APPROVED', 'PENDING_HR', 'PENDING_SUPER_ADMIN'] },
            expenseDate: { gte: fromDate, lte: toDate },
          },
          select: { amount: true, expenseName: true, expenseDate: true, employeeId: true },
        })
        .catch(() => []),
      () => prisma.financeExpense
        .findMany({
          where: {
            expenseDate: { gte: fromDate, lte: toDate },
          },
          select: {
            amount: true,
            description: true,
            expenseDate: true,
            category: { select: { name: true } },
          },
        })
        .catch(() => []),
      () => prisma.expenseClaim
        .findMany({
          where: {
            status: { in: ['APPROVED', 'PAID', 'PENDING_FINANCE', 'PENDING_SUPERADMIN', 'PENDING_HR'] as any },
            expenseDate: { gte: fromDate, lte: toDate },
          },
          select: { amount: true, expenseName: true, expenseDate: true, employeeId: true },
        })
        .catch(() => []),
      () => prisma.dispatch
        .findMany({
          where: {
            createdAt: { gte: fromDate, lte: toDate },
            ...(branchId ? { salesOrder: { customer: { branchId } } } : {}),
          },
          select: {
            createdAt: true,
            freightAmount: true,
            deliveredQuantity: true,
            items: { select: { quantity: true } },
          },
        })
        .catch(() => []),
      () => prisma.dispatch
        .findMany({
          where: {
            createdAt: { gte: todayStart, lte: todayEnd },
            ...(branchId ? { salesOrder: { customer: { branchId } } } : {}),
          },
          select: {
            deliveredQuantity: true,
            items: { select: { quantity: true } },
          },
        })
        .catch(() => []),
      () => prisma.productionDailyReport
        .findMany({
          where: { reportDate: { gte: todayStart, lte: todayEnd } },
          select: { reportDate: true, totalSets: true, totalCovers: true },
        })
        .catch(() => []),
      () => prisma.productionTarget
        .findMany({
          where: {
            status: 'ACTIVE',
            startDate: { lte: toDate },
            endDate: { gte: fromDate },
          },
          select: { quantityTarget: true },
        })
        .catch(() => []),
      // Only fetch products that actually define a minimumStock threshold (avoids scanning 8,862 rows!)
      () => prisma.product
        .findMany({
          where: { isActive: true, minimumStock: { gt: 0 } },
          select: {
            id: true,
            name: true,
            unit: true,
            minimumStock: true,
            FinishedGoods: { select: { availableQuantity: true } },
          },
        })
        .catch(() => []),
      () => prisma.employee
        .findMany({
          where: { status: { not: 'TERMINATED' } },
          select: {
            id: true,
            baseSalary: true,
            department: { select: { name: true } },
          },
        })
        .catch(() => []),
      () => prisma.department
        .findMany({
          where: { isActive: true },
          select: { name: true },
        })
        .catch(() => []),
      () => prisma.salesReturn
        .findMany({
          where: {
            createdAt: { gte: fromDate, lte: toDate },
            ...(branchId ? { salesOrder: { customer: { branchId } } } : {}),
          },
          select: { creditNotes: true },
        })
        .catch(() => []),
      () => prisma.replacementOrder
        .findMany({
          where: {
            createdAt: { gte: fromDate, lte: toDate },
            ...(branchId
              ? { originalSalesOrder: { customer: { branchId } } }
              : {}),
          },
          select: { commercialValue: true },
        })
        .catch(() => []),
      () => prisma.branch
        .findMany({
          where: { deletedAt: null },
          select: { id: true, name: true },
        })
        .catch(() => []),
      () => prisma.rawMaterial
        .findMany({
          where: { isActive: true, minimumStock: { gt: 0 } },
          select: { name: true, unit: true, minimumStock: true },
        })
        .catch(() => []),
      () => (fromDate > fourMonthStart
        ? prisma.salesOrder
            .findMany({
              where: {
                deletedAt: null,
                createdAt: { gte: fourMonthStart, lte: now },
                ...(branchId ? { customer: { branchId } } : {}),
              },
              select: { status: true, totalAmount: true, subtotal: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve(null)),
      () => (fromDate > fourMonthStart
        ? prisma.customerPayment
            .findMany({
              where: {
                status: { in: ['VERIFIED'] },
                receivedAt: { gte: fourMonthStart, lte: now },
                ...(branchId ? { customer: { branchId } } : {}),
              },
              select: { amount: true, receivedAt: true },
            })
            .catch(() => [])
        : Promise.resolve(null)),
      () => prisma.productionDailyReport
        .findMany({
          where: { reportDate: { gte: fourMonthStart, lte: now } },
          select: { reportDate: true, totalSets: true, totalCovers: true },
        })
        .catch(() => []),
      () => prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            status: {
              in: [
                'CONFIRMED',
                'SENT_TO_PLANT',
                'SENT_TO_PLANT_HEAD',
                'PLANT_APPROVED',
                'READY_FOR_PRODUCTION',
                'IN_PRODUCTION',
                'QC_PENDING',
                'QC_PASSED',
                'QC_IN_PROGRESS',
                'READY_FOR_PICKUP',
                'DISPATCH_APPROVED',
                'READY_FOR_DISPATCH',
                'DISPATCHED',
                'IN_TRANSIT',
                'DELIVERED',
                'PARTIALLY_PAID',
              ] as any,
            },
            ...(branchId ? { customer: { branchId } } : {}),
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            totalAmount: true,
            subtotal: true,
            orderDate: true,
            createdAt: true,
            paymentTermsDays: true,
            customer: { select: { companyName: true } },
          },
        })
        .catch(() => []),
      () => prisma.purchaseOrder
        .findMany({
          where: { status: 'PENDING_SUPER_ADMIN_APPROVAL' },
          select: {
            id: true,
            poNo: true,
            publicId: true,
            totalAmount: true,
            createdAt: true,
            supplier: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        })
        .catch(() => []),
      () => prisma.payrollRecord
        .count({
          where: {
            status: { in: ['PENDING_SUPER_ADMIN_APPROVAL', 'ON_HOLD'] as any },
          },
        })
        .catch(() => 0),
      () => prisma.salesDownloadRequest
        .count({
          where: { status: 'PENDING' },
        })
        .catch(() => 0),
      () => prisma.salesOrderCreditReview
        .count({
          where: { result: 'HOLD', approvedById: null },
        })
        .catch(() => 0),
    ], 4) as any)) as any[];

    const products = productsWithMinStock;
    // Combine Legacy Expense + Employee ExpenseClaim + FinanceExpense so Total Business Expense is accurate
    const expenses = [
      ...(legacyExpenses || []),
      ...(expenseClaims || []),
      ...(financeExpenses || []).map((fe: any) => ({
        amount: fe.amount,
        expenseName: fe.category?.name || fe.description || 'Finance Expense',
        expenseDate: fe.expenseDate,
        employeeId: null,
      })),
    ];

    // 1. Financial Command Center (Sales + Finance)
    const confirmedStatuses = new Set([
      'CONFIRMED',
      'SENT_TO_PLANT',
      'SENT_TO_PLANT_HEAD',
      'PLANT_APPROVED',
      'READY_FOR_PRODUCTION',
      'IN_PRODUCTION',
      'READY_FOR_DISPATCH',
      'COMPLETED',
      'DELIVERED',
      'PAID',
    ]);
    const validSalesOrders = salesOrders.filter(
      (o: any) =>
        confirmedStatuses.has(o.status) ||
        o.status === 'CONFIRMED' ||
        o.totalAmount > 0,
    );
    const totalSales: number = validSalesOrders.reduce(
      (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
      0,
    );
    const confirmedOrders: number = validSalesOrders.length;
    const prevTotalSales: number = prevSalesOrders
      .filter((o: any) => confirmedStatuses.has(o.status) || o.totalAmount > 0)
      .reduce(
        (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
        0,
      );
    const salesGrowthPercent =
      prevTotalSales > 0
        ? Number(
            (((totalSales - prevTotalSales) / prevTotalSales) * 100).toFixed(1),
          )
        : null;

    const paymentReceived: number = customerPayments.reduce(
      (sum: number, p: any) => sum + toNumber(p.amount),
      0,
    );
    const outstanding: number = Math.max(0, totalSales - paymentReceived);
    const pendingInvoices: number = validSalesOrders.filter(
      (o: any) => o.status !== 'PAID' && o.status !== 'COMPLETED',
    ).length;
    const debtorCustomers: number = new Set(
      validSalesOrders
        .filter((o: any) => o.status !== 'PAID')
        .map((o: any) => o.customerId),
    ).size;

    const overdue: number = validSalesOrders
      .filter((o: any) => {
        if (o.status === 'PAID' || o.status === 'COMPLETED') return false;
        const days = o.paymentTermsDays || 30;
        const dueDate = new Date(
          new Date(o.orderDate || o.createdAt).getTime() +
            days * 24 * 60 * 60 * 1000,
        );
        return dueDate.getTime() < now.getTime();
      })
      .reduce(
        (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
        0,
      );

    const totalExpense: number = expenses.reduce(
      (sum: number, e: any) => sum + toNumber(e.amount),
      0,
    );
    const grossProfit: number = Math.max(0, totalSales - totalExpense);
    const estimatedNetProfit: number = totalSales - totalExpense;
    const profitMarginPercent =
      totalSales > 0
        ? Number(((estimatedNetProfit / totalSales) * 100).toFixed(1))
        : 0;

    // 2. Operational Overview
    const dailyProduction: number = todayProductionReports.reduce(
      (sum: number, r: any) => sum + (r.totalSets || r.totalCovers || 0),
      0,
    );
    const productionTarget: number =
      productionTargets.length > 0
        ? Math.round(
            productionTargets.reduce(
              (sum: number, t: any) => sum + t.quantityTarget,
              0,
            ) / 30,
          )
        : 0;
    const productionAchievement =
      productionTarget > 0
        ? Number(((dailyProduction / productionTarget) * 100).toFixed(1))
        : 0;

    const dispatchCount: number = todayDispatches.length;
    const dispatchedQuantity: number = todayDispatches.reduce(
      (sum: number, d: any) =>
        sum +
        (d.items?.reduce(
          (isum: number, it: any) => isum + toNumber(it.quantity),
          0,
        ) || toNumber(d.deliveredQuantity)),
      0,
    );
    const pendingDispatchOrders: number = validSalesOrders.filter(
      (o: any) =>
        o.status === 'CONFIRMED' ||
        o.status === 'READY_FOR_PICKUP' ||
        o.status === 'DISPATCH_APPROVED',
    ).length;

    const dailySales: number = todayOrders.reduce(
      (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
      0,
    );
    const dailySalesOrders: number = todayOrders.length;
    const yesterdaySales: number = yesterdayOrders.reduce(
      (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
      0,
    );
    const dailySalesGrowth =
      yesterdaySales > 0
        ? Number(
            (((dailySales - yesterdaySales) / yesterdaySales) * 100).toFixed(1),
          )
        : null;

    const openOrders = validSalesOrders.filter(
      (o: any) =>
        o.status !== 'COMPLETED' &&
        o.status !== 'DELIVERED' &&
        o.status !== 'CANCELLED',
    );
    const pendingOrders: number = openOrders.length;
    const urgentOrders: number = openOrders.filter(
      (o: any) =>
        String(o.remarks || '')
          .toLowerCase()
          .includes('urgent') ||
        String(o.deliveryTerms || '')
          .toLowerCase()
          .includes('urgent'),
    ).length;

    let lowStockItems = 0;
    let outOfStockItems = 0;
    const lowStockAlertList: any[] = [];
    products.forEach((p: any) => {
      const stock = p.FinishedGoods
        ? toNumber(p.FinishedGoods.availableQuantity)
        : 0;
      const minStock = toNumber(p.minimumStock);
      if (stock <= 0 && minStock > 0) {
        outOfStockItems++;
        lowStockAlertList.push({
          name: p.name,
          qty: `0 ${p.unit || 'Units'}`,
          min: `${minStock} ${p.unit || 'Units'}`,
          status: 'Stock-out',
          badge: 'badge-danger',
        });
      } else if (stock > 0 && stock < minStock) {
        lowStockItems++;
        lowStockAlertList.push({
          name: p.name,
          qty: `${stock} ${p.unit || 'Units'}`,
          min: `${minStock} ${p.unit || 'Units'}`,
          status: 'Low',
          badge: 'badge-warning',
        });
      }
    });

    rawMaterials.forEach((rm: any) => {
      const minStock = toNumber(rm.minimumStock);
      if (minStock > 0) {
        lowStockAlertList.push({
          name: `${rm.name} (Raw Material)`,
          qty: `0 ${rm.unit || 'Kg'}`,
          min: `${minStock} ${rm.unit || 'Kg'}`,
          status: 'Stock-out',
          badge: 'badge-danger',
        });
        outOfStockItems++;
      }
    });

    // 3. Where Did We Spend Money?
    const totalTransportCost: number = dispatches.reduce(
      (sum: number, d: any) => sum + toNumber(d.freightAmount),
      0,
    );
    const periodDispatchCount: number = dispatches.length;
    const periodDispatchedQty: number = dispatches.reduce(
      (sum: number, d: any) =>
        sum +
        (d.items?.reduce(
          (isum: number, it: any) => isum + toNumber(it.quantity),
          0,
        ) || toNumber(d.deliveredQuantity)),
      0,
    );
    const averageCostPerDispatch =
      periodDispatchCount > 0
        ? Math.round(totalTransportCost / periodDispatchCount)
        : 0;
    const costPerDeliveredUnit =
      periodDispatchedQty > 0
        ? Math.round(totalTransportCost / periodDispatchedQty)
        : 0;

    const grossPayroll: number = employees.reduce(
      (sum: number, e: any) => sum + toNumber(e.baseSalary),
      0,
    );
    const payrollTotal: number = grossPayroll;

    const returnedValue: number = salesReturns.reduce(
      (sum: number, r: any) =>
        sum +
        (r.creditNotes?.reduce(
          (csum: number, cn: any) => csum + toNumber(cn.amount),
          0,
        ) || 0),
      0,
    );
    const replacementCost: number = replacementOrders.reduce(
      (sum: number, ro: any) => sum + toNumber(ro.commercialValue),
      0,
    );
    const salesReturnsTotal: number = returnedValue + replacementCost;

    // 4. Expense Breakdown (Real Expense Management Categories)
    const expenseGroupMap = new Map<string, number>();
    expenses.forEach((e: any) => {
      const catName = e.expenseName || 'General Operations';
      expenseGroupMap.set(
        catName,
        (expenseGroupMap.get(catName) || 0) + toNumber(e.amount),
      );
    });
    const expColors = [
      '#3b82f6',
      '#10b981',
      '#8b5cf6',
      '#f59e0b',
      '#ef4444',
      '#ea580c',
      '#ec4899',
      '#5E6B82',
    ];
    const expenseBreakdown = Array.from(expenseGroupMap.entries()).map(
      ([category, amount], idx) => ({
        category,
        name: category,
        amount,
        value: Number((amount / 100000).toFixed(2)),
        percentage:
          totalExpense > 0
            ? Number(((amount / totalExpense) * 100).toFixed(1))
            : 0,
        percent:
          totalExpense > 0
            ? Number(((amount / totalExpense) * 100).toFixed(1))
            : 0,
        color: expColors[idx % expColors.length],
      }),
    );

    // 5. Department-Wise Cost Analysis (COST ONLY, no revenue, no units)
    const empDeptMap = new Map<string, string>();
    employees.forEach((e: any) => {
      if (e.department?.name) empDeptMap.set(e.id, e.department.name);
    });

    const deptCostMap = new Map<string, number>();
    departments.forEach((d: any) => deptCostMap.set(d.name, 0));

    expenses.forEach((e: any) => {
      const dName = empDeptMap.get(e.employeeId) || 'General Operations';
      deptCostMap.set(
        dName,
        (deptCostMap.get(dName) || 0) + toNumber(e.amount),
      );
    });

    const deptColors = [
      '#3b82f6',
      '#10b981',
      '#ef4444',
      '#f59e0b',
      '#8b5cf6',
      '#06b6d4',
      '#6366f1',
    ];
    const departmentCosts = Array.from(deptCostMap.entries()).map(
      ([name, cost], idx) => ({
        name,
        cost:
          cost >= 100000
            ? `₹${(cost / 100000).toFixed(2)} L`
            : `₹${cost.toLocaleString('en-IN')}`,
        costVal: cost,
        accent: deptColors[idx % deptColors.length],
      }),
    );

    // 6. Order-Wise Profitability Control (Real Orders Only, NO Rework tab)
    const orderProfitability = validSalesOrders.map((o: any, idx: number) => {
      const sales = toNumber(o.totalAmount || o.subtotal);
      const directCost = toNumber(o.freightAmount);
      const orderGrossProfit = sales - directCost;
      const margin =
        sales > 0 ? Number(((orderGrossProfit / sales) * 100).toFixed(1)) : 0;
      let category = 'Normal';
      if (margin >= 35) category = 'Most Profitable';
      else if (orderGrossProfit < 0 || margin < 0) category = 'Loss-Making';
      else if (directCost > 10000) category = 'High Transport';

      return {
        id: o.orderNumber || `SO-${idx + 1}`,
        cust: o.customer?.companyName || 'Unknown Customer',
        prod:
          o.items?.[0]?.productNameSnapshot ||
          o.items?.[0]?.product?.name ||
          'Standard Product',
        qty:
          o.items?.reduce(
            (s: number, it: any) => s + toNumber(it.orderedQuantity),
            0,
          ) || 0,
        sales,
        directCost,
        grossProfit: orderGrossProfit,
        margin,
        category,
      };
    });

    // 7. Top Customers (Real Orders Only)
    const custMap = new Map<
      string,
      {
        customerId: string;
        name: string;
        salesValue: number;
        orderCount: number;
      }
    >();
    validSalesOrders.forEach((o: any) => {
      const cId = o.customerId;
      const cName = o.customer?.companyName || 'Unknown Customer';
      const amt = toNumber(o.totalAmount || o.subtotal);
      const existing = custMap.get(cId) || {
        customerId: cId,
        name: cName,
        salesValue: 0,
        orderCount: 0,
      };
      existing.salesValue += amt;
      existing.orderCount += 1;
      custMap.set(cId, existing);
    });

    const topCustomers = Array.from(custMap.values())
      .sort((a, b) => b.salesValue - a.salesValue)
      .slice(0, 5)
      .map((c) => ({
        customerId: c.customerId,
        customerName: c.name,
        name: c.name,
        salesValue: c.salesValue,
        revenue:
          c.salesValue >= 100000
            ? `₹${(c.salesValue / 100000).toFixed(2)} L`
            : `₹${c.salesValue.toLocaleString('en-IN')}`,
        orderCount: c.orderCount,
        orders: c.orderCount,
        yoyGrowthPercent: null,
      }));

    // 8. Recent Orders (Real Orders Only)
    const recentOrders = validSalesOrders
      .slice(0, 15)
      .map((o: any, idx: number) => {
        let stage = 'Production';
        const s = String(o.status || '').toUpperCase();
        if (s === 'DELIVERED' || s === 'COMPLETED' || s === 'CLOSED')
          stage = 'Delivered';
        else if (s === 'DISPATCHED' || s === 'IN_TRANSIT') stage = 'Dispatch';
        else if (
          s === 'QC_PENDING' ||
          s === 'QC_PASSED' ||
          s === 'QC_IN_PROGRESS'
        )
          stage = 'QC';
        else if (o.dispatches && o.dispatches.length > 0) stage = 'Dispatch';

        const val = toNumber(o.totalAmount || o.subtotal);
        const firstItem = o.items?.[0];
        const unit = firstItem?.unit || firstItem?.product?.unit || 'Units';
        return {
          id: o.orderNumber || `SO-${idx + 1}`,
          cust: o.customer?.companyName || 'Client',
          prod:
            firstItem?.productNameSnapshot ||
            firstItem?.product?.name ||
            'Standard Item',
          qty: `${toNumber(firstItem?.orderedQuantity || 0)} ${unit}`,
          stage,
          amount:
            val >= 100000
              ? `₹${(val / 100000).toFixed(2)} L`
              : `₹${val.toLocaleString('en-IN')}`,
          priority: String(o.remarks || '')
            .toLowerCase()
            .includes('urgent')
            ? 'Urgent'
            : 'Normal',
          orderDate: o.orderDate || o.createdAt,
          paymentTermsDays: o.paymentTermsDays || 30,
          deliveryTerms: o.deliveryTerms || 'Standard Terms',
          items: (o.items || []).map((it: any) => ({
            name: it.productNameSnapshot || it.product?.name || 'Product',
            quantity: toNumber(it.orderedQuantity),
            unit: it.unit || it.product?.unit || 'Units',
            unitPrice: toNumber(it.unitPrice),
            lineTotal: toNumber(it.lineTotal),
            category: it.product?.category || 'Standard',
            brand: it.product?.brand || 'Himalaya',
            specifications: it.specifications || null,
            description: it.product?.description || '',
            weight: it.product?.weight ? `${it.product.weight} kg` : null,
          })),
        };
      });

    // 9. Monthly Performance (Real 4-month P&L aggregation)
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const currentMonthIdx = now.getMonth();
    const past4Months = [3, 2, 1, 0].map((offset) => {
      const d = new Date(now.getFullYear(), currentMonthIdx - offset, 1);
      return {
        month: monthNames[d.getMonth()],
        startDate: new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0),
        endDate: new Date(
          d.getFullYear(),
          d.getMonth() + 1,
          0,
          23,
          59,
          59,
          999,
        ),
      };
    });

    const chartSalesPool = Array.isArray(fourMonthOrders)
      ? fourMonthOrders.filter(
          (o: any) =>
            confirmedStatuses.has(o.status) ||
            o.status === 'CONFIRMED' ||
            toNumber(o.totalAmount) > 0,
        )
      : validSalesOrders;
    const chartPaymentsPool = Array.isArray(fourMonthPayments)
      ? fourMonthPayments
      : customerPayments;

    const monthlyPerformance = past4Months.map((m) => {
      const mSales = chartSalesPool
        .filter(
          (o: any) =>
            new Date(o.createdAt) >= m.startDate &&
            new Date(o.createdAt) <= m.endDate,
        )
        .reduce(
          (sum: number, o: any) => sum + toNumber(o.totalAmount || o.subtotal),
          0,
        );
      const mPayments = chartPaymentsPool
        .filter(
          (p: any) =>
            new Date(p.receivedAt) >= m.startDate &&
            new Date(p.receivedAt) <= m.endDate,
        )
        .reduce((sum: number, p: any) => sum + toNumber(p.amount), 0);
      const mExpenses = expenses
        .filter(
          (e: any) =>
            new Date(e.expenseDate) >= m.startDate &&
            new Date(e.expenseDate) <= m.endDate,
        )
        .reduce((sum: number, e: any) => sum + toNumber(e.amount), 0);
      const mGross = Math.max(0, mSales - mExpenses);
      const mNet = mSales - mExpenses;

      return {
        month: m.month,
        revenue: Number((mSales / 100000).toFixed(2)),
        collected: Number((mPayments / 100000).toFixed(2)),
        expense: Number((mExpenses / 100000).toFixed(2)),
        grossProfit: Number((mGross / 100000).toFixed(2)),
        estimatedProfit: Number((mNet / 100000).toFixed(2)),
      };
    });

    // 10. Executive Alerts (Real Triggers & Queues Only)
    const executiveAlerts: any[] = [];
    if (pendingPOList && pendingPOList.length > 0) {
      executiveAlerts.push({
        id: 'po-approvals',
        type: 'warning',
        icon: 'FileCheck',
        title: 'Purchase Orders Awaiting Approval',
        message: `${pendingPOList.length} Purchase Order(s) pending your Super Admin authorization.`,
        time: 'Action Required',
        link: '/procurement/super-admin',
      });
    }
    if (pendingSalaryCount > 0) {
      executiveAlerts.push({
        id: 'salary-approvals',
        type: 'warning',
        icon: 'DollarSign',
        title: 'Payroll Approval Required',
        message: `${pendingSalaryCount} salary disbursements pending final Super Admin sign-off.`,
        time: 'Action Required',
        link: '/super-admin/salary-approvals',
      });
    }
    if (pendingDownloadCount > 0) {
      executiveAlerts.push({
        id: 'download-approvals',
        type: 'info',
        icon: 'Download',
        title: 'Data Export Requests',
        message: `${pendingDownloadCount} export download request(s) awaiting your review.`,
        time: 'Pending Review',
        link: '/super-admin/download-approvals',
      });
    }
    if (overdue > 0) {
      executiveAlerts.push({
        id: 1,
        type: 'danger',
        icon: 'FileText',
        title: 'Overdue Customer Payment',
        message: `₹${(overdue / 100000).toFixed(2)} L customer payments are overdue across pending invoices.`,
        time: 'Real-time',
      });
    }
    if (outOfStockItems > 0) {
      executiveAlerts.push({
        id: 2,
        type: 'danger',
        icon: 'AlertTriangle',
        title: 'Low Stock Alert',
        message: `${outOfStockItems} items are at zero / critical reorder thresholds.`,
        time: 'Real-time',
      });
    }
    if (urgentOrders > 0) {
      executiveAlerts.push({
        id: 3,
        type: 'warning',
        icon: 'ShoppingBag',
        title: 'Urgent Sales Orders Pending',
        message: `${urgentOrders} customer orders marked as Urgent require immediate production / dispatch attention.`,
        time: 'Real-time',
      });
    }

    // 11. Top Products (Real Order Items)
    const productSalesMap = new Map<string, number>();
    validSalesOrders.forEach((o: any) => {
      o.items?.forEach((item: any) => {
        const pName =
          item.productNameSnapshot || item.product?.name || 'Standard Product';
        const pTotal = toNumber(
          item.lineTotal ||
            toNumber(item.orderedQuantity) * toNumber(item.unitPrice),
        );
        productSalesMap.set(pName, (productSalesMap.get(pName) || 0) + pTotal);
      });
    });

    const topProductsData = Array.from(productSalesMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, val], idx) => {
        const percent =
          totalSales > 0 ? Math.round((val / totalSales) * 100) : 0;
        return {
          name,
          value: Number((val / 100000).toFixed(2)),
          percent,
          color: expColors[idx % expColors.length],
        };
      });

    // 12. Receivables Aging (100% Dynamic calculation across active debtors)
    let b0to30 = { val: 0, count: 0 };
    let b31to60 = { val: 0, count: 0 };
    let b61to90 = { val: 0, count: 0 };
    let b90plus = { val: 0, count: 0 };

    const agingPool =
      openReceivablesOrders && openReceivablesOrders.length > 0
        ? openReceivablesOrders
        : validSalesOrders.filter(
            (o: any) => o.status !== 'PAID' && o.status !== 'COMPLETED',
          );

    agingPool.forEach((o: any) => {
      if (
        o.status === 'PAID' ||
        o.status === 'COMPLETED' ||
        o.status === 'CLOSED' ||
        o.status === 'CANCELLED'
      )
        return;
      const amt = toNumber(o.totalAmount || o.subtotal);
      if (amt <= 0) return;
      const dt = new Date(o.orderDate || o.createdAt);
      const diffDays = Math.max(
        0,
        Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24)),
      );
      if (diffDays <= 30) {
        b0to30.val += amt;
        b0to30.count += 1;
      } else if (diffDays <= 60) {
        b31to60.val += amt;
        b31to60.count += 1;
      } else if (diffDays <= 90) {
        b61to90.val += amt;
        b61to90.count += 1;
      } else {
        b90plus.val += amt;
        b90plus.count += 1;
      }
    });

    const ageingData = [
      {
        name: '0 - 30 Days',
        value: Number((b0to30.val / 100000).toFixed(2)),
        amount: b0to30.val,
        count: b0to30.count,
        color: '#10B981',
      },
      {
        name: '31 - 60 Days',
        value: Number((b31to60.val / 100000).toFixed(2)),
        amount: b31to60.val,
        count: b31to60.count,
        color: '#3B82F6',
      },
      {
        name: '61 - 90 Days',
        value: Number((b61to90.val / 100000).toFixed(2)),
        amount: b61to90.val,
        count: b61to90.count,
        color: '#F59E0B',
      },
      {
        name: '90+ Days Critical',
        value: Number((b90plus.val / 100000).toFixed(2)),
        amount: b90plus.val,
        count: b90plus.count,
        color: '#EF4444',
      },
    ];

    // Canonical Section 16 Response Payload + Backwards Compatible Flat KPIs
    return {
      period: {
        period,
        startDate: fromDate.toISOString().slice(0, 10),
        endDate: toDate.toISOString().slice(0, 10),
      },

      financial: {
        totalSales,
        confirmedOrders,
        salesGrowthPercent,
        paymentReceived,
        outstanding,
        pendingInvoices,
        debtorCustomers,
        overdue,
        totalExpense,
      },

      operational: {
        dailyProduction,
        productionTarget,
        productionAchievement,
        dispatchCount,
        dispatchedQuantity,
        pendingDispatchOrders,
        dailySales,
        dailySalesOrders,
        dailySalesGrowth,
        pendingOrders,
        urgentOrders,
        pendingPayments: outstanding,
        activeDebtors: debtorCustomers,
        overduePayments: overdue,
        lowStockItems,
        outOfStockItems,
      },

      expenditure: {
        trackedExpenses: totalExpense,
        dispatch: {
          totalTransportCost,
          dispatchCount: periodDispatchCount,
          averageCostPerDispatch,
          costPerDeliveredUnit,
        },
        payroll: {
          total: payrollTotal,
          grossPayroll,
          overtime: 0,
          bonus: 0,
        },
        salesReturns: {
          total: salesReturnsTotal,
          returnedValue,
          replacementCost,
          logisticsCost: 0,
        },
      },

      kpis: {
        totalSalesVal: totalSales,
        totalOrdersCount: confirmedOrders,
        salesGrowthPercent,
        revenueCollected: paymentReceived,
        outstandingReceivables: outstanding,
        overdueAmount: overdue,
        pendingInvoicesCount: pendingInvoices,
        activeCustomersCount: debtorCustomers,
        totalBusinessExpense: totalExpense,
        grossProfit,
        estimatedNetProfit,
        profitMarginPercent,
        dailyProductionTarget: productionTarget,
        dailyProductionVal: dailyProduction,
        dailyProductionProgress: productionAchievement,
        dailyDispatchCount: dispatchCount,
        dailyUnitsDispatched: dispatchedQuantity,
        dailyDispatchPending: pendingDispatchOrders,
        dailySalesVal: dailySales,
        dailySalesOrders,
        pendingOrdersCount: pendingOrders,
        urgentOrdersCount: urgentOrders,
        lowStockCount: lowStockItems + outOfStockItems,
        criticalStockCount: outOfStockItems,
        dispatchCost: totalTransportCost,
        totalDispatchesCount: periodDispatchCount,
        salaryCost: payrollTotal,
        grossPayroll,
        overtimeBonus: 0,
        salesReturnCost: salesReturnsTotal,
        returnedValue,
        replacementLogisticsCost: 0,
      },

      expenseBreakdown,
      departmentCosts,
      orderProfitability,
      lowStockAlertList,
      productionData: [
        { name: 'Target', value: productionTarget, fill: '#D6E2F0' },
        { name: 'Produced', value: dailyProduction, fill: '#10b981' },
      ],
      salesDispatchTrendData: (() => {
        const trendList: any[] = [];
        const trendDays = 14;
        const monthNamesShort = [
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'May',
          'Jun',
          'Jul',
          'Aug',
          'Sep',
          'Oct',
          'Nov',
          'Dec',
        ];
        const trendEndDate = toDate < now ? toDate : now;

        for (let i = trendDays - 1; i >= 0; i--) {
          const d = new Date(trendEndDate);
          d.setDate(trendEndDate.getDate() - i);
          d.setHours(0, 0, 0, 0);
          const nextDay = new Date(d);
          nextDay.setDate(d.getDate() + 1);

          const dayOrders = salesOrders.filter((o: any) => {
            const oDate = new Date(o.createdAt);
            return oDate >= d && oDate < nextDay;
          });
          const daySalesVal = dayOrders.reduce(
            (sum: number, o: any) =>
              sum + toNumber(o.totalAmount || o.subtotal),
            0,
          );

          const dayDispatches = dispatches.filter((dp: any) => {
            const dpDate = new Date(dp.createdAt);
            return dpDate >= d && dpDate < nextDay;
          });
          const dayDispatchQty = dayDispatches.reduce(
            (sum: number, dp: any) => {
              return (
                sum +
                (dp.items?.reduce(
                  (isum: number, it: any) => isum + toNumber(it.quantity),
                  0,
                ) || toNumber(dp.deliveredQuantity || 0))
              );
            },
            0,
          );

          const label = `${d.getDate()} ${monthNamesShort[d.getMonth()]}`;
          trendList.push({
            name: label,
            sales: Number((daySalesVal / 100000).toFixed(2)),
            dispatch: dayDispatchQty,
            orders: dayOrders.length,
          });
        }
        return trendList;
      })(),
      monthlyPerformance: monthlyPerformance,
      monthlyRevenueData: monthlyPerformance.map((m) => ({
        name: m.month,
        revenue: m.revenue,
        collection: m.collected,
        outstanding: Math.max(0, Number((m.revenue - m.collected).toFixed(2))),
      })),
      monthlyProductionData: past4Months.map((m) => {
        const mReports = (fourMonthProductionReports || []).filter(
          (r: any) =>
            new Date(r.reportDate) >= m.startDate &&
            new Date(r.reportDate) <= m.endDate,
        );
        const mProduced = mReports.reduce(
          (sum: number, r: any) => sum + (r.totalSets || r.totalCovers || 0),
          0,
        );
        return {
          name: m.month,
          target: productionTarget,
          produced: mProduced,
          rejected: 0,
        };
      }),
      pendingApprovals: {
        totalCount:
          (pendingPOList?.length || 0) +
          (pendingSalaryCount || 0) +
          (pendingDownloadCount || 0) +
          (pendingCreditCount || 0),
        purchaseOrders: {
          count: pendingPOList?.length || 0,
          items: (pendingPOList || []).map((po: any) => ({
            id: po.id,
            poNo: po.poNo || po.publicId || 'PO-REQ',
            amount: toNumber(po.totalAmount),
            supplier: po.supplier?.name || 'Vendor',
            createdAt: po.createdAt,
          })),
        },
        salaryBatches: {
          count: pendingSalaryCount || 0,
        },
        downloadRequests: {
          count: pendingDownloadCount || 0,
        },
        creditOverrides: {
          count: pendingCreditCount || 0,
        },
      },
      topProductsData,
      ageingData,
      topCustomers,
      recentOrders,
      executiveAlerts,
      branches,
    };
}
