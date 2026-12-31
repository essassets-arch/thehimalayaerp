import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';

export const dashboardOrderStatuses = [
  'CONFIRMED',
  'SENT_TO_PLANT',
  'SENT_TO_PLANT_HEAD',
  'PLANT_APPROVED',
  'READY_FOR_PRODUCTION',
  'IN_PRODUCTION',
  'READY_FOR_DISPATCH',
  'COMPLETED',
] as const;

const eligiblePayments = Prisma.sql`('VERIFIED', 'PARTIALLY_ALLOCATED', 'ALLOCATED')`;
const eligibleInvoices = Prisma.sql`('POSTED', 'PARTIALLY_PAID', 'PAID')`;

// Prisma Date parameters bind as timestamptz. The ERP's DateTime columns are
// timestamp without time zone storing UTC, so normalize the parameter explicitly.
const utcTimestamp = (date: Date) =>
  Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;

export interface DashboardRange {
  from: Date;
  to: Date;
}

interface DashboardFinance {
  totalSales: number;
  invoicedOrders: number;
  hasPostedInvoiceHistory: boolean;
  previousSales: number;
  paymentReceived: number;
  outstanding: number;
  overdue: number;
  pendingInvoices: number;
  debtorCustomers: number;
  aging: Array<{ bucket: number; amount: number; count: number }>;
  dailySales: Array<{ date: string; total: number; count: number }>;
  monthlySales: Array<{ month: string; total: number }>;
  monthlyPayments: Array<{ month: string; total: number }>;
  monthlyBalances: Array<{ month: string; total: number }>;
}

