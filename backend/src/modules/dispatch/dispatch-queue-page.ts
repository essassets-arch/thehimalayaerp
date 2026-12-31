import { Prisma } from '@prisma/client';

export type DispatchQueueView = 'pending' | 'remaining';

export interface DispatchQueuePage {
  orderIds: string[];
  total: number;
  pending: number;
  remaining: number;
  remainingQuantity: Prisma.Decimal;
}

interface QueuePageOptions {
  companyId: string;
  category: 'D1' | 'D2' | null;
  isSuperAdmin: boolean;
  view?: DispatchQueueView;
  search?: string;
  page: number;
  limit: number;
}

const d2Categories = ['D2', 'DISPATCH 2', 'DISPATCH_2', 'CATEGORY 2', 'CATEGORY_2', 'CAT 2', 'CAT_2', '2'];
const tradingName = '(MOULDED|COVER[- ]?BLOCK|HUME PIPE|RCC PIPE|TRADING|FRC)';
const tradingCode = String.raw`\m(CB|WCB|PCB|HTCB|DTCB|MCB|BTCB|FRC|FRCCP|FRCT|FRCSQRC|FRCRFRC|FRCSFSC|FRCROFROC|FRCGT|FRCTSOC|FRCTPEC|NP2|NP3|NP4)\M`;

// Mirrors isTradingProduct for the Product and SalesOrderItem fields supplied by the queue.
const trading = Prisma.sql`(
  COALESCE(p."isTrading", false)
  OR COALESCE(upper(btrim(p."dispatchCategory")) IN (${Prisma.join(d2Categories)}), false)
  OR COALESCE(upper(p."productType") = 'TRADING', false)
  OR concat_ws(' ', i."productNameSnapshot") ~* ${tradingName}
  OR concat_ws(' ', i."productNameSnapshot") ~* ${tradingCode}
  OR (
    upper(btrim(COALESCE(p."category", ''))) <> 'RAW MATERIAL'
    AND upper(btrim(COALESCE(p."productType", ''))) <> 'RAW_MATERIAL'
    AND (
      COALESCE(upper(btrim(p."productType")) = 'TRADING', false)
      OR concat_ws(' ', p."category") ~* '(COVER[- ]?BLOCK|FRC|PIPE|TRADING|MOULDED)'
      OR concat_ws(' ', p."name", p."sku") ~* ${tradingName}
      OR concat_ws(' ', p."name", p."sku", p."category") ~* ${tradingCode}
      OR concat_ws(' ', COALESCE(NULLIF(p."name", ''), i."productNameSnapshot"),
        COALESCE(NULLIF(p."sku", ''), i."productCodeSnapshot"), p."category") ~* ${tradingName}
      OR concat_ws(' ', COALESCE(NULLIF(p."name", ''), i."productNameSnapshot"),
        COALESCE(NULLIF(p."sku", ''), i."productCodeSnapshot"), p."category") ~* ${tradingCode}
    )
  )
)`;

