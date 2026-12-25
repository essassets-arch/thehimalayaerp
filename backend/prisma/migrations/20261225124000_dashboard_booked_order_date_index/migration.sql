CREATE INDEX CONCURRENTLY IF NOT EXISTS "SalesOrder_dashboard_booked_date_idx"
ON "SalesOrder" ("orderDate" DESC, "id" DESC)
WHERE "deletedAt" IS NULL;
