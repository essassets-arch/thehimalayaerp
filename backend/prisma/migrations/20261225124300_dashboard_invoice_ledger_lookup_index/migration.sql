CREATE INDEX CONCURRENTLY IF NOT EXISTS "CustomerLedger_dashboard_invoice_events_idx"
ON "CustomerLedger" ("referenceId", "createdAt")
WHERE "referenceType" = 'SalesInvoice' AND "type" IN ('INVOICE', 'REVERSAL');
