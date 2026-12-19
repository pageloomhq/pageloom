CREATE TABLE "rum_metric" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"value" double precision NOT NULL,
	"rating" text,
	"route" text NOT NULL,
	"device" text NOT NULL,
	"release" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rum_metric_name_idx" ON "rum_metric" USING btree ("name","created_at");--> statement-breakpoint
ALTER TABLE "rum_metric" ADD CONSTRAINT "rum_metric_device_check" CHECK ("device" IN ('desktop', 'tablet', 'phone'));--> statement-breakpoint
ALTER TABLE "rum_metric" ADD CONSTRAINT "rum_metric_rating_check" CHECK ("rating" IS NULL OR "rating" IN ('good', 'needs-improvement', 'poor'));--> statement-breakpoint
-- Rows are never changed; only the 90-day cleanup deletes them.
CREATE TRIGGER "rum_metric_no_update" BEFORE UPDATE ON "rum_metric" FOR EACH ROW EXECUTE FUNCTION "refuse_change"();
