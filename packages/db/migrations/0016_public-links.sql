CREATE TABLE "public_link" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text NOT NULL,
	"name" text NOT NULL,
	"environment" text NOT NULL,
	"mode" text NOT NULL,
	"hash" text NOT NULL,
	"hint" text NOT NULL,
	"created_by" text,
	"expires_at" timestamp with time zone,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "public_link" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "public_link_hash_idx" ON "public_link" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "public_link_tenant_idx" ON "public_link" USING btree ("tenant_id","template_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "public_link" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "public_link" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A link is looked up before its workspace is known: a transaction that sets `app.public_link_hash`
-- sees the one row with that hash, and nothing else (adr/0163).
CREATE POLICY "public_link_lookup" ON "public_link" AS PERMISSIVE FOR SELECT TO public USING (hash = nullif(current_setting('app.public_link_hash', true), ''));--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_mode_check" CHECK ("mode" IN ('live', 'test'));--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_environment_check" CHECK ("environment" IN ('production', 'staging'));--> statement-breakpoint
ALTER TABLE "public_link" ADD CONSTRAINT "public_link_uses_check" CHECK ("uses" >= 0 AND ("max_uses" IS NULL OR ("max_uses" > 0 AND "uses" <= "max_uses")));
