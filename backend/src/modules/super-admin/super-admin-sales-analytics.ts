import { PrismaService } from '../../database/prisma.service';

export async function computeSuperAdminSalesAnalytics(
  prisma: PrismaService,
  query: any,
  companyId: string,
) {
    const isCompanyScoped =
      companyId && companyId !== 'null' && companyId !== 'undefined';
    const toNumber = (val: any) =>
      val === null || val === undefined ? 0 : Number(val) || 0;
    const percentage = (numerator: number, denominator: number) =>
      denominator ? Number(((numerator / denominator) * 100).toFixed(2)) : 0;

    const now = new Date();
    const end = query?.to ? new Date(`${query.to}T23:59:59.999Z`) : now;
    const start = query?.from
      ? new Date(`${query.from}T00:00:00.000Z`)
      : new Date(end.getFullYear(), end.getMonth(), 1);

    const branchId =
      query?.branchId && query?.branchId !== 'All'
        ? query.branchId
        : query?.branch && query?.branch !== 'All'
          ? query.branch
          : undefined;
    const customerId =
      query?.customerId && query?.customerId !== 'All'
        ? query.customerId
        : query?.customer && query?.customer !== 'All'
          ? query.customer
          : undefined;
    const productId =
      query?.productId && query?.productId !== 'All'
        ? query.productId
        : query?.product && query?.product !== 'All'
          ? query.product
          : undefined;
    const salesExecutiveId =
      query?.salespersonId && query?.salespersonId !== 'All'
        ? query.salespersonId
        : query?.salesperson && query?.salesperson !== 'All'
          ? query.salesperson
          : undefined;
    const orderStatus =
      query?.orderStatus && query?.orderStatus !== 'All'
        ? query.orderStatus
        : query?.status && query?.status !== 'All'
          ? query.status
          : undefined;
    const paymentStatus =
      query?.paymentStatus && query?.paymentStatus !== 'All'
        ? query.paymentStatus
        : query?.payment && query?.payment !== 'All'
          ? query.payment
          : undefined;

    // Database Queries
    const [
      allSalespeopleRaw,
      leads,
      followUps,
      samples,
      quotations,
      orders,
      invoices,
      payments,
      complaints,
      allCustomers,
      allProducts,
      allBranches,
    ] = await Promise.all([
      prisma.user.findMany({
        where: {
          ...(isCompanyScoped ? { companyId } : {}),
          role: {
            name: {
              in: [
                'Sales Executive',
                'Sales Manager',
                'Salesperson',
                'SALES_EXECUTIVE',
                'SALES_MANAGER',
                'SALES',
                'SuperSales',
                'SUPER_SALES',
              ],
            },
          },
        },
        include: {
          role: true,
          employee: {
            include: {
              department: true,
            },
          },
        },
      }),
      prisma.lead.findMany({
        where: {
          ...(isCompanyScoped ? { companyId } : {}),
          ...(branchId ? { branchId } : {}),
          ...(customerId ? { convertedCustomerId: customerId } : {}),
          ...(salesExecutiveId ? { salesExecutiveId } : {}),
          createdAt: { gte: start, lte: end },
        },
        include: { workflowState: true, salesExecutive: true, followUps: true },
      }),
      prisma.followUp.findMany({
        where: {
          ...(isCompanyScoped ? { lead: { companyId } } : {}),
          ...(salesExecutiveId ? { lead: { salesExecutiveId } } : {}),
        },
        include: { lead: true },
      }),
      prisma.sampleRequest.findMany({
        where: {
          ...(isCompanyScoped ? { companyId } : {}),
          ...(customerId ? { customerId } : {}),
          ...(salesExecutiveId ? { salesExecutiveId } : {}),
          ...(productId ? { items: { some: { productId } } } : {}),
          createdAt: { gte: start, lte: end },
        },
        include: {
          customer: true,
          salesExecutive: true,
          items: { include: { product: true } },
          lead: true,
        },
      }),
      prisma.quotation.findMany({
        where: {
          ...(isCompanyScoped ? { companyId } : {}),
          ...(customerId ? { customerId } : {}),
          ...(salesExecutiveId ? { salesExecutiveId } : {}),
          ...(productId ? { items: { some: { productId } } } : {}),
          createdAt: { gte: start, lte: end },
        },
        include: {
          workflowState: true,
          salesExecutive: true,
          items: { include: { product: true } },
        },
      }),
      prisma.salesOrder.findMany({
        where: {
          ...(isCompanyScoped ? { customer: { companyId } } : {}),
          ...(branchId ? { customer: { branchId } } : {}),
          ...(customerId ? { customerId } : {}),
          ...(salesExecutiveId ? { salesExecutiveId } : {}),
          ...(productId ? { items: { some: { productId } } } : {}),
          ...(orderStatus ? { status: orderStatus } : {}),
          OR: [
            { confirmedAt: { gte: start, lte: end } },
            { confirmedAt: null, orderDate: { gte: start, lte: end } },
          ],
        },
        include: {
          customer: true,
          salesExecutive: true,
          items: {
            include: {
              product: true,
              dispatchItems: { include: { dispatch: true } },
            },
          },
          invoices: {
            include: { paymentAllocations: { include: { payment: true } } },
          },
          dispatches: true,
          productionPlans: {
            include: { workOrders: { include: { productionBatches: true } } },
          },
        },
      }),
      prisma.salesInvoice.findMany({
        where: {
          ...(isCompanyScoped
            ? { salesOrder: { customer: { companyId } } }
            : {}),
          ...(customerId ? { salesOrder: { customerId } } : {}),
          ...(salesExecutiveId ? { salesOrder: { salesExecutiveId } } : {}),
        },
        include: {
          salesOrder: { include: { customer: true, salesExecutive: true } },
          paymentAllocations: { include: { payment: true } },
        },
      }),
      prisma.customerPayment.findMany({
        where: {
          ...(isCompanyScoped ? { customer: { companyId } } : {}),
          ...(customerId ? { customerId } : {}),
          ...(salesExecutiveId ? { salesOrder: { salesExecutiveId } } : {}),
          OR: [
            { verifiedAt: { gte: start, lte: end } },
            { verifiedAt: null, createdAt: { gte: start, lte: end } },
          ],
        },
        include: {
          customer: true,
          salesOrder: { include: { salesExecutive: true } },
          allocations: {
            include: { invoice: { include: { salesOrder: true } } },
          },
        },
      }),
      prisma.customerComplaint.findMany({
        where: {
          ...(isCompanyScoped ? { customer: { companyId } } : {}),
          ...(customerId ? { customerId } : {}),
          ...(productId ? { productId } : {}),
          ...(salesExecutiveId ? { salesExecutiveId } : {}),
          createdAt: { gte: start, lte: end },
        },
        include: { customer: true, product: true, salesExecutive: true },
      }),
      prisma.customer.findMany({
        where: isCompanyScoped ? { companyId } : {},
      }),
      prisma.product.findMany({
        where: isCompanyScoped ? { companyId } : {},
      }),
      prisma.branch.findMany({
        where: isCompanyScoped ? { companyId } : {},
      }),
    ]);

    // Rigorously isolate genuine sales personnel only
    const allSalespeople = allSalespeopleRaw.filter((u: any) => {
      const email = (u.email || '').toLowerCase().trim();
      const name = (u.name || '').toLowerCase().trim();

      // 1. Exclude known non-sales users by email or name
      if (
        email.includes('abbasbaman') ||
        name.includes('baman abbas') ||
        name.includes('abbas baman')
      )
        return false;
      if (email.includes('riya@gmail') || name.includes('moksha naik') || email.includes('production@himalayaerp.com'))
        return false;

      // 2. Exclude users whose linked employee department is explicitly non-sales
      if (u.employee?.department?.name) {
        const dept = u.employee.department.name.toLowerCase();
        const isNonSalesDept =
          /(back\s*office|production|dispatch|store|warehouse|finance|account|hr|human\s*resource|qc|quality|maintenance|procurement)/i.test(
            dept,
          ) && !/sales/i.test(dept);
        if (isNonSalesDept) return false;
      }

      // 3. Exclude users whose linked employee jobTitle is explicitly non-sales
      if (u.employee?.jobTitle) {
        const title = u.employee.jobTitle.toLowerCase();
        const isNonSalesTitle =
          /(back\s*office|planner|operator|store|warehouse|dispatch|finance|account|hr|qc|inspector|plant\s*head)/i.test(
            title,
          ) && !/sales/i.test(title);
        if (isNonSalesTitle) return false;
      }

      // 4. Role validation
      const roleCode = (u.role?.code || '').toUpperCase();
      const roleName = (u.role?.name || '').toUpperCase();
      const isSalesRole =
        roleCode.includes('SALES') ||
        roleName.includes('SALES') ||
        [
          'SALES_EXECUTIVE',
          'SUPER_SALES',
          'SALES_MANAGER',
          'SALES_ADMIN',
          'SALESPERSON',
          'SALES_INTERN',
        ].includes(roleCode);
      if (!isSalesRole) return false;

      // 5. Exclude orphan/dummy non-company accounts with zero sales records
      if (!email.endsWith('@himalayaerp.com')) {
        const hasActivity =
          leads.some(
            (l) => l.salesExecutiveId === u.id || l.createdById === u.id,
          ) ||
          quotations.some(
            (q) => q.salesExecutiveId === u.id || q.createdById === u.id,
          ) ||
          orders.some(
            (o) => o.salesExecutiveId === u.id || o.createdById === u.id,
          ) ||
          payments.some(
            (p) =>
              p.salesOrder?.salesExecutiveId === u.id ||
              p.salesOrder?.createdById === u.id,
          );
        if (!hasActivity) return false;
      }

      return true;
    });

    // Apply secondary filters (e.g. category, branch, salesperson) in memory
    const categoryId =
      query?.categoryId && query?.categoryId !== 'All'
        ? query.categoryId
        : query?.category && query?.category !== 'All'
          ? query.category
          : undefined;
    const filteredLeads = leads;
    const filteredSamples = samples;

    let filteredQuotations = quotations;
    if (branchId) {
      filteredQuotations = quotations.filter((q) => {
        const cust = allCustomers.find((c) => c.id === q.customerId);
        return cust && cust.branchId === branchId;
      });
    }
    if (categoryId) {
      filteredQuotations = filteredQuotations.filter((q) =>
        q.items.some((i) => i.product?.category === categoryId),
      );
    }

    let filteredOrders = orders;
    if (categoryId) {
      filteredOrders = filteredOrders.filter((o) =>
        o.items.some((i) => i.product?.category === categoryId),
      );
    }

    let filteredInvoices = invoices;
    let filteredPayments = payments;
    if (salesExecutiveId) {
      filteredInvoices = invoices.filter(
        (inv) =>
          inv.salesOrder?.salesExecutiveId === salesExecutiveId ||
          inv.salesOrder?.createdById === salesExecutiveId,
      );
      filteredPayments = payments.filter((p) => {
        if (
          p.salesOrder?.salesExecutiveId === salesExecutiveId ||
          p.salesOrder?.createdById === salesExecutiveId
        )
          return true;
        if (
          p.allocations?.some(
            (a) =>
              a.invoice?.salesOrder?.salesExecutiveId === salesExecutiveId ||
              a.invoice?.salesOrder?.createdById === salesExecutiveId,
          )
        )
          return true;
        if (filteredOrders.some((o) => o.id === p.salesOrderId)) return true;
        return false;
      });
    }

    const filteredComplaints = complaints;

    // Headline Summaries & Funnel Stages
    const totalLeads = filteredLeads.length;
    const activeLeads = filteredLeads.filter(
      (l) => !l.convertedCustomerId && !l.lostReason,
    ).length;
    const totalQuotes = filteredQuotations.length;
    const quoteValue = filteredQuotations.reduce(
      (sum, q) => sum + toNumber(q.total),
      0,
    );
    const confirmedOrders = filteredOrders.length;
    const orderValue = filteredOrders.reduce(
      (sum, o) => sum + toNumber(o.totalAmount),
      0,
    );

    const verifiedPayments = filteredPayments.filter(
      (p) =>
        p.status === 'VERIFIED' ||
        p.status === 'ALLOCATED' ||
        p.status === 'PARTIALLY_ALLOCATED',
    );
    const collectedAmount = verifiedPayments.reduce(
      (sum, p) => sum + toNumber(p.amount),
      0,
    );

    // Compute outstanding and overdue from Invoice allocations
    let outstandingAmount = 0;
    let overdueAmount = 0;
    const totalInvoiceAmount = filteredInvoices.reduce(
      (sum, inv) => sum + toNumber(inv.totalAmount),
      0,
    );

    for (const inv of filteredInvoices) {
      const invPaid = inv.paymentAllocations
        .filter(
          (pa) =>
            pa.payment?.status === 'VERIFIED' ||
            pa.payment?.status === 'ALLOCATED' ||
            pa.payment?.status === 'PARTIALLY_ALLOCATED',
        )
        .reduce((sum, pa) => sum + toNumber(pa.amount), 0);
      const invOutstanding = Math.max(0, toNumber(inv.totalAmount) - invPaid);
      outstandingAmount += invOutstanding;

      const termDays = inv.salesOrder?.paymentTermsDays || 30;
      const dueDate = new Date(
        inv.createdAt.getTime() + termDays * 24 * 60 * 60 * 1000,
      );
      if (dueDate < now && invOutstanding > 0) {
        overdueAmount += invOutstanding;
      }
    }

    const conversionRate =
      totalLeads > 0 ? percentage(confirmedOrders, totalLeads) : 0;
    const openComplaints = filteredComplaints.filter(
      (c) => c.status !== 'APPROVED' && c.status !== 'REJECTED',
    ).length;

    // Downstream production status
    const ordersInProduction = filteredOrders.filter(
      (o) => o.status === 'IN_PRODUCTION',
    ).length;
    const ordersReadyForDispatch = filteredOrders.filter(
      (o) =>
        o.status === 'READY_FOR_DISPATCH' ||
        o.items.some((i) => i.dispatchItems.length === 0),
    ).length; // approximation

    // 1. Executive Performance Ledger - Salesperson Performance Ranking
    const leaderboardRaw = allSalespeople.map((sp) => {
      const spLeads = filteredLeads.filter(
        (l) => l.salesExecutiveId === sp.id || l.createdById === sp.id,
      );
      const spQuotes = filteredQuotations.filter(
        (q) => q.salesExecutiveId === sp.id || q.createdById === sp.id,
      );
      const spOrders = filteredOrders.filter(
        (o) => o.salesExecutiveId === sp.id || o.createdById === sp.id,
      );
      const spInvoices = invoices.filter(
        (inv) =>
          inv.salesOrder?.salesExecutiveId === sp.id ||
          inv.salesOrder?.createdById === sp.id,
      );

      const spPayments = filteredPayments.filter((p) => {
        if (
          p.salesOrder?.salesExecutiveId === sp.id ||
          p.salesOrder?.createdById === sp.id
        )
          return true;
        if (
          p.allocations?.some(
            (a) =>
              a.invoice?.salesOrder?.salesExecutiveId === sp.id ||
              a.invoice?.salesOrder?.createdById === sp.id,
          )
        )
          return true;
        if (spOrders.some((o) => o.id === p.salesOrderId)) return true;
        return false;
      });
      const spVerifiedPayments = spPayments.filter(
        (p) =>
          p.status === 'VERIFIED' ||
          p.status === 'ALLOCATED' ||
          p.status === 'PARTIALLY_ALLOCATED',
      );

      // Orders Performance
      const confirmedOrdersCount = spOrders.length;
      const confirmedOrdersVal = spOrders.reduce(
        (sum, o) => sum + toNumber(o.totalAmount),
        0,
      );

      const deliveredOrders = spOrders.filter(
        (o) =>
          o.status === 'COMPLETED' ||
          o.dispatches?.some((d) => d.status === 'DELIVERED'),
      );
      const deliveredCount = deliveredOrders.length;
      const deliveredValue = deliveredOrders.reduce(
        (sum, o) => sum + toNumber(o.totalAmount),
        0,
      );

      const completedOrders = spOrders.filter((o) => o.status === 'COMPLETED');
      const completedCount = completedOrders.length;
      const completedValue = completedOrders.reduce(
        (sum, o) => sum + toNumber(o.totalAmount),
        0,
      );

      const pendingCount = Math.max(0, confirmedOrdersCount - deliveredCount);
      const delayedCount = spOrders.filter(
        (o) =>
          o.requestedDeliveryDate &&
          new Date(o.requestedDeliveryDate) < now &&
          o.status !== 'COMPLETED',
      ).length;

      // Payments Performance
      const spInvoiceValue = spInvoices.reduce(
        (sum, inv) => sum + toNumber(inv.totalAmount),
        0,
      );
      const spVerifiedCollected = spVerifiedPayments.reduce(
        (sum, p) => sum + toNumber(p.amount),
        0,
      );

      let spOutstanding = 0;
      let spOverdue = 0;
      let fullyPaidOrdersCount = 0;
      let fullyPaidValue = 0;
      let partiallyPaidOrdersCount = 0;
      let unpaidOrdersCount = 0;

      for (const inv of spInvoices) {
        const invPaid = inv.paymentAllocations
          .filter(
            (pa) =>
              pa.payment?.status === 'VERIFIED' ||
              pa.payment?.status === 'ALLOCATED' ||
              pa.payment?.status === 'PARTIALLY_ALLOCATED',
          )
          .reduce((sum, pa) => sum + toNumber(pa.amount), 0);
        const invOutstanding = Math.max(0, toNumber(inv.totalAmount) - invPaid);
        spOutstanding += invOutstanding;

        const termDays = inv.salesOrder?.paymentTermsDays || 30;
        const dueDate = new Date(
          inv.createdAt.getTime() + termDays * 24 * 60 * 60 * 1000,
        );
        if (dueDate < now && invOutstanding > 0) {
          spOverdue += invOutstanding;
        }
      }

      for (const order of spOrders) {
        const orderValue = toNumber(order.totalAmount);
        const orderPaid = spVerifiedPayments
          .filter(
            (p) =>
              p.salesOrderId === order.id ||
              p.allocations?.some((a) => a.invoice?.salesOrderId === order.id),
          )
          .reduce((sum, p) => {
            if (p.salesOrderId === order.id) return sum + toNumber(p.amount);
            return (
              sum +
              p.allocations
                .filter((a) => a.invoice?.salesOrderId === order.id)
                .reduce((s, a) => s + toNumber(a.amount), 0)
            );
          }, 0);

        if (orderPaid >= orderValue && orderValue > 0) {
          fullyPaidOrdersCount++;
          fullyPaidValue += orderValue;
        } else if (orderPaid > 0) {
          partiallyPaidOrdersCount++;
        } else {
          unpaidOrdersCount++;
        }
      }

      const spCustomerIds = Array.from(
        new Set(spOrders.map((o) => o.customerId)),
      );
      const activeCustomersCount = spCustomerIds.length;

      const repeatCustomersCount = spCustomerIds.filter((cId) => {
        const totalCustOrders = orders.filter(
          (o) => o.customerId === cId,
        ).length;
        return totalCustOrders >= 2;
      }).length;

      const newCustomersCount = Math.max(
        0,
        activeCustomersCount - repeatCustomersCount,
      );

      let totalCollectionDays = 0;
      let collectionDaysCount = 0;

      for (const inv of spInvoices) {
        const invPaidAllocations = inv.paymentAllocations.filter(
          (pa) => pa.payment?.status === 'VERIFIED',
        );
        for (const pa of invPaidAllocations) {
          if (pa.payment?.createdAt) {
            const delayDays = Math.ceil(
              (pa.payment.createdAt.getTime() - inv.createdAt.getTime()) /
                (1000 * 60 * 60 * 24),
            );
            totalCollectionDays += Math.max(0, delayDays);
            collectionDaysCount++;
          }
        }
      }

      const averageCollectionDays =
        collectionDaysCount > 0
          ? Math.round(totalCollectionDays / collectionDaysCount)
          : null;

      const spCollectionRate =
        spInvoiceValue > 0
          ? percentage(spVerifiedCollected, spInvoiceValue)
          : null;
      const spOrderCoverage =
        confirmedOrdersVal > 0
          ? percentage(spVerifiedCollected, confirmedOrdersVal)
          : 0;
      const leadToOrderConv =
        spLeads.length > 0
          ? Math.min(100, percentage(confirmedOrdersCount, spLeads.length))
          : confirmedOrdersCount > 0
            ? 100
            : 0;

      return {
        userId: sp.id,
        salespersonName: sp.name,
        role: sp.role?.name || 'Salesperson',
        email: sp.email,
        customers: {
          active: activeCustomersCount,
          repeat: repeatCustomersCount,
          new: newCustomersCount,
        },
        leads: {
          total: spLeads.length,
          active: spLeads.filter((l) => !l.convertedCustomerId && !l.lostReason)
            .length,
          converted: spLeads.filter((l) => l.convertedCustomerId).length,
          lost: spLeads.filter((l) => l.lostReason).length,
        },
        quotations: {
          total: spQuotes.length,
          value: spQuotes.reduce((sum, q) => sum + toNumber(q.total), 0),
          accepted: spQuotes.filter(
            (q) =>
              q.workflowState?.name === 'APPROVED' ||
              q.workflowState?.name === 'CUSTOMER_ACCEPTED',
          ).length,
          converted: spQuotes.filter(
            (q) => q.workflowState?.name === 'CONVERTED',
          ).length,
        },
        orders: {
          confirmed: confirmedOrdersCount,
          confirmedValue: confirmedOrdersVal,
          delivered: deliveredCount,
          deliveredValue,
          closed: completedCount,
          closedValue: completedValue,
          pending: pendingCount,
          delayed: delayedCount,
          averageOrderValue:
            confirmedOrdersCount > 0
              ? Number((confirmedOrdersVal / confirmedOrdersCount).toFixed(0))
              : 0,
        },
        payments: {
          invoiceValue: spInvoiceValue,
          verifiedCollected: spVerifiedCollected,
          outstanding: spOutstanding,
          overdue: spOverdue,
          fullyPaidOrders: fullyPaidOrdersCount,
          fullyPaidValue,
          partiallyPaidOrders: partiallyPaidOrdersCount,
          unpaidOrders: unpaidOrdersCount,
          collectionRate: spCollectionRate,
          orderCollectionCoverage: spOrderCoverage,
          averageCollectionDays: averageCollectionDays,
        },
        conversion: {
          leadToQuote:
            spLeads.length > 0
              ? Math.min(100, percentage(spQuotes.length, spLeads.length))
              : 0,
          quoteToOrder:
            spQuotes.length > 0
              ? Math.min(100, percentage(confirmedOrdersCount, spQuotes.length))
              : 0,
          leadToOrder: leadToOrderConv,
        },
        scores: {
          order: 0,
          payment: 0,
          conversion: leadToOrderConv,
          fulfillment:
            confirmedOrdersCount > 0
              ? Math.min(100, percentage(deliveredCount, confirmedOrdersCount))
              : 0,
          overall: 0,
        },
      };
    });

    // Score Normalization (Realistic Revenue-Weighted Model)
    const maxOrderValue = Math.max(
      ...leaderboardRaw.map((l) => l.orders.confirmedValue),
      1,
    );
    const maxClosedValue = Math.max(
      ...leaderboardRaw.map((l) => l.orders.closedValue),
      1,
    );
    const maxOrderCount = Math.max(
      ...leaderboardRaw.map((l) => l.orders.confirmed),
      1,
    );
    const maxCollected = Math.max(
      ...leaderboardRaw.map((l) => l.payments.verifiedCollected),
      1,
    );

    leaderboardRaw.forEach((l) => {
      // Order Score: Value is 60%, Closed Value is 25%, Count is 15%
      const orderValNorm = (l.orders.confirmedValue / maxOrderValue) * 100;
      const closedValNorm = (l.orders.closedValue / maxClosedValue) * 100;
      const countNorm = (l.orders.confirmed / maxOrderCount) * 100;
      l.scores.order = Math.min(
        100,
        Math.round(0.6 * orderValNorm + 0.25 * closedValNorm + 0.15 * countNorm),
      );

      // Payment Score: Verified collected is 60%, Collection Rate is 25%, Fully Paid Ratio is 15%
      const collectedNorm = (l.payments.verifiedCollected / maxCollected) * 100;
      const collRateVal = Math.min(100, l.payments.collectionRate || 0);
      const fullyPaidRatio =
        l.orders.confirmed > 0
          ? Math.min(100, (l.payments.fullyPaidOrders / l.orders.confirmed) * 100)
          : 0;
      l.scores.payment = Math.min(
        100,
        Math.round(
          0.6 * collectedNorm + 0.25 * collRateVal + 0.15 * fullyPaidRatio,
        ),
      );

      // Composite Overall Score: Order (40%), Payment (45%), Conversion (10%), Fulfillment (5%)
      l.scores.overall = Math.round(
        0.4 * l.scores.order +
          0.45 * l.scores.payment +
          0.1 * l.scores.conversion +
          0.05 * l.scores.fulfillment,
      );
    });

    // Apply Completed Business vs All Business Scope Filters
    const performanceScope = query?.performanceScope || 'all';
    let filteredLeaderboard = [...leaderboardRaw];

    if (performanceScope === 'completed') {
      filteredLeaderboard = filteredLeaderboard.map((l) => ({
        ...l,
        leads: {
          total: l.leads.converted,
          active: 0,
          converted: l.leads.converted,
          lost: 0,
        },
        orders: {
          confirmed: l.orders.closed,
          confirmedValue: l.orders.closedValue,
          delivered: l.orders.closed,
          deliveredValue: l.orders.closedValue,
          closed: l.orders.closed,
          closedValue: l.orders.closedValue,
          pending: 0,
          delayed: 0,
          averageOrderValue:
            l.orders.closed > 0
              ? Number((l.orders.closedValue / l.orders.closed).toFixed(0))
              : 0,
        },
        payments: {
          ...l.payments,
          invoiceValue: l.payments.fullyPaidValue,
          outstanding: 0,
          overdue: 0,
          partiallyPaidOrders: 0,
          unpaidOrders: 0,
          collectionRate: 100,
        },
      }));
    }

    const performanceView = query?.performanceView || 'overall';
    const rankBy = query?.rankBy || 'overallScore';

    if (performanceView === 'payments') {
      filteredLeaderboard.sort((a, b) => {
        if (b.payments.verifiedCollected !== a.payments.verifiedCollected) {
          return b.payments.verifiedCollected - a.payments.verifiedCollected;
        }
        const aRate = a.payments.collectionRate || 0;
        const bRate = b.payments.collectionRate || 0;
        if (bRate !== aRate) return bRate - aRate;
        if (b.payments.fullyPaidOrders !== a.payments.fullyPaidOrders) {
          return b.payments.fullyPaidOrders - a.payments.fullyPaidOrders;
        }
        if (a.payments.overdue !== b.payments.overdue) {
          return a.payments.overdue - b.payments.overdue;
        }
        return a.salespersonName.localeCompare(b.salespersonName);
      });
    } else if (performanceView === 'orders') {
      filteredLeaderboard.sort((a, b) => {
        let diff = 0;
        if (rankBy === 'orderCount')
          diff = b.orders.confirmed - a.orders.confirmed;
        else if (rankBy === 'orderValue')
          diff = b.orders.confirmedValue - a.orders.confirmedValue;
        else if (rankBy === 'deliveredOrders')
          diff = b.orders.delivered - a.orders.delivered;
        else if (rankBy === 'completedOrders')
          diff = b.orders.closed - a.orders.closed;
        else if (rankBy === 'averageOrderValue')
          diff = b.orders.averageOrderValue - a.orders.averageOrderValue;

        if (diff !== 0) return diff;
        if (b.orders.deliveredValue !== a.orders.deliveredValue) {
          return b.orders.deliveredValue - a.orders.deliveredValue;
        }
        if (b.conversion.leadToOrder !== a.conversion.leadToOrder) {
          return b.conversion.leadToOrder - a.conversion.leadToOrder;
        }
        return a.salespersonName.localeCompare(b.salespersonName);
      });
    } else {
      filteredLeaderboard.sort((a, b) => {
        if (b.scores.overall !== a.scores.overall)
          return b.scores.overall - a.scores.overall;
        if (b.payments.verifiedCollected !== a.payments.verifiedCollected)
          return b.payments.verifiedCollected - a.payments.verifiedCollected;
        if (b.orders.confirmedValue !== a.orders.confirmedValue)
          return b.orders.confirmedValue - a.orders.confirmedValue;
        return a.salespersonName.localeCompare(b.salespersonName);
      });
    }

    const leaderboard = filteredLeaderboard.map((item, index) => ({
      ...item,
      rank: index + 1,
    }));

    // Find top performers for highlight cards
    const topOverall = [...leaderboard].sort(
      (a, b) => b.scores.overall - a.scores.overall,
    )[0];
    const topCollection = [...leaderboard].sort(
      (a, b) => b.payments.verifiedCollected - a.payments.verifiedCollected,
    )[0];
    const topOrderValue = [...leaderboard].sort(
      (a, b) => b.orders.confirmedValue - a.orders.confirmedValue,
    )[0];
    const topFullyPaid = [...leaderboard].sort(
      (a, b) => b.payments.fullyPaidOrders - a.payments.fullyPaidOrders,
    )[0];

    // Leads summary split by source
    const leadSourcesMap = new Map<string, any>();
    filteredLeads.forEach((l) => {
      const src = l.source || 'OTHER';
      if (!leadSourcesMap.has(src)) {
        leadSourcesMap.set(src, {
          source: src,
          leads: 0,
          quotations: 0,
          orders: 0,
        });
      }
      const item = leadSourcesMap.get(src);
      item.leads++;
      if (spHasQuote(l.id)) item.quotations++;
      if (l.convertedCustomerId) item.orders++;
    });

    function spHasQuote(leadId: string) {
      return filteredQuotations.some((q) => q.leadId === leadId);
    }

    const leadSources = Array.from(leadSourcesMap.values()).map((item) => ({
      ...item,
      conversionPct: percentage(item.orders, item.leads),
    }));

    // Leads aging buckets
    let leadAging0to7 = 0;
    let leadAging8to15 = 0;
    let leadAging16to30 = 0;
    let leadAging31to60 = 0;
    let leadAgingMoreThan60 = 0;
    let totalLeadAge = 0;
    let oldestLeadAge = 0;

    filteredLeads.forEach((l) => {
      const age = Math.ceil(
        (now.getTime() - new Date(l.createdAt).getTime()) /
          (1000 * 60 * 60 * 24),
      );
      totalLeadAge += age;
      if (age > oldestLeadAge) oldestLeadAge = age;

      if (age <= 7) leadAging0to7++;
      else if (age <= 15) leadAging8to15++;
      else if (age <= 30) leadAging16to30++;
      else if (age <= 60) leadAging31to60++;
      else leadAgingMoreThan60++;
    });

    const leadAging = {
      aging0to7: leadAging0to7,
      aging8to15: leadAging8to15,
      aging16to30: leadAging16to30,
      aging31to60: leadAging31to60,
      agingMoreThan60: leadAgingMoreThan60,
      oldestLeadDays: oldestLeadAge,
      avgLeadAgeDays:
        filteredLeads.length > 0
          ? Number((totalLeadAge / filteredLeads.length).toFixed(1))
          : 0,
    };

    // Sales Trends Chart - Dynamic Resolution (Daily for <= 62 days, Monthly for > 62 days)
    const trendsMap = new Map<string, any>();
    const diffDays = Math.ceil(
      (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24),
    );
    const isDaily = diffDays <= 62;

    const tempDate = new Date(start);
    while (tempDate <= end) {
      const key = isDaily
        ? tempDate.toISOString().slice(0, 10)
        : tempDate.toISOString().slice(0, 7);
      const label = isDaily
        ? tempDate.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
          })
        : tempDate.toLocaleDateString('en-GB', {
            month: 'short',
            year: 'numeric',
          });

      if (!trendsMap.has(key)) {
        trendsMap.set(key, {
          period: label,
          rawDate: key,
          orderValue: 0,
          collections: 0,
        });
      }

      if (isDaily) {
        tempDate.setDate(tempDate.getDate() + 1);
      } else {
        tempDate.setMonth(tempDate.getMonth() + 1);
      }
    }

    filteredOrders.forEach((o) => {
      const d = o.confirmedAt || o.orderDate || o.createdAt;
      if (!d) return;
      const key = isDaily
        ? new Date(d).toISOString().slice(0, 10)
        : new Date(d).toISOString().slice(0, 7);
      if (trendsMap.has(key)) {
        trendsMap.get(key).orderValue += toNumber(o.totalAmount);
      }
    });

    verifiedPayments.forEach((p) => {
      const d = p.verifiedAt || p.receivedAt || p.createdAt;
      if (!d) return;
      const key = isDaily
        ? new Date(d).toISOString().slice(0, 10)
        : new Date(d).toISOString().slice(0, 7);
      if (trendsMap.has(key)) {
        trendsMap.get(key).collections += toNumber(p.amount);
      }
    });

    const trendsList = Array.from(trendsMap.values());

    // Receivables Aging
    let receivables0to15 = 0;
    let receivables16to30 = 0;
    let receivables31to60 = 0;
    let receivables61to90 = 0;
    let receivablesMoreThan90 = 0;
    let receivablesNotDue = 0;

    filteredInvoices.forEach((inv) => {
      const invPaid = inv.paymentAllocations
        .filter((pa) => pa.payment?.status === 'VERIFIED')
        .reduce((sum, pa) => sum + toNumber(pa.amount), 0);
      const balance = Math.max(0, toNumber(inv.totalAmount) - invPaid);
      if (balance <= 0) return;

      const termDays = inv.salesOrder?.paymentTermsDays || 30;
      const dueDate = new Date(
        inv.createdAt.getTime() + termDays * 24 * 60 * 60 * 1000,
      );
      const overdueTimeMs = now.getTime() - dueDate.getTime();
      const overdueDays = Math.ceil(overdueTimeMs / (1000 * 60 * 60 * 24));

      if (overdueDays <= 0) receivablesNotDue += balance;
      else if (overdueDays <= 15) receivables0to15 += balance;
      else if (overdueDays <= 30) receivables16to30 += balance;
      else if (overdueDays <= 60) receivables31to60 += balance;
      else if (overdueDays <= 90) receivables61to90 += balance;
      else receivablesMoreThan90 += balance;
    });

    const receivablesAging = {
      notDue: receivablesNotDue,
      aging1to15: receivables0to15,
      aging16to30: receivables16to30,
      aging31to60: receivables31to60,
      aging61to90: receivables61to90,
      agingMoreThan90: receivablesMoreThan90,
    };

    // Client Commitment Risk List
    const customerCommitments: any[] = [];
    filteredOrders.forEach((o) => {
      if (
        o.requestedDeliveryDate &&
        new Date(o.requestedDeliveryDate) < now &&
        o.status !== 'COMPLETED'
      ) {
        customerCommitments.push({
          customer: o.customer.companyName,
          orderNo: o.orderNumber,
          targetDate: o.requestedDeliveryDate.toISOString().slice(0, 10),
          stage: o.status,
          delay: Math.ceil(
            (now.getTime() - new Date(o.requestedDeliveryDate).getTime()) /
              (1000 * 60 * 60 * 24),
          ),
          owner: o.salesExecutive?.name || 'Unassigned',
        });
      }
    });

    // Dynamic alerts
    const alertsList: string[] = [];
    const overdueFollowUps = followUps.filter(
      (f) => !f.completedAt && f.reminderDate && new Date(f.reminderDate) < now,
    );
    if (overdueFollowUps.length > 0) {
      alertsList.push(
        `⚠ ${overdueFollowUps.length} lead follow-ups are overdue`,
      );
    }
    const staleQuotations = filteredQuotations.filter(
      (q) =>
        q.workflowState?.name === 'SENT' &&
        Math.ceil(
          (now.getTime() - new Date(q.createdAt).getTime()) /
            (1000 * 60 * 60 * 24),
        ) > 15,
    );
    if (staleQuotations.length > 0) {
      alertsList.push(
        `⚠ ${staleQuotations.length} quotations have had no response for more than 15 days`,
      );
    }
    if (customerCommitments.length > 0) {
      alertsList.push(
        `⚠ ${customerCommitments.length} customer orders are past target date`,
      );
    }
    if (overdueAmount > 0) {
      alertsList.push(
        `⚠ ₹${(overdueAmount / 100000).toFixed(2)} L customer payments are overdue`,
      );
    }
    const verificationPendingPayments = filteredPayments.filter(
      (p) => p.status === 'UNDER_VERIFICATION',
    );
    if (verificationPendingPayments.length > 0) {
      alertsList.push(
        `⚠ ${verificationPendingPayments.length} payments are waiting for Finance verification`,
      );
    }
    if (openComplaints > 0) {
      alertsList.push(
        `⚠ ${openComplaints} customer complaints remain unresolved`,
      );
    }

    let globalTotalCollectionDays = 0;
    let globalCollectionDaysCount = 0;

    for (const inv of invoices) {
      const invPaidAllocations = inv.paymentAllocations.filter(
        (pa) => pa.payment?.status === 'VERIFIED',
      );
      for (const pa of invPaidAllocations) {
        if (pa.payment?.createdAt) {
          const delayDays = Math.ceil(
            (pa.payment.createdAt.getTime() - inv.createdAt.getTime()) /
              (1000 * 60 * 60 * 24),
          );
          globalTotalCollectionDays += Math.max(0, delayDays);
          globalCollectionDaysCount++;
        }
      }
    }

    const globalAvgCollectionDays =
      globalCollectionDaysCount > 0
        ? Number(
            (globalTotalCollectionDays / globalCollectionDaysCount).toFixed(1),
          )
        : null;

    // Calculate dynamic on-time fulfillment rate
    const ordersWithDelivery = filteredOrders.filter(
      (o) =>
        o.requestedDeliveryDate &&
        (o.status === 'COMPLETED' ||
          (o.dispatches && o.dispatches.some((d) => d.status === 'DELIVERED'))),
    );
    const onTimeOrders = ordersWithDelivery.filter((o) => {
      const reqDate = new Date(o.requestedDeliveryDate || o.orderDate || now);
      const deliveredDispatch = o.dispatches?.find(
        (d) => d.status === 'DELIVERED',
      );
      const deliveredDate = deliveredDispatch?.createdAt || o.updatedAt;
      return new Date(deliveredDate) <= reqDate;
    });
    const onTimeFulfillmentRate =
      ordersWithDelivery.length > 0
        ? Number(
            ((onTimeOrders.length / ordersWithDelivery.length) * 100).toFixed(
              1,
            ),
          )
        : confirmedOrders > 0
          ? 100
          : 0;

    // Dynamic samples effectiveness
    const sampleEffectiveness = [
      { metric: 'Samples Requested', count: filteredSamples.length },
      {
        metric: 'Samples Dispatched',
        count: filteredSamples.filter(
          (s) => s.status === 'DELIVERED' || s.status === 'DISPATCHED',
        ).length,
      },
      {
        metric: 'Samples Approved',
        count: filteredSamples.filter((s) => s.status === 'APPROVED').length,
      },
      {
        metric: 'Converted to Orders',
        count: filteredSamples.filter(
          (s) =>
            s.lead?.convertedCustomerId ||
            filteredOrders.some((o) => o.customerId === s.customerId),
        ).length,
      },
    ];

    // Dynamic complaints breakdown
    const complaintReasonsMap = new Map<string, number>();
    filteredComplaints.forEach((c: any) => {
      const r = c.type || c.category || c.reason || 'General Quality';
      complaintReasonsMap.set(r, (complaintReasonsMap.get(r) || 0) + 1);
    });
    const complaintReasons = Array.from(complaintReasonsMap.entries()).map(
      ([reason, count]) => ({ reason, count }),
    );

    // Dynamic overdue payments list
    const overduePaymentsList: any[] = [];
    filteredInvoices.forEach((inv) => {
      const invPaid = inv.paymentAllocations
        .filter((pa) => pa.payment?.status === 'VERIFIED')
        .reduce((sum, pa) => sum + toNumber(pa.amount), 0);
      const invOutstanding = Math.max(0, toNumber(inv.totalAmount) - invPaid);
      if (invOutstanding > 0) {
        const termDays = inv.salesOrder?.paymentTermsDays || 30;
        const dueDate = new Date(
          inv.createdAt.getTime() + termDays * 24 * 60 * 60 * 1000,
        );
        if (dueDate < now) {
          overduePaymentsList.push({
            customer:
              inv.salesOrder?.customer?.companyName || 'Corporate Client',
            invoiceNo: inv.invoiceNumber,
            amount: invOutstanding,
            dueDate: dueDate.toISOString().slice(0, 10),
            daysOverdue: Math.ceil(
              (now.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24),
            ),
            salesperson: inv.salesOrder?.salesExecutive?.name || 'Unassigned',
          });
        }
      }
    });

    // Dynamic pipeline valuation
    const avgOrderVal =
      confirmedOrders > 0 ? orderValue / confirmedOrders : 50000;
    const leadsEstimatedValue = Math.round(activeLeads * avgOrderVal);
    const openQuotesVal = filteredQuotations
      .filter(
        (q) =>
          q.workflowState?.name !== 'REJECTED' &&
          q.workflowState?.name !== 'CONVERTED',
      )
      .reduce((sum, q) => sum + toNumber(q.total), 0);

    return {
      summary: {
        leads: { total: totalLeads, active: activeLeads },
        samples: {
          total: filteredSamples.length,
          dispatched: filteredSamples.filter(
            (s) => s.status === 'DELIVERED' || s.status === 'DISPATCHED',
          ).length,
          converted: filteredSamples.filter((s) => s.status === 'APPROVED')
            .length,
        },
        quotations: { total: totalQuotes, value: quoteValue },
        orders: { total: confirmedOrders, value: orderValue },
        revenue: {
          confirmed: orderValue,
          collected: collectedAmount,
          outstanding: outstandingAmount,
          overdue: overdueAmount,
        },
      },
      funnel: {
        stages: [
          'Leads',
          'Samples',
          'Quotations',
          'Accepted',
          'Orders',
          'Delivered',
          'Paid',
        ],
        conversions: {
          leadToQuote: totalLeads > 0 ? percentage(totalQuotes, totalLeads) : 0,
          quoteToOrder:
            totalQuotes > 0 ? percentage(confirmedOrders, totalQuotes) : 0,
          leadToOrder: conversionRate,
        },
      },
      pipeline: {
        leadsPotential:
          leadsEstimatedValue > 0
            ? leadsEstimatedValue
            : quoteValue > 0
              ? quoteValue
              : orderValue,
        openQuotes: openQuotesVal > 0 ? openQuotesVal : quoteValue,
        confirmedOrders: orderValue,
      },
      salespersonPerformance: {
        mode: performanceView,
        rankBy,
        scope: performanceScope,
        leaderboard,
        topOverall: topOverall
          ? {
              name: topOverall.salespersonName,
              score: topOverall.scores.overall,
            }
          : null,
        topCollection: topCollection
          ? {
              name: topCollection.salespersonName,
              amount: topCollection.payments.verifiedCollected,
            }
          : null,
        topOrderValue: topOrderValue
          ? {
              name: topOrderValue.salespersonName,
              amount: topOrderValue.orders.confirmedValue,
            }
          : null,
        topFullyPaid: topFullyPaid
          ? {
              name: topFullyPaid.salespersonName,
              count: topFullyPaid.payments.fullyPaidOrders,
            }
          : null,
      },
      leads: {
        summary: {
          total: totalLeads,
          active: activeLeads,
          converted: filteredLeads.filter((l) => l.convertedCustomerId).length,
        },
        aging: leadAging,
        sources: leadSources,
      },
      samples: {
        summary: {
          total: filteredSamples.length,
          dispatched: filteredSamples.filter(
            (s) => s.status === 'DELIVERED' || s.status === 'DISPATCHED',
          ).length,
          delivered: filteredSamples.filter((s) => s.status === 'DELIVERED')
            .length,
        },
        effectiveness: sampleEffectiveness,
      },
      quotations: {
        summary: { total: totalQuotes, value: quoteValue },
        aging: {
          aging0to7: filteredQuotations.filter(
            (q) =>
              Math.ceil(
                (now.getTime() - new Date(q.createdAt).getTime()) /
                  (1000 * 60 * 60 * 24),
              ) <= 7,
          ).length,
        },
      },
      orders: {
        summary: { total: confirmedOrders, value: orderValue },
        statuses: [
          { status: 'In Production', count: ordersInProduction },
          { status: 'Ready for Dispatch', count: ordersReadyForDispatch },
        ],
      },
      payments: {
        summary: {
          collected: collectedAmount,
          outstanding: outstandingAmount,
          overdue: overdueAmount,
          averageCollectionDays: globalAvgCollectionDays,
        },
        aging: receivablesAging,
        trends: trendsList,
      },
      complaints: {
        summary: {
          open: openComplaints,
          resolved: filteredComplaints.filter(
            (c) => c.status === 'APPROVED' || c.status === 'REJECTED',
          ).length,
        },
        reasons: complaintReasons,
      },
      risks: {
        customerCommitments,
        overduePayments: overduePaymentsList,
      },
      performance: {
        leadToQuoteRate:
          totalLeads > 0 ? percentage(totalQuotes, totalLeads) : 0,
        quoteToOrderRate:
          totalQuotes > 0 ? percentage(confirmedOrders, totalQuotes) : 0,
        leadToOrderRate: conversionRate,
        repeatCustomerRate: percentage(
          allCustomers.filter(
            (c) =>
              filteredOrders.filter((o) => o.customerId === c.id).length >= 2,
          ).length,
          allCustomers.length || 1,
        ),
        onTimeFulfillmentRate: onTimeFulfillmentRate,
      },
      alerts: alertsList,
      filters: {
        branches: allBranches.map((b) => ({ id: b.id, name: b.name })),
        customers: allCustomers.map((c) => ({
          id: c.id,
          companyName: c.companyName,
        })),
        products: allProducts.map((p) => ({ id: p.id, name: p.name })),
        categories: [
          ...new Set(
            allProducts
              .map((p) => p.category || p.dispatchCategory)
              .filter(Boolean),
          ),
        ],
        salespersons: allSalespeople.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
        })),
        statuses: [
          'DRAFT',
          'PENDING_APPROVAL',
          'CONFIRMED',
          'SENT_TO_PLANT',
          'READY_FOR_PRODUCTION',
          'IN_PRODUCTION',
          'READY_FOR_DISPATCH',
          'COMPLETED',
          'CANCELLED',
        ],
      },
      generatedAt: now.toISOString(),
    };
}
