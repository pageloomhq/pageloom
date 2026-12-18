CREATE TABLE "api_key" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"hash" text NOT NULL,
	"hint" text NOT NULL,
	"scopes" text[] NOT NULL,
	"environment" text,
	"created_by" text,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"replaced_by" text,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "generation_job" ADD COLUMN "test" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_key_hash_idx" ON "api_key" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "api_key_tenant_idx" ON "api_key" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "api_key" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "api_key" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A key is looked up before its workspace is known: a transaction that sets `app.api_key_hash` sees
-- the one row with that hash, and nothing else (adr/0141).
CREATE POLICY "api_key_lookup" ON "api_key" AS PERMISSIVE FOR SELECT TO public USING (hash = nullif(current_setting('app.api_key_hash', true), ''));--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_prefix_check" CHECK ("prefix" IN ('sk_live', 'sk_test'));--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_environment_check" CHECK ("environment" IS NULL OR "environment" IN ('production', 'staging'));
--> statement-breakpoint
-- What a key does is recorded under the key (adr/0141).
ALTER TABLE "audit_event" DROP CONSTRAINT "audit_event_actor_check";--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_check" CHECK ("actor_type" IN ('user', 'admin', 'system', 'api_key'));
