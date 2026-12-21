CREATE TABLE "embed_session" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text NOT NULL,
	"hash" text NOT NULL,
	"origin" text NOT NULL,
	"theme" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text,
	"api_key_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "embed_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "embed_session" ADD CONSTRAINT "embed_session_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "embed_session" ADD CONSTRAINT "embed_session_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "embed_session" ADD CONSTRAINT "embed_session_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "embed_session_hash_idx" ON "embed_session" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "embed_session_tenant_idx" ON "embed_session" USING btree ("tenant_id","template_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "embed_session" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "embed_session" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A token is looked up before its workspace is known: a transaction that sets `app.embed_hash`
-- sees the one row with that hash, and nothing else (adr/0194).
CREATE POLICY "embed_session_lookup" ON "embed_session" AS PERMISSIVE FOR SELECT TO public USING (hash = nullif(current_setting('app.embed_hash', true), ''));--> statement-breakpoint
ALTER TABLE "embed_session" ADD CONSTRAINT "embed_session_expiry_check" CHECK ("expires_at" > "created_at");
