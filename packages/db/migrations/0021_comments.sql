CREATE TABLE "template_comment" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT nullif(current_setting('app.tenant_id', true), '') NOT NULL,
	"template_id" text NOT NULL,
	"thread_id" text,
	"block_id" text,
	"start" integer,
	"end" integer,
	"quote" text,
	"body" text NOT NULL,
	"author_id" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "template_comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_comment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_comment" ADD CONSTRAINT "template_comment_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_comment" ADD CONSTRAINT "template_comment_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_comment" ADD CONSTRAINT "template_comment_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_comment" ADD CONSTRAINT "template_comment_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "template_comment_template_idx" ON "template_comment" USING btree ("tenant_id","template_id","created_at");--> statement-breakpoint
CREATE INDEX "template_comment_thread_idx" ON "template_comment" USING btree ("thread_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "template_comment" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), ''));