export async function getDashboardFinance(
  prisma: PrismaService,
  range: DashboardRange,
  previous: DashboardRange,
  daily: DashboardRange,
  trend: DashboardRange,
  chart: DashboardRange,
  asOf: Date,
  branchId?: string,
) {
  const branch = branchId
    ? Prisma.sql`AND c."branchId" = ${branchId}`
    : Prisma.empty;
  const [rollup] = await prisma.$queryRaw<DashboardFinance[]>`
    WITH ledger_events AS MATERIALIZED (
      SELECT "referenceId",
             MIN("createdAt") FILTER (WHERE type = 'INVOICE') AS posted_at,
             MIN("createdAt") FILTER (WHERE type = 'REVERSAL') AS reversed_at
      FROM "CustomerLedger"
      WHERE "referenceType" = 'SalesInvoice' AND type IN ('INVOICE', 'REVERSAL')
      GROUP BY "referenceId"
    ), invoices AS (
      SELECT i.id, i."salesOrderId", sale."customerId", i."totalAmount", i.status,
             COALESCE(events.posted_at, i."createdAt") AS posted_at, events.reversed_at,
             COALESCE(sale."paymentDueDate", COALESCE(events.posted_at, i."createdAt") +
               make_interval(days => COALESCE(sale."paymentTermsDays", sale."paymentTermDays", 30))) AS due_at
      FROM "SalesInvoice" i
      LEFT JOIN ledger_events events ON events."referenceId" = i.id
      -- Anchor the lookup to one order per invoice. This prevents repeated scans of
      -- the entire invoice table when branch cardinality estimates are low.
      JOIN LATERAL (
        SELECT o."customerId", o."paymentDueDate", o."paymentTermsDays", o."paymentTermDays"
        FROM "SalesOrder" o
        WHERE o.id = i."salesOrderId" AND o."deletedAt" IS NULL
        LIMIT 1
      ) sale ON true
      JOIN "Customer" c ON c.id = sale."customerId"
      WHERE (i.status IN ${eligibleInvoices} OR (events.posted_at IS NOT NULL AND events.reversed_at IS NOT NULL))
        ${branch}
    ), invoice_scope AS MATERIALIZED (
      SELECT * FROM invoices
      WHERE posted_at <= ${utcTimestamp(new Date(Math.max(asOf.getTime(), daily.to.getTime(), chart.to.getTime())))}
    ), open_invoices AS MATERIALIZED (
      SELECT i."customerId", i.due_at, i.posted_at,
             GREATEST(0, i."totalAmount" - COALESCE(p.paid, 0)) AS balance,
             GREATEST(0, (${utcTimestamp(asOf)} + interval '5 hours 30 minutes')::date -
                         (i.posted_at + interval '5 hours 30 minutes')::date) AS age_days
      FROM invoice_scope i
      LEFT JOIN LATERAL (
        SELECT SUM(a.amount) AS paid
        FROM "PaymentAllocation" a
        JOIN "CustomerPayment" p ON p.id = a."paymentId"
        WHERE a."invoiceId" = i.id AND a."createdAt" <= ${utcTimestamp(asOf)}
          AND (p.status IN ${eligiblePayments}
            OR (p.status = 'BOUNCED' AND p."verifiedAt" IS NOT NULL AND p."rejectedAt" > ${utcTimestamp(asOf)}))
          AND (p."verifiedAt" IS NULL OR p."verifiedAt" <= ${utcTimestamp(asOf)})
          AND p."receivedAt" <= ${utcTimestamp(asOf)}
      ) p ON true
      WHERE i.posted_at <= ${utcTimestamp(asOf)} AND (i.reversed_at IS NULL OR i.reversed_at > ${utcTimestamp(asOf)}) AND i."totalAmount" > COALESCE(p.paid, 0)
        -- Some older PAID invoices predate allocation records. Honor their paid status.
        AND (i.status <> 'PAID' OR EXISTS (
          SELECT 1 FROM "PaymentAllocation" a WHERE a."invoiceId" = i.id
        ))
    ), invoice_totals AS (
      SELECT COALESCE(SUM("totalAmount") FILTER (WHERE posted_at BETWEEN ${utcTimestamp(range.from)} AND ${utcTimestamp(asOf)} AND (reversed_at IS NULL OR reversed_at > ${utcTimestamp(asOf)})), 0) AS sales,
             COUNT(DISTINCT "salesOrderId") FILTER (WHERE posted_at BETWEEN ${utcTimestamp(range.from)} AND ${utcTimestamp(asOf)} AND (reversed_at IS NULL OR reversed_at > ${utcTimestamp(asOf)})) AS orders,
             COALESCE(SUM("totalAmount") FILTER (WHERE posted_at BETWEEN ${utcTimestamp(previous.from)} AND ${utcTimestamp(previous.to)} AND (reversed_at IS NULL OR reversed_at > ${utcTimestamp(previous.to)})), 0) AS previous_sales
      FROM invoice_scope
    ), payment_scope AS MATERIALIZED (
      SELECT p."receivedAt", p.amount, p."verifiedAt",
             CASE WHEN p.status = 'BOUNCED' THEN p."rejectedAt" END AS bounced_at
      FROM "CustomerPayment" p JOIN "Customer" c ON c.id = p."customerId"
      WHERE (p.status IN ${eligiblePayments}
             OR (p.status = 'BOUNCED' AND p."verifiedAt" IS NOT NULL AND p."rejectedAt" IS NOT NULL)) ${branch}
        AND p."receivedAt" BETWEEN ${utcTimestamp(range.from < chart.from ? range.from : chart.from)}
                               AND ${utcTimestamp(asOf > chart.to ? asOf : chart.to)}
    )
    SELECT sales AS "totalSales", orders AS "invoicedOrders", previous_sales AS "previousSales",
      EXISTS (SELECT 1 FROM invoice_scope WHERE posted_at <= ${utcTimestamp(asOf)}) AS "hasPostedInvoiceHistory",
      (SELECT COALESCE(SUM(amount), 0) FROM payment_scope
       WHERE "receivedAt" BETWEEN ${utcTimestamp(range.from)} AND ${utcTimestamp(asOf)}
         AND ("verifiedAt" IS NULL OR "verifiedAt" <= ${utcTimestamp(asOf)})
         AND (bounced_at IS NULL OR bounced_at > ${utcTimestamp(asOf)})) AS "paymentReceived",
      (SELECT COALESCE(SUM(balance), 0) FROM open_invoices) AS outstanding,
      (SELECT COALESCE(SUM(balance) FILTER (WHERE due_at < ${utcTimestamp(asOf)}), 0) FROM open_invoices) AS overdue,
      (SELECT COUNT(*) FROM open_invoices) AS "pendingInvoices",
      (SELECT COUNT(DISTINCT "customerId") FROM open_invoices) AS "debtorCustomers",
      COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM (
        SELECT LEAST(3, GREATEST(0, (age_days - 1) / 30)) AS bucket, SUM(balance) AS amount, COUNT(*) AS count
        FROM open_invoices GROUP BY 1
      ) a), '[]') AS aging,
      COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM (
        SELECT to_char(posted_at + interval '5 hours 30 minutes', 'YYYY-MM-DD') AS date,
               SUM("totalAmount") AS total, COUNT(DISTINCT "salesOrderId") AS count
        FROM invoice_scope
        WHERE (posted_at BETWEEN ${utcTimestamp(daily.from)} AND ${utcTimestamp(daily.to)}
           OR posted_at BETWEEN ${utcTimestamp(trend.from)} AND ${utcTimestamp(trend.to)})
          AND (reversed_at IS NULL OR reversed_at >= date_trunc('day', posted_at + interval '5 hours 30 minutes')
                                              + interval '1 day' - interval '5 hours 30 minutes')
        GROUP BY 1
      ) d), '[]') AS "dailySales",
      COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM (
        SELECT to_char(posted_at + interval '5 hours 30 minutes', 'YYYY-MM') AS month, SUM("totalAmount") AS total
        FROM invoice_scope WHERE posted_at BETWEEN ${utcTimestamp(chart.from)} AND ${utcTimestamp(chart.to)}
          AND (reversed_at IS NULL OR reversed_at >= date_trunc('month', posted_at + interval '5 hours 30 minutes')
                                                + interval '1 month' - interval '5 hours 30 minutes')
        GROUP BY 1
      ) m), '[]') AS "monthlySales",
      COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM (
        SELECT to_char("receivedAt" + interval '5 hours 30 minutes', 'YYYY-MM') AS month, SUM(amount) AS total
        FROM payment_scope WHERE "receivedAt" BETWEEN ${utcTimestamp(chart.from)} AND ${utcTimestamp(chart.to)}
          AND (bounced_at IS NULL OR bounced_at > ${utcTimestamp(chart.to)})
        GROUP BY 1
      ) m), '[]') AS "monthlyPayments",
      COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM (
        SELECT to_char(posted_at + interval '5 hours 30 minutes', 'YYYY-MM') AS month, SUM(balance) AS total
        FROM open_invoices WHERE posted_at BETWEEN ${utcTimestamp(chart.from)} AND ${utcTimestamp(chart.to)} GROUP BY 1
      ) m), '[]') AS "monthlyBalances"
    FROM invoice_totals
  `;

  return rollup;
}

