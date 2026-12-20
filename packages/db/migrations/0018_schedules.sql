CREATE TABLE "schedule" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"template_id" text NOT NULL,
	"environment" text NOT NULL,
	"cron" text NOT NULL,
	"time_zone" text NOT NULL,
	"source" text NOT NULL,
	"records" text,
	"url" text,
	"sheet" text,
	"mapping" jsonb,
	"group_by" integer,
	"output" text NOT NULL,
	"name_field" text,
	"file_name" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_job_id" text,
	"last_error" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "schedule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_due_idx" ON "schedule" USING btree ("tenant_id","next_run_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "schedule" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "schedule" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_values_check" CHECK ("environment" IN ('production', 'staging') AND "source" IN ('records', 'url') AND "output" IN ('zip', 'merged') AND (("source" = 'records' AND "records" IS NOT NULL) OR ("source" = 'url' AND "url" IS NOT NULL)));
