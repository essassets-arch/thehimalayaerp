import { BadRequestException } from '@nestjs/common';
import { materialMovement } from '../inventory/raw-material-read-model';
import {
  getDashboardDispatchRollup,
  getDashboardExpenseRollup,
  getDashboardFinance,
  getDashboardFinishedStock,
  getDashboardProductionRollup,
  getDashboardOrderRollup,
  getDashboardRawMovements,
} from './super-admin-dashboard-rollups';
import { PrismaService } from '../../database/prisma.service';
import {
  getIstDateString,
  getIstDayBoundsUtc,
} from '../location/location-time.util';

export type RunBatchedFn = <T>(
  tasks: Array<() => Promise<T>>,
  concurrency?: number,
) => Promise<T[]>;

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

  const requestedFrom = query.from ?? query.startDate;
  const requestedTo = query.to ?? query.endDate;
  if (requestedFrom !== undefined || requestedTo !== undefined) {
    const isCalendarDate = (value: unknown): value is string => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
      const date = new Date(`${value}T00:00:00Z`);
      return (
        Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
      );
    };
    if (
      !isCalendarDate(requestedFrom) ||
      !isCalendarDate(requestedTo) ||
      requestedFrom > requestedTo
    ) {
      throw new BadRequestException(
        'Provide an ordered dashboard date range in YYYY-MM-DD format.',
      );
    }
    fromDate = getIstDayBoundsUtc(requestedFrom).start;
    toDate = getIstDayBoundsUtc(requestedTo).end;
    const duration = toDate.getTime() - fromDate.getTime();
    prevToDate = new Date(fromDate.getTime() - 1);
    prevFromDate = new Date(prevToDate.getTime() - duration);
  } else {
    switch (period) {
      case 'All Time': {
        fromDate = istStartOfDay(2020, 0, 1);
        toDate = todayEnd;
        prevToDate = new Date(fromDate.getTime() - 1);
        prevFromDate = new Date(
          prevToDate.getTime() - (toDate.getTime() - fromDate.getTime()),
        );
        break;
      }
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
        const twoDaysAgo = new Date(
          yesterdayStart.getTime() - 12 * 60 * 60 * 1000,
        );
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

  const selected = { from: fromDate, to: toDate };
  const asOf = toDate < now ? toDate : now;
  const trendEndDate = asOf;
  const trendDays = 14;
  const trendEndStart = getIstDayBoundsUtc(
    getIstDateString(trendEndDate),
  ).start;
  const days = Array.from(
    { length: trendDays },
    (_, index) =>
      new Date(trendEndStart.getTime() - (trendDays - index - 1) * 86400000),
  );
  const trendRange = { from: days[0], to: trendEndDate };
  const todayRange = { from: yesterdayStart, to: now };
  const chart = { from: istStartOfDay(year, month - 3, 1), to: now };
  const rawWhere = { isActive: true, minimumStock: { gt: 0 } };
  const previous = { from: prevFromDate, to: prevToDate };
  const dateKey = new Date(`${istTodayStr}T00:00:00Z`);

  const [
    finance,
    orderData,
    dispatchDays,
    expenseRows,
    productionRows,
    productionTargets,
    products,
    employees,
    departments,
    replacementOrders,
    branches,
    rawMaterials,
    rawMovements,
    pendingPOList,
    pendingPOCount,
    pendingSalaryCount,
    pendingDownloadCount,
    pendingCreditCount,
  ] = await runBatched<any>(
    [
      () =>
        getDashboardFinance(
          prisma,
          selected,
          previous,
          todayRange,
          trendRange,
          chart,
          asOf,
          branchId,
        ),
      async () => {
        const summary = await getDashboardOrderRollup(
          prisma,
          selected,
          branchId,
        );
        const orderNumbers = (summary.profitability.All ?? []).map(
          (order) => order.id,
        );
        const recent =
          orderNumbers.length === 0
            ? []
            : await prisma.salesOrder.findMany({
                where: { orderNumber: { in: orderNumbers } },
                orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
                take: 15,
                select: {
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
                  _count: { select: { items: true } },
                  items: {
                    take: 25,
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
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
                          description: true,
                          category: true,
                          unit: true,
                          brand: true,
                          weight: true,
                        },
                      },
                    },
                  },
                  dispatches: { take: 1, select: { id: true } },
                },
              });
        return { summary, recent };
      },
      () =>
        getDashboardDispatchRollup(
          prisma,
          selected,
          todayRange,
          trendRange,
          branchId,
        ),
      () => getDashboardExpenseRollup(prisma, selected, chart),
      () => getDashboardProductionRollup(prisma, chart),
      () =>
        prisma.productionTarget.findMany({
          where: {
            status: 'ACTIVE',
            startDate: { lte: dateKey },
            endDate: { gte: dateKey },
          },
          select: { quantityTarget: true, startDate: true, endDate: true },
        }),
      () => getDashboardFinishedStock(prisma),
      () =>
        prisma.employee.findMany({
          where: { status: { not: 'TERMINATED' } },
          select: {
            id: true,
            baseSalary: true,
            department: { select: { name: true } },
          },
        }),
      () =>
        prisma.department.findMany({
          where: { isActive: true },
          select: { name: true },
        }),
      () =>
        prisma.replacementOrder.aggregate({
          where: {
            createdAt: { gte: fromDate, lte: toDate },
            ...(branchId
              ? { originalSalesOrder: { customer: { branchId } } }
              : {}),
          },
          _sum: { commercialValue: true },
        }),
      () =>
        prisma.branch.findMany({
          where: { deletedAt: null },
          select: { id: true, name: true },
        }),
      () =>
        prisma.rawMaterial.findMany({
          where: rawWhere,
          select: { id: true, name: true, unit: true, minimumStock: true },
        }),
      () => getDashboardRawMovements(prisma),
      () =>
        prisma.purchaseOrder.findMany({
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
        }),
      () =>
        prisma.purchaseOrder.count({
          where: { status: 'PENDING_SUPER_ADMIN_APPROVAL' },
        }),
      () =>
        prisma.payrollRecord.count({
          where: {
            status: { in: ['PENDING_SUPER_ADMIN_APPROVAL', 'ON_HOLD'] },
          },
        }),
      () => prisma.salesDownloadRequest.count({ where: { status: 'PENDING' } }),
      () =>
        prisma.salesOrderCreditReview.count({
          where: { result: 'HOLD', approvedById: null },
        }),
    ],
    4,
  );

  const { summary: orders, recent: salesOrders } = orderData;
  const expenses = (
    expenseRows as Awaited<ReturnType<typeof getDashboardExpenseRollup>>
  ).filter((expense) => expense.inPeriod);
  const totalSales = toNumber(finance.totalSales);
  const confirmedOrders = toNumber(finance.invoicedOrders);
  const prevTotalSales = toNumber(finance.previousSales);
  const salesGrowthPercent =
    prevTotalSales > 0
      ? Number(
          (((totalSales - prevTotalSales) / prevTotalSales) * 100).toFixed(1),
        )
      : null;
  const paymentReceived = toNumber(finance.paymentReceived);
  const outstanding = toNumber(finance.outstanding);
  const pendingInvoices = toNumber(finance.pendingInvoices);
  const debtorCustomers = toNumber(finance.debtorCustomers);
  const overdue = toNumber(finance.overdue);
  const totalExpense = expenses.reduce(
    (sum, expense) => sum + toNumber(expense.amount),
    0,
  );
  const grossProfit: number = totalSales - totalExpense;
  const estimatedNetProfit: number = totalSales - totalExpense;
  const profitMarginPercent =
    totalSales > 0
      ? Number(((estimatedNetProfit / totalSales) * 100).toFixed(1))
      : 0;

  // Group daily counts independently of the selected filter, matching the Today labels.
  const dailyProduction = toNumber(
    productionRows.find((report: any) => report.date === istTodayStr)?.quantity,
  );
  const productionTarget = Math.round(
    productionTargets.reduce((sum: number, target: any) => {
      const days =
        Math.round(
          (target.endDate.getTime() - target.startDate.getTime()) / 86400000,
        ) + 1;
      return sum + target.quantityTarget / Math.max(days, 1);
    }, 0),
  );
  const productionAchievement =
    productionTarget > 0
      ? Number(((dailyProduction / productionTarget) * 100).toFixed(1))
      : 0;

  const todayDispatch = (
    dispatchDays as Awaited<ReturnType<typeof getDashboardDispatchRollup>>
  ).find(({ date }) => date === istTodayStr);
  const dispatchCount = toNumber(todayDispatch?.count);
  const dispatchedQuantity = toNumber(todayDispatch?.quantity);
  const pendingDispatchOrders = toNumber(orders.awaitingDispatch);

  const invoiceDays = new Map<string, { total: number; count: number }>(
    finance.dailySales.map(
      (day: { date: string; total: number; count: number }) => [day.date, day],
    ),
  );
  const todayInvoices = invoiceDays.get(istTodayStr);
  const dailySales = todayInvoices?.total ?? 0;
  const dailySalesOrders = todayInvoices?.count ?? 0;
  const yesterdaySales =
    invoiceDays.get(getIstDateString(yesterdayStart))?.total ?? 0;
  const dailySalesGrowth =
    yesterdaySales > 0
      ? Number(
          (((dailySales - yesterdaySales) / yesterdaySales) * 100).toFixed(1),
        )
      : null;
  const pendingOrders = toNumber(orders.pending);
  const urgentOrders = toNumber(orders.urgent);

  let lowStockItems = 0;
  let outOfStockItems = 0;
  const lowStockAlertList: any[] = [];
  products.forEach((p: any) => {
    const stock = toNumber(p.stock);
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

  const rawStock = new Map<string, number>();
  for (const movement of rawMovements) {
    const key = movement.rawMaterialId;
    const delta = materialMovement(
      movement.type,
      toNumber(movement.quantity),
    ).delta;
    rawStock.set(key, (rawStock.get(key) ?? 0) + Math.round(delta * 100));
  }
  for (const material of rawMaterials) {
    const stock = (rawStock.get(material.id) ?? 0) / 100;
    const minimumStock = toNumber(material.minimumStock);
    if (stock >= minimumStock) continue;
    if (stock <= 0) outOfStockItems++;
    else lowStockItems++;
    lowStockAlertList.push({
      name: `${material.name} (Raw Material)`,
      qty: `${stock} ${material.unit}`,
      min: `${minimumStock} ${material.unit}`,
      status: stock <= 0 ? 'Stock-out' : 'Low',
      badge: stock <= 0 ? 'badge-danger' : 'badge-warning',
    });
  }

  const selectedStartDay = getIstDateString(fromDate);
  const selectedEndDay = getIstDateString(toDate);
  const dispatchByDay = new Map<string, { count: bigint; quantity: unknown }>(
    dispatchDays.map(
      (day: { date: string; count: bigint; quantity: unknown }) => [
        day.date,
        day,
      ],
    ),
  );
  const periodDispatches = (
    dispatchDays as Awaited<ReturnType<typeof getDashboardDispatchRollup>>
  ).filter(({ date }) => date >= selectedStartDay && date <= selectedEndDay);
  const totalTransportCost = periodDispatches.reduce(
    (sum, day) => sum + toNumber(day.freight),
    0,
  );
  const periodDispatchCount = periodDispatches.reduce(
    (sum, day) => sum + toNumber(day.count),
    0,
  );
  const periodDispatchedQty = periodDispatches.reduce(
    (sum, day) => sum + toNumber(day.quantity),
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

  // Legacy CreditNote rows do not store a monetary amount.
  const returnedValue = 0;
  const replacementCost = toNumber(replacementOrders._sum.commercialValue);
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
  const rankedExpenses = [...expenseGroupMap.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const topExpenses = rankedExpenses.slice(0, 10);
  if (rankedExpenses.length > topExpenses.length) {
    topExpenses.push([
      'Other expenses',
      rankedExpenses.slice(10).reduce((sum, [, amount]) => sum + amount, 0),
    ]);
  }
  const expenseBreakdown = topExpenses.map(([category, amount], idx) => ({
    category,
    name: category,
    amount,
    value: Number((amount / 100000).toFixed(2)),
    percentage:
      totalExpense > 0 ? Number(((amount / totalExpense) * 100).toFixed(1)) : 0,
    percent:
      totalExpense > 0 ? Number(((amount / totalExpense) * 100).toFixed(1)) : 0,
    color: expColors[idx % expColors.length],
  }));

  // 5. Department-Wise Cost Analysis (COST ONLY, no revenue, no units)
  const empDeptMap = new Map<string, string>();
  employees.forEach((e: any) => {
    if (e.department?.name) empDeptMap.set(e.id, e.department.name);
  });

  const deptCostMap = new Map<string, number>();
  departments.forEach((d: any) => deptCostMap.set(d.name, 0));

  expenses.forEach((e: any) => {
    const dName = empDeptMap.get(e.employeeId) || 'General Operations';
    deptCostMap.set(dName, (deptCostMap.get(dName) || 0) + toNumber(e.amount));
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

  const orderProfitabilityByFilter = Object.fromEntries(
    Object.entries(
      orders.profitability as Awaited<
        ReturnType<typeof getDashboardOrderRollup>
      >['profitability'],
    ).map(([filter, rows]) => [
      filter,
      rows.map((order) => {
        const grossProfit = order.sales - order.directCost;
        const margin =
          order.sales > 0
            ? Number(((grossProfit / order.sales) * 100).toFixed(1))
            : 0;
        const category =
          margin >= 35
            ? 'Most Profitable'
            : grossProfit < 0
              ? 'Loss-Making'
              : order.directCost > 10000
                ? 'High Transport'
                : 'Normal';
        return { ...order, grossProfit, margin, category };
      }),
    ]),
  );
  const orderProfitability = orderProfitabilityByFilter.All ?? [];

  const topCustomers = (
    orders.customers as Awaited<
      ReturnType<typeof getDashboardOrderRollup>
    >['customers']
  ).map((customer) => ({
    ...customer,
    customerName: customer.name,
    revenue:
      customer.salesValue >= 100000
        ? `₹${(customer.salesValue / 100000).toFixed(2)} L`
        : `₹${customer.salesValue.toLocaleString('en-IN')}`,
    orders: customer.orderCount,
    yoyGrowthPercent: null,
  }));

  // 8. Recent Orders (Real Orders Only)
  const recentOrders = salesOrders.map((o: any, idx: number) => {
    let stage = 'Production';
    const s = String(o.status || '').toUpperCase();
    if (s === 'DELIVERED' || s === 'COMPLETED' || s === 'CLOSED')
      stage = 'Delivered';
    else if (s === 'DISPATCHED' || s === 'IN_TRANSIT') stage = 'Dispatch';
    else if (s === 'QC_PENDING' || s === 'QC_PASSED' || s === 'QC_IN_PROGRESS')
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
      totalItemCount: o._count.items,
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

  const past4Months = [3, 2, 1, 0].map((offset) => {
    const start = istStartOfDay(year, month - offset, 1);
    return {
      key: getIstDateString(start).slice(0, 7),
      month: start.toLocaleDateString('en-GB', {
        month: 'short',
        timeZone: 'Asia/Kolkata',
      }),
    };
  });
  const monthlyExpenses = new Map<string, number>();
  for (const expense of expenseRows) {
    monthlyExpenses.set(
      expense.month,
      (monthlyExpenses.get(expense.month) ?? 0) + toNumber(expense.amount),
    );
  }
  const monthlySales = new Map<string, number>(
    finance.monthlySales.map((row: any) => [row.month, row.total]),
  );
  const monthlyPayments = new Map<string, number>(
    finance.monthlyPayments.map((row: any) => [row.month, row.total]),
  );
  const monthlyBalances = new Map<string, number>(
    finance.monthlyBalances.map((row: any) => [row.month, row.total]),
  );
  const monthlyPerformance = past4Months.map(({ key, month }) => {
    const sales = monthlySales.get(key) ?? 0;
    const collected = monthlyPayments.get(key) ?? 0;
    const expense = monthlyExpenses.get(key) ?? 0;
    return {
      month,
      hasPostedInvoices: monthlySales.has(key),
      revenue: Number((sales / 100000).toFixed(2)),
      collected: Number((collected / 100000).toFixed(2)),
      expense: Number((expense / 100000).toFixed(2)),
      grossProfit: Number(((sales - expense) / 100000).toFixed(2)),
      estimatedProfit: Number(((sales - expense) / 100000).toFixed(2)),
    };
  });

  // 10. Executive Alerts (Real Triggers & Queues Only)
  const executiveAlerts: any[] = [];
  if (pendingPOCount > 0) {
    executiveAlerts.push({
      id: 'po-approvals',
      type: 'warning',
      icon: 'FileCheck',
      title: 'Purchase Orders Awaiting Approval',
      message: `${pendingPOCount} Purchase Order(s) pending your Super Admin authorization.`,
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

  const totalBooked = toNumber(orders.totalBooked);
  const topProductsData = (
    orders.products as Awaited<
      ReturnType<typeof getDashboardOrderRollup>
    >['products']
  ).map(({ name, total }, index) => ({
    name,
    value: Number((total / 100000).toFixed(2)),
    percent: totalBooked > 0 ? Math.round((total / totalBooked) * 100) : 0,
    color: expColors[index % expColors.length],
  }));

  const agedBalances = new Map<number, { amount: number; count: number }>(
    finance.aging.map(
      (row: { bucket: number; amount: number; count: number }) => [
        row.bucket,
        row,
      ],
    ),
  );
  const ageingData = [
    '0 - 30 Days',
    '31 - 60 Days',
    '61 - 90 Days',
    '90+ Days Critical',
  ].map((name, index) => {
    const { amount, count } = agedBalances.get(index) ?? {
      amount: 0,
      count: 0,
    };
    return {
      name,
      amount,
      count,
      value: Number((amount / 100000).toFixed(2)),
      color: ['#10B981', '#F59E0B', '#EF4444', '#DC2626'][index],
    };
  });

  // Canonical Section 16 Response Payload + Backwards Compatible Flat KPIs
  return {
    period: {
      period,
      startDate: selectedStartDay,
      endDate: selectedEndDay,
    },

    financial: {
      totalSales,
      bookedOrderCount: toNumber(orders.bookedOrderCount),
      bookedOrderValue: totalBooked,
      hasPostedInvoiceHistory: finance.hasPostedInvoiceHistory,
      receivablesAsOf: getIstDateString(asOf),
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
    orderProfitabilityByFilter,
    lowStockAlertList: lowStockAlertList
      .sort(
        (a, b) =>
          Number(b.status === 'Stock-out') - Number(a.status === 'Stock-out') ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 15),
    productionData: [
      { name: 'Target', value: productionTarget, fill: '#D6E2F0' },
      { name: 'Produced', value: dailyProduction, fill: '#10b981' },
    ],
    salesDispatchTrendData: days.map((date) => {
      const day = getIstDateString(date);
      const dispatch = dispatchByDay.get(day);
      const invoices = invoiceDays.get(day);
      return {
        name: date.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'Asia/Kolkata',
        }),
        sales: Number(((invoices?.total ?? 0) / 100000).toFixed(2)),
        dispatch: toNumber(dispatch?.quantity),
        orders: invoices?.count ?? 0,
      };
    }),
    monthlyPerformance: monthlyPerformance,
    monthlyRevenueData: monthlyPerformance.map((m, index) => ({
      name: m.month,
      revenue: m.revenue,
      collection: m.collected,
      outstanding: Number(
        ((monthlyBalances.get(past4Months[index].key) ?? 0) / 100000).toFixed(
          2,
        ),
      ),
    })),
    monthlyProductionData: past4Months.map(({ key, month }) => ({
      name: month,
      target: productionTarget,
      produced: productionRows
        .filter((row: any) => row.date.startsWith(key))
        .reduce((sum: number, row: any) => sum + toNumber(row.quantity), 0),
      rejected: 0,
    })),
    pendingApprovals: {
      totalCount:
        pendingPOCount +
        (pendingSalaryCount || 0) +
        (pendingDownloadCount || 0) +
        (pendingCreditCount || 0),
      purchaseOrders: {
        count: pendingPOCount,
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