interface DashboardProfitabilityOrder {
  id: string;
  cust: string;
  prod: string;
  qty: number;
  sales: number;
  directCost: number;
}

interface DashboardOrders {
  pending: number;
  urgent: number;
  awaitingDispatch: number;
  bookedOrderCount: bigint;
  totalBooked: number;
  customers: Array<{
    customerId: string;
    name: string;
    salesValue: number;
    orderCount: number;
  }>;
  products: Array<{ name: string; total: number }>;
  profitability: Record<string, DashboardProfitabilityOrder[]>;
}

export async function getDashboardOrderRollup(
  prisma: PrismaService,
  { from, to }: DashboardRange,
  branchId?: string,
) {
  const branch = branchId
    ? Prisma.sql`AND c."branchId" = ${branchId}`
    : Prisma.empty;
  const statuses = Prisma.join(
    dashboardOrderStatuses.map(
      (status) => Prisma.sql`${status}::"SalesOrderStatus"`,
    ),
  );
  const [rollup] = await prisma.$queryRaw<DashboardOrders[]>`
    WITH booked AS MATERIALIZED (
      SELECT o.id, o."orderDate", o."orderNumber", o."customerId", c."companyName", o.status,
             o.remarks, o."deliveryTerms", o."totalAmount", o."freightAmount"
      FROM "SalesOrder" o JOIN "Customer" c ON c.id = o."customerId"
      WHERE o."deletedAt" IS NULL AND o.status IN (${statuses}) ${branch}
        AND o."orderDate" BETWEEN ${utcTimestamp(from)} AND ${utcTimestamp(to)}
    ), ranked_sample AS MATERIALIZED (
      SELECT tab.name, choice.*
      FROM (VALUES ('All'), ('Most Profitable'), ('Loss-Making'), ('High Transport')) tab(name)
      CROSS JOIN LATERAL (
        SELECT b.id, b."orderDate", b."orderNumber", b."companyName", b."totalAmount", b."freightAmount"
        FROM booked b
        WHERE CASE tab.name
          WHEN 'Most Profitable' THEN b."totalAmount" > 0 AND b."totalAmount" - b."freightAmount" >= b."totalAmount" * 0.30
          WHEN 'Loss-Making' THEN b."totalAmount" < b."freightAmount"
          WHEN 'High Transport' THEN b."freightAmount" > 10000
          ELSE true
        END
        ORDER BY b."orderDate" DESC, b.id DESC LIMIT 15
      ) choice
    ), sample_lines AS (
      SELECT item."salesOrderId", SUM(item."orderedQuantity") AS qty,
             (ARRAY_AGG(item."productNameSnapshot" ORDER BY item."createdAt", item.id))[1] AS product
      FROM "SalesOrderItem" item JOIN (SELECT DISTINCT id FROM ranked_sample) ids ON ids.id = item."salesOrderId"
      GROUP BY item."salesOrderId"
    )
    SELECT COUNT(*) FILTER (WHERE status <> 'COMPLETED') AS pending,
           COUNT(*) FILTER (WHERE status <> 'COMPLETED'
             AND (remarks ILIKE '%urgent%' OR "deliveryTerms" ILIKE '%urgent%')) AS urgent,
           COUNT(*) FILTER (WHERE status = 'READY_FOR_DISPATCH') AS "awaitingDispatch",
           COUNT(*) AS "bookedOrderCount",
           COALESCE(SUM("totalAmount"), 0) AS "totalBooked",
           COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c."salesValue" DESC, c."customerId") FROM (
             SELECT "customerId", "companyName" AS name, SUM("totalAmount") AS "salesValue", COUNT(*) AS "orderCount"
             FROM booked GROUP BY "customerId", "companyName" ORDER BY "salesValue" DESC, "customerId" LIMIT 5
           ) c), '[]') AS customers,
           COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.total DESC, p.name) FROM (
             SELECT COALESCE(NULLIF(item."productNameSnapshot", ''), p.name) AS name, SUM(item."lineTotal") AS total
             FROM booked b
             -- Keep the line lookup keyed by order in generic prepared plans.
             CROSS JOIN LATERAL (
               SELECT "productId", "productNameSnapshot", "lineTotal"
               FROM "SalesOrderItem" WHERE "salesOrderId" = b.id OFFSET 0
             ) item
             JOIN "Product" p ON p.id = item."productId"
             GROUP BY 1 ORDER BY total DESC, name LIMIT 5
           ) p), '[]') AS products,
           COALESCE((SELECT jsonb_object_agg(name, rows) FROM (
             SELECT sample.name, jsonb_agg(jsonb_build_object(
               'id', sample."orderNumber", 'cust', sample."companyName",
               'prod', COALESCE(line.product, 'Standard Product'), 'qty', COALESCE(line.qty, 0),
               'sales', sample."totalAmount", 'directCost', sample."freightAmount"
             ) ORDER BY sample."orderDate" DESC, sample.id DESC) AS rows
             FROM ranked_sample sample LEFT JOIN sample_lines line ON line."salesOrderId" = sample.id
             GROUP BY sample.name
           ) grouped), '{}') AS profitability
    FROM booked
  `;

  return rollup;
}

