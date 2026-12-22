ALTER TABLE "deals" ADD COLUMN "is_renewal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "monthly_reports" ADD COLUMN "return_note" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "renewal_note" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "renewal_at" timestamp with time zone;