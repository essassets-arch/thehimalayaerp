import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '@prisma/client';
import { isRestrictedRole } from '../../common/utils/rbac.util';

@Injectable()
export class SalesReportsService {
  constructor(private prisma: PrismaService) {}

  private resolveDateRange(dateFrom?: string, dateTo?: string) {
    const now = new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setMonth(defaultFrom.getMonth() - 6);

    const from = dateFrom ? new Date(dateFrom) : defaultFrom;
    const to = dateTo ? new Date(dateTo) : now;

    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid date_from or date_to parameter');
    }

    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }

  async getSalesSummary(
    dateFrom?: string,
    dateTo?: string,
    userId?: string,
    role?: string,
    companyId?: string,
  ) {
    const { from, to } = this.resolveDateRange(dateFrom, dateTo);

    const userFilter =
      isRestrictedRole(role) && userId
        ? Prisma.sql`AND o."createdById" = ${userId}`
        : Prisma.empty;

    const companyFilter = companyId
      ? Prisma.sql`AND c."companyId" = ${companyId}`
      : Prisma.empty;

    const result = await this.prisma.$queryRaw`
      SELECT
        TO_CHAR(o."orderDate", 'YYYY-MM') as month,
        COUNT(o.id)::int as order_count,
        COUNT(DISTINCT o."customerId")::int as unique_customers,
        COALESCE(SUM(o."totalAmount"), 0)::numeric as total_revenue,
        COALESCE(AVG(o."totalAmount"), 0)::numeric as avg_order_value,
        COALESCE(SUM(CASE WHEN o.status = 'COMPLETED' THEN o."totalAmount" ELSE 0 END), 0)::numeric as closed_revenue,
        COALESCE(SUM(CASE WHEN o.status NOT IN ('COMPLETED', 'CANCELLED', 'DRAFT') THEN o."totalAmount" ELSE 0 END), 0)::numeric as pending_revenue,
        COALESCE(SUM(CASE WHEN o.status = 'CANCELLED' THEN o."totalAmount" ELSE 0 END), 0)::numeric as cancelled_revenue
      FROM "SalesOrder" o
      JOIN "Customer" c ON o."customerId" = c.id
      WHERE o."deletedAt" IS NULL
        AND c."deletedAt" IS NULL
        AND o."orderDate" >= ${from}
        AND o."orderDate" <= ${to}
        ${userFilter}
        ${companyFilter}
      GROUP BY TO_CHAR(o."orderDate", 'YYYY-MM')
      ORDER BY month DESC
    `;

    return result;
  }

  async getTopProducts(
    dateFrom?: string,
    dateTo?: string,
    limit = 10,
    userId?: string,
    role?: string,
    companyId?: string,
  ) {
    const { from, to } = this.resolveDateRange(dateFrom, dateTo);
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 10)));

    const userFilter =
      isRestrictedRole(role) && userId
        ? Prisma.sql`AND o."createdById" = ${userId}`
        : Prisma.empty;

    const companyFilter = companyId
      ? Prisma.sql`AND c."companyId" = ${companyId}`
      : Prisma.empty;

    const result = await this.prisma.$queryRaw`
      SELECT 
        p.id,
        p.name as product_name,
        p.sku as product_code,
        p.unit as unit_of_measure,
        COALESCE(SUM(i."orderedQuantity"), 0)::numeric as total_quantity,
        COALESCE(SUM(i."lineTotal"), 0)::numeric as total_revenue
      FROM "SalesOrderItem" i
      JOIN "SalesOrder" o ON i."salesOrderId" = o.id
      JOIN "Customer" c ON o."customerId" = c.id
      JOIN "Product" p ON i."productId" = p.id
      WHERE o."deletedAt" IS NULL
        AND c."deletedAt" IS NULL
        AND o."orderDate" >= ${from}
        AND o."orderDate" <= ${to}
        ${userFilter}
        ${companyFilter}
      GROUP BY p.id, p.name, p.sku, p.unit
      ORDER BY total_revenue DESC
      LIMIT ${safeLimit}
    `;

    return result;
  }

  async getCustomerPerformance(
    dateFrom?: string,
    dateTo?: string,
    userId?: string,
    role?: string,
    companyId?: string,
  ) {
    const { from, to } = this.resolveDateRange(dateFrom, dateTo);

    const userFilter =
      isRestrictedRole(role) && userId
        ? Prisma.sql`AND o."createdById" = ${userId}`
        : Prisma.empty;

    const companyFilter = companyId
      ? Prisma.sql`AND c."companyId" = ${companyId}`
      : Prisma.empty;

    const result = await this.prisma.$queryRaw`
      SELECT 
        c.id,
        c."companyName" as customer_name,
        c."customerCode" as customer_code,
        c."billingAddress"->>'city' as city,
        c."billingAddress"->>'state' as state,
        c."gstin" as gstin,
        COUNT(o.id)::int as order_count,
        COUNT(CASE WHEN o.status = 'COMPLETED' THEN 1 END)::int as completed_orders,
        COALESCE(SUM(o."totalAmount"), 0)::numeric as total_spent,
        MAX(o."orderDate") as last_order_date
      FROM "SalesOrder" o
      JOIN "Customer" c ON o."customerId" = c.id
      WHERE o."deletedAt" IS NULL
        AND c."deletedAt" IS NULL
        AND o."orderDate" >= ${from}
        AND o."orderDate" <= ${to}
        ${userFilter}
        ${companyFilter}
      GROUP BY c.id, c."companyName", c."customerCode", c."billingAddress", c."gstin"
      ORDER BY total_spent DESC
      LIMIT 200
    `;

    return result;
  }
}
