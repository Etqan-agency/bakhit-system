CREATE INDEX "web_leads_customer_id_received_at_index" ON "web_leads" USING btree ("customer_id","received_at" DESC NULLS LAST);--> statement-breakpoint
-- A subscription is now written the moment the deal is won. Deals won before that get theirs here, still without dates.
INSERT INTO "subscriptions" ("customer_id", "plan_id", "value", "paid_on", "created_at")
SELECT d."customer_id", d."plan_id", d."value", d."paid_on", d."closed_at"
FROM "deals" d
JOIN "plans" p ON p."id" = d."plan_id" AND p."months" IS NOT NULL
WHERE d."column" = 'won' AND d."value" IS NOT NULL AND d."paid_on" IS NOT NULL AND d."closed_at" IS NOT NULL
	AND NOT EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."customer_id" = d."customer_id");