export function dispatchQueuePageQuery(options: QueuePageOptions): Prisma.Sql {
  const { companyId, category, isSuperAdmin, view, page, limit } = options;
  const isD1 = category === 'D1';
  const isD2 = category === 'D2';
  const term = options.search?.trim().toLowerCase();
  const tokens = term?.split(/\s+/).filter(Boolean);
  const compactTerm = term?.replace(/[^a-z0-9]/g, '');
  const lastSegment = term?.includes('/') ? term.split('/').filter(Boolean).at(-1)?.trim() : undefined;
  const digits = term?.replace(/\D/g, '');
  const searchFilter = term && tokens?.length
    ? Prisma.sql`WHERE (
        (${Prisma.join(tokens.map((token) => Prisma.sql`strpos(search_text.haystack, ${token}) > 0`), ' AND ')})
        ${compactTerm ? Prisma.sql`OR strpos(regexp_replace(search_text.haystack, '[^a-z0-9]', '', 'g'), ${compactTerm}) > 0` : Prisma.empty}
        ${lastSegment && lastSegment.length >= 2
          ? Prisma.sql`OR strpos(lower(grouped.order_no), ${lastSegment}) > 0
                       OR strpos(search_text.work_refs, ${lastSegment}) > 0`
          : Prisma.empty}
        ${digits && digits.length >= 3
          ? Prisma.sql`OR strpos(regexp_replace(grouped.order_no, '[^0-9]', '', 'g'), ${digits}) > 0`
          : Prisma.empty}
      )`
    : Prisma.empty;
  const viewFilter = view === 'pending' ? Prisma.sql`WHERE NOT partial`
    : view === 'remaining' ? Prisma.sql`WHERE partial` : Prisma.empty;
  const selectedTotal = view === 'pending' ? Prisma.sql`stats.pending`
    : view === 'remaining' ? Prisma.sql`stats.remaining` : Prisma.sql`stats.total`;
  const orderBy = view
    ? Prisma.sql`COALESCE(NULLIF(regexp_replace(order_no, '[^0-9]', '', 'g'), '')::numeric, 0) DESC, order_no DESC, order_id DESC`
    : Prisma.sql`order_date DESC, order_no DESC, order_id DESC`;

  // Classify and deduplicate at line level before testing whether an order is pending or partial.
  // The service hydrates the returned order IDs with the existing queue mapping.
  return Prisma.sql`
    WITH allocation_lines AS (
      SELECT a.id AS source_id, so.id AS order_id, i.id AS item_id, i."productId" AS product_id,
        NULL::text AS work_id, NULL::text AS work_no, NULL::text AS plan_no,
        i."orderedQuantity" AS ordered, COALESCE(NULLIF(i."productNameSnapshot", ''), p.name) AS product_name,
        COALESCE(NULLIF(i."productCodeSnapshot", ''), p.sku) AS product_code
      FROM "SalesOrderAllocation" a
      JOIN "SalesOrder" so ON so.id = a."salesOrderId"
      JOIN "Customer" c ON c.id = so."customerId"
      JOIN "SalesOrderItem" i ON i.id = a."salesOrderItemId" AND i."salesOrderId" = so.id
      JOIN "Product" p ON p.id = i."productId"
      WHERE ${!isD2} AND a."allocationType" = 'FINISHED_GOODS_RESERVATION'
        AND a."reservedQuantity" > 0 AND c."companyId" = ${companyId}
        AND so.status IN ('READY_FOR_DISPATCH', 'COMPLETED')
        ${isD1 ? Prisma.sql`AND NOT ${trading}` : Prisma.empty}
    ),
    work_lines AS (
      SELECT DISTINCT ON (so.id, COALESCE(i.id, w.id))
        w.id AS source_id, so.id AS order_id, i.id AS item_id, i."productId" AS product_id,
        w.id AS work_id, w."workOrderNumber" AS work_no, pp."planNumber" AS plan_no,
        COALESCE(i."orderedQuantity", w.quantity) AS ordered,
        COALESCE(NULLIF(i."productNameSnapshot", ''), p.name, 'Finished Product') AS product_name,
        COALESCE(NULLIF(i."productCodeSnapshot", ''), p.sku, p."publicId") AS product_code
      FROM "WorkOrder" w
      JOIN "ProductionPlan" pp ON pp.id = w."productionPlanId"
      JOIN "SalesOrder" so ON so.id = pp."salesOrderId"
      JOIN "Customer" c ON c.id = so."customerId"
      LEFT JOIN "SalesOrderItem" i ON i.id = w."salesOrderItemId"
      LEFT JOIN "Product" p ON p.id = i."productId"
      LEFT JOIN "SalesOrder" item_order ON item_order.id = i."salesOrderId"
      LEFT JOIN "Customer" item_customer ON item_customer.id = item_order."customerId"
      WHERE ${!isD2} AND w."dispatchedAt" IS NULL
        AND (w.status = 'READY_FOR_DISPATCH' OR w."productionStatus" = 'READY_FOR_DISPATCH' OR w."sentToDispatchAt" IS NOT NULL)
        AND w.status::text NOT IN ('IN_PRODUCTION', 'CANCELLED')
        AND w."productionStatus"::text NOT IN ('IN_PRODUCTION', 'QC_FAILED', 'REWORK_IN_PROGRESS')
        AND (p."companyId" = ${companyId} OR item_customer."companyId" = ${companyId} OR c."companyId" = ${companyId})
        AND NOT EXISTS (SELECT 1 FROM allocation_lines a WHERE a.order_id = so.id AND a.item_id = i.id)
        ${isD1 ? Prisma.sql`AND NOT ${trading}` : Prisma.empty}
      ORDER BY so.id, COALESCE(i.id, w.id), w.id
    ),
    finished_lines AS (
      SELECT DISTINCT ON (so.id, COALESCE(i.id, w.id))
        fg.id AS source_id, so.id AS order_id, i.id AS item_id, p.id AS product_id,
        w.id AS work_id, w."workOrderNumber" AS work_no, pp."planNumber" AS plan_no,
        COALESCE(i."orderedQuantity", fg.quantity) AS ordered,
        COALESCE(p.name, 'Finished Product') AS product_name, COALESCE(p.sku, p."publicId") AS product_code
      FROM "FinishedGoods" fg
      JOIN "Product" p ON p.id = fg."productId"
      JOIN "WorkOrder" w ON w.id = fg."workOrderId"
      JOIN "ProductionPlan" pp ON pp.id = w."productionPlanId"
      JOIN "SalesOrder" so ON so.id = pp."salesOrderId"
      LEFT JOIN "SalesOrderItem" i ON i.id = w."salesOrderItemId"
      WHERE ${!isD2} AND fg.status = 'READY_FOR_DISPATCH' AND p."companyId" = ${companyId}
        AND NOT EXISTS (SELECT 1 FROM allocation_lines a WHERE a.order_id = so.id AND a.item_id = i.id)
        AND NOT EXISTS (SELECT 1 FROM work_lines wo WHERE wo.order_id = so.id AND (wo.work_id = w.id OR wo.item_id = i.id))
        ${isD1 ? Prisma.sql`AND NOT ${trading}` : Prisma.empty}
      ORDER BY so.id, COALESCE(i.id, w.id), fg.id
    ),
    factory_lines AS (
      SELECT * FROM allocation_lines UNION ALL
      SELECT * FROM work_lines UNION ALL
      SELECT * FROM finished_lines
    ),
    direct_lines AS (
      SELECT DISTINCT ON (so.id, i."productId")
        i.id AS source_id, so.id AS order_id, i.id AS item_id, i."productId" AS product_id,
        NULL::text AS work_id, NULL::text AS work_no, NULL::text AS plan_no,
        i."orderedQuantity" AS ordered,
        COALESCE(NULLIF(i."productNameSnapshot", ''), p.name, 'Trading Product') AS product_name,
        COALESCE(NULLIF(i."productCodeSnapshot", ''), p.sku) AS product_code
      FROM "SalesOrder" so
      JOIN "Customer" c ON c.id = so."customerId"
      JOIN "SalesOrderItem" i ON i."salesOrderId" = so.id
      JOIN "Product" p ON p.id = i."productId"
      WHERE so."deletedAt" IS NULL
        ${!isSuperAdmin && companyId ? Prisma.sql`AND c."companyId" = ${companyId}` : Prisma.empty}
        ${isD1
          ? Prisma.sql`
            AND so.status IN ('READY_FOR_DISPATCH', 'COMPLETED')
            AND NOT ${trading}
            AND NOT EXISTS (
              SELECT 1 FROM "WorkOrder" w
              LEFT JOIN "ProductionPlan" pp ON pp.id = w."productionPlanId"
              LEFT JOIN "SalesOrderItem" wi ON wi.id = w."salesOrderItemId"
              WHERE (pp."salesOrderId" = so.id OR wi."salesOrderId" = so.id)
                AND (w.status::text IN ('IN_PRODUCTION', 'STARTED', 'PARTIALLY_COMPLETED', 'PLANNED', 'READY', 'MATERIAL_PENDING')
                  OR w."productionStatus"::text IN ('IN_PRODUCTION', 'QC_FAILED', 'REWORK_IN_PROGRESS'))
            )`
          : Prisma.sql`
            AND (so.status::text NOT IN ('CANCELLED', 'LOST', 'DRAFT')
              ${isD2 ? Prisma.sql`OR (so.status = 'DRAFT' AND (so."quotationId" IS NOT NULL
                OR so."sourceQuotationId" IS NOT NULL OR so."confirmedAt" IS NOT NULL))` : Prisma.empty})
            AND (${trading} ${!isD2 ? Prisma.sql`OR so.status::text NOT IN ('IN_PRODUCTION',
              'READY_FOR_PRODUCTION', 'SENT_TO_PLANT', 'SENT_TO_PLANT_HEAD', 'PLANT_APPROVED',
              'PRODUCTION_PLANNED', 'DRAFT', 'PENDING_APPROVAL', 'CONFIRMED')` : Prisma.empty})`}
        AND NOT EXISTS (SELECT 1 FROM factory_lines f WHERE f.order_id = so.id AND (f.item_id = i.id OR f.product_id = i."productId"))
      ORDER BY so.id, i."productId", i.id
    ),
    queue_lines AS (
      SELECT * FROM factory_lines UNION ALL
      SELECT * FROM direct_lines
    ),
    dispatched AS (
      SELECT di."salesOrderItemId" AS item_id, sum(di.quantity) AS quantity
      FROM (SELECT DISTINCT item_id FROM queue_lines WHERE item_id IS NOT NULL) keys
      JOIN "DispatchItem" di ON di."salesOrderItemId" = keys.item_id
      JOIN "Dispatch" d ON d.id = di."dispatchId"
      WHERE d.status::text NOT IN ('CANCELLED', 'REJECTED')
      GROUP BY di."salesOrderItemId"
    ),
    grouped AS (
      SELECT q.order_id, so."orderNumber" AS order_no, so."orderDate" AS order_date,
        sum(COALESCE(d.quantity, 0)) > 0 AS partial,
        sum(q.ordered - COALESCE(d.quantity, 0)) AS remaining_quantity
        ${term ? Prisma.sql`, string_agg(concat_ws(' ', q.product_name, q.product_code, q.work_no, q.plan_no), ' ') AS items_search,
          string_agg(concat_ws(' ', q.work_no, q.plan_no), ' ') AS work_refs` : Prisma.empty}
      FROM queue_lines q
      JOIN "SalesOrder" so ON so.id = q.order_id
      LEFT JOIN dispatched d ON d.item_id = q.item_id
      WHERE q.ordered > COALESCE(d.quantity, 0)
      GROUP BY q.order_id, so.id
    ),
    filtered AS (
      SELECT grouped.* FROM grouped
      ${term ? Prisma.sql`
        JOIN "SalesOrder" so ON so.id = grouped.order_id
        JOIN "Customer" c ON c.id = so."customerId"
        LEFT JOIN "User" sales ON sales.id = so."salesExecutiveId"
        LEFT JOIN "Quotation" quotation ON quotation.id = so."quotationId"
        LEFT JOIN "Quotation" source ON source.id = so."sourceQuotationId"
        LEFT JOIN "Lead" lead ON lead.id = COALESCE(quotation."leadId", source."leadId")
        CROSS JOIN LATERAL (
          SELECT lower(concat_ws(' ', grouped.order_no, grouped.items_search, c."companyName",
            c."contactPerson", c."shippingAddress"::text, c."billingAddress"::text,
            so."shippingAddress"::text, so."billingAddress"::text, sales.name,
            lead."companyName", lead."groupName", lead."projectName", lead."gstName", lead."contactPerson")) AS haystack,
            lower(COALESCE(grouped.work_refs, '')) AS work_refs
        ) search_text
        ${searchFilter}` : Prisma.empty}
    ),
    stats AS (
      SELECT count(*)::int AS total,
        (count(*) FILTER (WHERE NOT partial))::int AS pending,
        (count(*) FILTER (WHERE partial))::int AS remaining,
        COALESCE(sum(remaining_quantity), 0) AS remaining_quantity
      FROM filtered
    )
    SELECT ${selectedTotal} AS total, stats.pending, stats.remaining,
      stats.remaining_quantity AS "remainingQuantity",
      ARRAY(SELECT order_id FROM filtered ${viewFilter}
        ORDER BY ${orderBy}
        OFFSET ((least(${page}::bigint, greatest(1, ceil(${selectedTotal}::numeric / ${limit}))) - 1) * ${limit})::bigint
        LIMIT ${limit}) AS "orderIds"
    FROM stats
  `;
}