interface DispatchRollup {
  date: string;
  count: bigint;
  freight: Prisma.Decimal;
  quantity: Prisma.Decimal;
}

export function getDashboardDispatchRollup(
  prisma: PrismaService,
  selected: DashboardRange,
  daily: DashboardRange,
  trend: DashboardRange,
  branchId?: string,
) {
  const branch = branchId
    ? Prisma.sql`AND c."branchId" = ${branchId}`
    : Prisma.empty;
  return prisma.$queryRaw<DispatchRollup[]>`
    SELECT to_char(COALESCE(d."dispatchedAt", d."createdAt") + interval '5 hours 30 minutes', 'YYYY-MM-DD') AS date,
           COUNT(*) AS count, COALESCE(SUM(d."freightAmount"), 0) AS freight,
           COALESCE(SUM(COALESCE(line.quantity, d."deliveredQuantity", 0)), 0) AS quantity
    FROM "Dispatch" d
    JOIN "SalesOrder" o ON o.id = d."salesOrderId"
    JOIN "Customer" c ON c.id = o."customerId"
    LEFT JOIN LATERAL (SELECT SUM(di.quantity) AS quantity FROM "DispatchItem" di WHERE di."dispatchId" = d.id) line ON true
    WHERE o."deletedAt" IS NULL ${branch}
      AND d.status IN ('DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'POD_RECEIVED', 'DISPATCH_CLOSED')
      AND (COALESCE(d."dispatchedAt", d."createdAt") BETWEEN ${utcTimestamp(selected.from)} AND ${utcTimestamp(selected.to)}
        OR COALESCE(d."dispatchedAt", d."createdAt") BETWEEN ${utcTimestamp(daily.from)} AND ${utcTimestamp(daily.to)}
        OR COALESCE(d."dispatchedAt", d."createdAt") BETWEEN ${utcTimestamp(trend.from)} AND ${utcTimestamp(trend.to)})
    GROUP BY 1
  `;
}

