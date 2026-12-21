CREATE TABLE "marketplace_listing" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"summary" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"publisher" text NOT NULL,
	"bundle_key" text NOT NULL,
	"preview_key" text NOT NULL,
	"status" text DEFAULT 'listed' NOT NULL,
	"installs" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketplace_listing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "marketplace_listing" ADD CONSTRAINT "marketplace_listing_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace_listing" ADD CONSTRAINT "marketplace_listing_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketplace_listing" ADD CONSTRAINT "marketplace_listing_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketplace_listing_template_idx" ON "marketplace_listing" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "marketplace_listing_status_idx" ON "marketplace_listing" USING btree ("status","installs");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "marketplace_listing" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
CREATE POLICY "marketplace_listing_public" ON "marketplace_listing" AS PERMISSIVE FOR SELECT TO public USING (status = 'listed');--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "marketplace_listing" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- An install counts itself on another workspace's listing: a transaction that sets
-- `app.listing_install` may update that one listed row, and nothing else (adr/0224).
CREATE POLICY "marketplace_listing_install" ON "marketplace_listing" AS PERMISSIVE FOR UPDATE TO public USING (status = 'listed' AND id = nullif(current_setting('app.listing_install', true), '')) WITH CHECK (status = 'listed' AND id = nullif(current_setting('app.listing_install', true), ''));--> statement-breakpoint
ALTER TABLE "marketplace_listing" ADD CONSTRAINT "marketplace_listing_values_check" CHECK ("status" IN ('listed', 'removed') AND "category" IN ('invoices', 'certificates', 'letters', 'reports', 'resumes', 'contracts', 'labels', 'other') AND "installs" >= 0);
