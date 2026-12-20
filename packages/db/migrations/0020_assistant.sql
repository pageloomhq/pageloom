CREATE TABLE "assistant_turn" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"user_id" text,
	"template_id" text NOT NULL,
	"model" text NOT NULL,
	"steps" integer NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"commands" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_turn" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_turn" ADD CONSTRAINT "assistant_turn_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_turn_tenant_idx" ON "assistant_turn" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "assistant_turn" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));--> statement-breakpoint
ALTER TABLE "assistant_turn" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_turn" ADD CONSTRAINT "assistant_turn_counts_check" CHECK ("steps" > 0 AND "input_tokens" >= 0 AND "output_tokens" >= 0 AND "commands" >= 0);--> statement-breakpoint
CREATE TRIGGER "assistant_turn_insert_only" BEFORE UPDATE OR DELETE ON "assistant_turn" FOR EACH ROW EXECUTE FUNCTION "refuse_change"();
