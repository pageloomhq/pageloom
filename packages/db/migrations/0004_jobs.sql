CREATE TABLE "generation_job" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text NOT NULL,
	"version_id" text NOT NULL,
	"output" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"records" integer NOT NULL,
	"done" integer DEFAULT 0 NOT NULL,
	"name_field" text,
	"file_name" text NOT NULL,
	"input_key" text,
	"file_key" text,
	"file_size" bigint,
	"pages" integer,
	"error" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "generation_job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_version_id_template_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."template_version"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "generation_job_tenant_idx" ON "generation_job" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "generation_job_template_idx" ON "generation_job" USING btree ("template_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "generation_job" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "generation_job" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_output_check" CHECK ("output" IN ('zip', 'merged'));--> statement-breakpoint
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed'));