interface ExpenseRollup {
  month: string;
  inPeriod: boolean;
  expenseName: string;
  employeeId: string | null;
  amount: Prisma.Decimal;
}

export function getDashboardExpenseRollup(
  prisma: PrismaService,
  selected: DashboardRange,
  chart: DashboardRange,
) {
  const from = selected.from < chart.from ? selected.from : chart.from;
  const to = selected.to > chart.to ? selected.to : chart.to;
  return prisma.$queryRaw<ExpenseRollup[]>`
    SELECT to_char("expenseDate" + interval '5 hours 30 minutes', 'YYYY-MM') AS month,
           "expenseDate" BETWEEN ${utcTimestamp(selected.from)} AND ${utcTimestamp(selected.to)} AS "inPeriod",
           "expenseName", "employeeId", SUM(amount) AS amount
    FROM (
      SELECT "expenseDate", "expenseName", "employeeId", amount FROM "Expense"
      WHERE status = 'APPROVED' AND "expenseDate" BETWEEN ${utcTimestamp(from)} AND ${utcTimestamp(to)}
      UNION ALL
      SELECT "expenseDate", "expenseName", "employeeId", amount FROM "ExpenseClaim"
      WHERE status = 'FINANCE_PROCESSED' AND "expenseDate" BETWEEN ${utcTimestamp(from)} AND ${utcTimestamp(to)}
      UNION ALL
      SELECT f."expenseDate", c.name, NULL, f.amount
      FROM finance_expenses f JOIN finance_expense_categories c ON c.id = f."categoryId"
      WHERE f.status = 'RECORDED' AND f."expenseDate" BETWEEN ${utcTimestamp(from)} AND ${utcTimestamp(to)}
    ) posted_expenses
    GROUP BY 1, 2, 3, 4
  `;
}

interface RawMovementRollup {
  rawMaterialId: string;
  type: string;
  quantity: Prisma.Decimal;
}

export function getDashboardRawMovements(prisma: PrismaService) {
  return prisma.$queryRaw<RawMovementRollup[]>`
    WITH materials AS MATERIALIZED (
      SELECT id, "companyId", sku FROM "RawMaterial" WHERE "isActive" AND "minimumStock" > 0
    )
    SELECT material_id AS "rawMaterialId", type, SUM(quantity) AS quantity
    FROM (
      SELECT m.id AS material_id, t.type, t.quantity
      FROM materials m JOIN "InventoryTransaction" t ON t."companyId" = m."companyId" AND t."rawMaterialId" = m.id
      UNION ALL
      SELECT m.id AS material_id, t.type, t.quantity
      FROM materials m JOIN "Product" p ON p."companyId" = m."companyId" AND (p.id = m.id OR p.sku = m.sku)
      JOIN "InventoryTransaction" t ON t."companyId" = p."companyId" AND t."productId" = p.id
      WHERE t."rawMaterialId" IS NULL
    ) movements
    GROUP BY material_id, type
  `;
}

export function getDashboardProductionRollup(
  prisma: PrismaService,
  { from, to }: DashboardRange,
) {
  return prisma.$queryRaw<Array<{ date: string; quantity: bigint }>>`
    SELECT to_char("reportDate" + interval '5 hours 30 minutes', 'YYYY-MM-DD') AS date,
           SUM(CASE WHEN "totalSets" <> 0 THEN "totalSets" ELSE "totalCovers" END) AS quantity
    FROM "ProductionDailyReport"
    WHERE status = 'APPROVED' AND "reportDate" BETWEEN ${utcTimestamp(from)} AND ${utcTimestamp(to)}
    GROUP BY 1
  `;
}

export function getDashboardFinishedStock(prisma: PrismaService) {
  return prisma.$queryRaw<
    Array<{
      name: string;
      unit: string;
      minimumStock: Prisma.Decimal;
      stock: Prisma.Decimal;
    }>
  >`
    SELECT p.name, p.unit, p."minimumStock", COALESCE(SUM(f."availableQuantity"), 0) AS stock
    FROM "Product" p
    LEFT JOIN "FinishedGoods" f ON f."productId" = p.id
    WHERE p."isActive" AND p."minimumStock" > 0
      AND COALESCE(p.type, '') <> 'RAW_MATERIAL' AND COALESCE(p."productType", '') NOT IN ('RAW_MATERIAL', 'HARDWARE')
      AND NOT EXISTS (
        SELECT 1 FROM "RawMaterial" r WHERE r."companyId" = p."companyId" AND (r.id = p.id OR r.sku = p.sku)
      )
    GROUP BY p.id
  `;
}
