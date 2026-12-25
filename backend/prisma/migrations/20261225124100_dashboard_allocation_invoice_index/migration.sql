CREATE INDEX CONCURRENTLY IF NOT EXISTS "PaymentAllocation_invoice_date_idx"
ON "PaymentAllocation" ("invoiceId", "createdAt");
