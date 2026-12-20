CREATE TABLE "archived_document" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text,
	"template_name" text DEFAULT '' NOT NULL,
	"version" integer,
	"source" text NOT NULL,
	"source_id" text,
	"reference" text,
	"file_key" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"pages" integer NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "archived_document" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "archived_document" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "archive_days" integer;--> statement-breakpoint
ALTER TABLE "archived_document" ADD CONSTRAINT "archived_document_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "archived_document_created_idx" ON "archived_document" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "archived_document_template_idx" ON "archived_document" USING btree ("tenant_id","template_id","created_at");--> statement-breakpoint
CREATE INDEX "archived_document_reference_idx" ON "archived_document" USING btree ("tenant_id","reference");--> statement-breakpoint
CREATE INDEX "archived_document_expires_idx" ON "archived_document" USING btree ("expires_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "archived_document" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));