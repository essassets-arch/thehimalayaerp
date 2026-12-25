CREATE INDEX CONCURRENTLY IF NOT EXISTS "CustomerPayment_dashboard_received_date_idx"
ON "CustomerPayment" ("receivedAt", "customerId");
