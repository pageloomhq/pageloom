CREATE TABLE "signing_request" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"mode" text NOT NULL,
	"order" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"pages" integer NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "signing_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "signing_signer" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"request_id" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"fields" jsonb NOT NULL,
	"hash" text,
	"invited_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"decline_reason" text,
	"signature" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "signing_signer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "signing_request" ADD CONSTRAINT "signing_request_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_request" ADD CONSTRAINT "signing_request_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_request" ADD CONSTRAINT "signing_request_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_signer" ADD CONSTRAINT "signing_signer_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_signer" ADD CONSTRAINT "signing_signer_request_id_signing_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."signing_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signing_request_tenant_idx" ON "signing_request" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signing_signer_hash_idx" ON "signing_signer" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "signing_signer_request_idx" ON "signing_signer" USING btree ("request_id","position");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "signing_request" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "signing_signer" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
-- Owners obey row-level security too (see 0001).
ALTER TABLE "signing_request" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "signing_signer" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A signer's token is looked up before its workspace is known: a transaction that sets
-- `app.signing_hash` sees the one signer with that hash, and nothing else (adr/0222).
CREATE POLICY "signing_signer_lookup" ON "signing_signer" AS PERMISSIVE FOR SELECT TO public USING (hash = nullif(current_setting('app.signing_hash', true), ''));--> statement-breakpoint
ALTER TABLE "signing_request" ADD CONSTRAINT "signing_request_expiry_check" CHECK ("expires_at" > "created_at");
