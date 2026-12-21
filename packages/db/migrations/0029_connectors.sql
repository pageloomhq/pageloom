CREATE TABLE "data_connector" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"config" jsonb NOT NULL,
	"secret" text,
	"last_error" jsonb,
	"last_read_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "data_connector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "schedule" ADD COLUMN "connector_id" text;--> statement-breakpoint
ALTER TABLE "data_connector" ADD CONSTRAINT "data_connector_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_connector" ADD CONSTRAINT "data_connector_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_connector_tenant_idx" ON "data_connector" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_connector_id_data_connector_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."data_connector"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "data_connector" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "data_connector" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A schedule's third source: a data connector read at each run (adr/0223).
ALTER TABLE "schedule" DROP CONSTRAINT "schedule_values_check";--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_values_check" CHECK ("environment" IN ('production', 'staging') AND "source" IN ('records', 'url', 'connector') AND "output" IN ('zip', 'merged') AND (("source" = 'records' AND "records" IS NOT NULL) OR ("source" = 'url' AND "url" IS NOT NULL) OR ("source" = 'connector' AND "connector_id" IS NOT NULL)));
