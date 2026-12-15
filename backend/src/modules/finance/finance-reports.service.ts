import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class FinanceReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getRevenueExpense(
    dateFrom?: string,
    dateTo?: string,
    companyId?: string,
  ) {
    const from = dateFrom
      ? new Date(dateFrom)
      : new Date(new Date().setMonth(new Date().getMonth() - 6));
    const to = dateTo ? new Date(dateTo) : new Date();

    const [payments, expenses, orders]: [any[], any[], any[]] = await Promise.all([
      this.prisma.customerPayment
        .findMany({
          where: {
            status: 'VERIFIED',
            createdAt: { gte: from, lte: to },
            ...(companyId && { customer: { companyId } }),
          },
          select: { amount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
      this.prisma.expense
        .findMany({
          where: {
            status: 'APPROVED',
            createdAt: { gte: from, lte: to },
            ...(companyId && { companyId }),
          },
          select: { amount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
      this.prisma.salesOrder
        .findMany({
          where: {
            deletedAt: null,
            status: { in: ['CONFIRMED', 'COMPLETED', 'READY_FOR_DISPATCH'] },
            createdAt: { gte: from, lte: to },
            ...(companyId && { customer: { companyId } }),
          },
          select: { totalAmount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
    ]);

    const totalRevenue: number =
      payments.reduce(
        (acc: number, p: any) => acc + Number(p.amount || 0),
        0,
      ) ||
      orders.reduce(
        (acc: number, o: any) => acc + Number(o.totalAmount || 0),
        0,
      );
    const totalExpense: number = expenses.reduce(
      (acc: number, e: any) => acc + Number(e.amount || 0),
      0,
    );

    const monthMap = new Map<string, { revenue: number; expense: number }>();
    const getMonthKey = (d: Date) =>
      d.toLocaleString('en-US', { month: 'short', year: 'numeric' });

    payments.forEach((p: any) => {
      const k = getMonthKey(new Date(p.createdAt));
      const curr = monthMap.get(k) || { revenue: 0, expense: 0 };
      curr.revenue += Number(p.amount || 0);
      monthMap.set(k, curr);
    });

    expenses.forEach((e: any) => {
      const k = getMonthKey(new Date(e.createdAt));
      const curr = monthMap.get(k) || { revenue: 0, expense: 0 };
      curr.expense += Number(e.amount || 0);
      monthMap.set(k, curr);
    });

    const summary = Array.from(monthMap.entries()).map(([month, data]) => ({
      month,
      revenue: data.revenue,
      expense: data.expense,
      profit: data.revenue - data.expense,
    }));

    return {
      totalRevenue,
      totalExpense,
      netProfit: totalRevenue - totalExpense,
      summary,
    };
  }

  async getCashFlow(dateFrom?: string, dateTo?: string, companyId?: string) {
    const from = dateFrom
      ? new Date(dateFrom)
      : new Date(new Date().setMonth(new Date().getMonth() - 6));
    const to = dateTo ? new Date(dateTo) : new Date();

    const [payments, expenses, vendorPayments]: [any[], any[], any[]] = await Promise.all([
      this.prisma.customerPayment
        .findMany({
          where: {
            status: 'VERIFIED',
            createdAt: { gte: from, lte: to },
            ...(companyId && { customer: { companyId } }),
          },
          select: { amount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
      this.prisma.expense
        .findMany({
          where: {
            status: 'APPROVED',
            createdAt: { gte: from, lte: to },
            ...(companyId && { companyId }),
          },
          select: { amount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
      this.prisma.vendorPayment
        .findMany({
          where: {
            status: 'COMPLETED',
            createdAt: { gte: from, lte: to },
            ...(companyId && { companyId }),
          },
          select: { paidAmount: true, createdAt: true },
        })
        .catch(() => [] as any[]),
    ]);

    const totalIncoming: number = payments.reduce(
      (acc: number, p: any) => acc + Number(p.amount || 0),
      0,
    );
    const expenseSum: number = expenses.reduce(
      (acc: number, e: any) => acc + Number(e.amount || 0),
      0,
    );
    const vendorPaymentSum: number = vendorPayments.reduce(
      (acc: number, vp: any) => acc + Number(vp.paidAmount || vp.amount || 0),
      0,
    );
    const totalOutgoing: number = expenseSum + vendorPaymentSum;

    const monthMap = new Map<string, { incoming: number; outgoing: number }>();
    const getMonthKey = (d: Date) =>
      d.toLocaleString('en-US', { month: 'short', year: 'numeric' });

    payments.forEach((p: any) => {
      const k = getMonthKey(new Date(p.createdAt));
      const curr = monthMap.get(k) || { incoming: 0, outgoing: 0 };
      curr.incoming += Number(p.amount || 0);
      monthMap.set(k, curr);
    });

    expenses.forEach((e: any) => {
      const k = getMonthKey(new Date(e.createdAt));
      const curr = monthMap.get(k) || { incoming: 0, outgoing: 0 };
      curr.outgoing += Number(e.amount || 0);
      monthMap.set(k, curr);
    });

    vendorPayments.forEach((vp: any) => {
      const k = getMonthKey(new Date(vp.createdAt));
      const curr = monthMap.get(k) || { incoming: 0, outgoing: 0 };
      curr.outgoing += Number(vp.paidAmount || vp.amount || 0);
      monthMap.set(k, curr);
    });

    const summary = Array.from(monthMap.entries()).map(([month, data]) => ({
      month,
      incoming: data.incoming,
      outgoing: data.outgoing,
      net: data.incoming - data.outgoing,
    }));

    return {
      totalIncoming,
      totalOutgoing,
      netCashFlow: totalIncoming - totalOutgoing,
      summary,
    };
  }

  async getArInvoices(query: any) {
    const limit = Math.max(1, Math.min(2000, Number(query?.limit) || 1000));
    const where: any = {};
    if (query?.quarter && query.quarter !== 'ALL') {
      where.quarter = query.quarter;
    }
    if (query?.entity && query.entity !== 'ALL') {
      where.entity = query.entity;
    }

    const invoices = await (this.prisma as any).backOfficeArInvoice.findMany({
      where,
      orderBy: { invoiceDate: 'desc' },
      take: limit,
    });

    return invoices.map((r: any) => ({
      id: r.id,
      srNo: r.srNo,
      invoiceNumber: r.invoiceNumber,
      invoiceNo: r.invoiceNumber,
      invoiceDate: r.invoiceDate,
      basicAmount: Number(r.basicAmount || 0),
      invoiceAmount: Number(r.invoiceAmount || 0),
      companyName: r.companyName,
      salesPerson: r.salesPerson,
      salesType: r.salesType,
      paymentTermDays: r.paymentTermDays,
      dueDate: r.dueDate,
      status: r.status,
      amtRcvd: Number(r.amtRcvd || 0),
      amtRcvdDate: r.amtRcvdDate,
      completePaymentDate: r.completePaymentDate,
      outstanding: Number(r.outstanding || 0),
      quarter: r.quarter,
      ageingDays: Number(r.ageingDays || 0),
      ageingBucket: r.ageingBucket,
      remarks: r.remarks,
      entity: r.entity,
    }));
  }

  async getAgingReport(query: any = {}) {
    const invoices = await this.getArInvoices({ ...query, limit: 2000 });
    const summary: Record<string, { total: number; count: number }> = {
      '0-30 Days': { total: 0, count: 0 },
      '31-60 Days': { total: 0, count: 0 },
      '61-90 Days': { total: 0, count: 0 },
      '90+ Days': { total: 0, count: 0 },
    };

    const details = invoices
      .filter((inv: any) => Number(inv.outstanding || 0) > 0)
      .map((inv: any) => {
        const days = Math.max(0, Number(inv.ageingDays || 0));
        const bucket =
          days <= 30
            ? '0-30 Days'
            : days <= 60
              ? '31-60 Days'
              : days <= 90
                ? '61-90 Days'
                : '90+ Days';
        const balanceDue = Number(inv.outstanding || 0);
        summary[bucket].total += balanceDue;
        summary[bucket].count += 1;
        return {
          customer_name: inv.companyName || 'Customer',
          invoice_number: inv.invoiceNumber || inv.invoiceNo || inv.id,
          invoice_date: inv.invoiceDate,
          due_date: inv.dueDate || inv.invoiceDate,
          days_overdue: days,
          balance_due: balanceDue,
          aging_bucket: bucket,
        };
      });

    return {
      success: true,
      data: {
        summary,
        details,
      },
    };
  }
}
