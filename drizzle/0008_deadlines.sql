CREATE TABLE "escalations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"department_ids" uuid[] NOT NULL,
	"level" integer NOT NULL,
	"raised_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "escalations_level" CHECK ("escalations"."level" in (1, 2))
);
--> statement-breakpoint
ALTER TABLE "escalations" ADD CONSTRAINT "escalations_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "escalations_one_open" ON "escalations" USING btree ("key") WHERE "escalations"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "escalations_resolved_at_index" ON "escalations" USING btree ("resolved_at");